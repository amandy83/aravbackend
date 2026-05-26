import { setTimeout as delay } from "timers/promises";
import type { WisePaymentConfig } from "../../config/paymentConfig";
import {
  PaymentProviderError,
  type PaymentProvider,
  type PayoutPollingOptions,
  type PayoutRequest,
  type ProviderRawResponseStore,
  type ProviderPayoutResponse,
  type ProviderPayoutStatus,
  type WiseRecipientAccountRequest
} from "../types";
import { createWiseClient, WiseClientError, type WiseClient } from "./wiseClient";

interface WiseQuoteResponse {
  id: string;
  sourceCurrency: string;
  targetCurrency: string;
  sourceAmount?: number;
  targetAmount?: number;
  status?: string;
}

interface WiseRecipientAccountResponse {
  id: number;
  currency?: string;
  type?: string;
  active?: boolean;
}

interface WiseTransferResponse {
  id?: number;
  status?: string;
  reference?: string;
  customerTransactionId?: string;
  targetAccount?: number;
}

interface WiseFundingResponse {
  type?: string;
  status?: string;
  errorCode?: string | null;
}

interface WiseSettlementPayment {
  id: number;
  method: string;
  amount: number;
  currency: string;
  timeCreated: string;
  timeUpdated: string;
}

export class WisePaymentProvider implements PaymentProvider {
  readonly name = "wise" as const;
  private readonly client: WiseClient;

  constructor(
    private readonly config: WisePaymentConfig,
    client = createWiseClient(config),
    private readonly rawResponseStore?: ProviderRawResponseStore
  ) {
    validateWiseEnvironment(config);
    this.client = client;
  }

  async executePayout(request: PayoutRequest): Promise<ProviderPayoutResponse> {
    validatePayoutRequest(request, this.config);

    try {
      const quote = await this.createQuote(request);
      const recipient = await this.resolveRecipientAccount(request);
      const transfer = await this.createTransfer(request, quote.id, recipient.id);

      if (!transfer.id) {
        throw new Error("Wise transfer creation response did not include a transfer ID");
      }

      await this.fundTransfer(transfer.id);
      const retrieved = await this.retrieveTransfer(transfer.id.toString());
      await this.verifySettlement(transfer.id.toString());

      return mapWiseTransferResponse(retrieved, this.config);
    } catch (error) {
      throw toWiseProviderError("Wise transfer execution failed", error);
    }
  }

  async createQuote(request: PayoutRequest): Promise<WiseQuoteResponse> {
    const quote = await this.client.post<WiseQuoteResponse>(
      `/v3/profiles/${encodeURIComponent(this.config.profileId)}/quotes`,
      {
        sourceCurrency: this.config.sourceCurrency,
        targetCurrency: request.amount.currency.toUpperCase(),
        sourceAmount: null,
        targetAmount: Number(request.amount.value),
        payOut: null,
        preferredPayIn: "BALANCE"
      }
    );

    await this.persistRawResponse("createQuote", quote.id, quote);

    return quote;
  }

  async resolveRecipientAccount(request: PayoutRequest): Promise<WiseRecipientAccountResponse> {
    if (request.recipient.providerAccountId) {
      const recipient = await this.client.get<WiseRecipientAccountResponse>(
        `/v2/accounts/${encodeURIComponent(request.recipient.providerAccountId)}`
      );

      await this.persistRawResponse("retrieveRecipient", recipient.id.toString(), recipient);

      return recipient;
    }

    if (!request.recipient.wiseAccount) {
      throw new Error("Wise payouts require recipient.providerAccountId or recipient.wiseAccount");
    }

    const recipient = await this.createRecipientAccount(request.recipient.wiseAccount);

    return recipient;
  }

  async createRecipientAccount(account: WiseRecipientAccountRequest): Promise<WiseRecipientAccountResponse> {
    const recipient = await this.client.post<WiseRecipientAccountResponse>("/v1/accounts", {
      profile: Number(this.config.profileId),
      accountHolderName: account.accountHolderName,
      currency: account.currency.toUpperCase(),
      type: account.type,
      ownedByCustomer: account.ownedByCustomer,
      details: account.details
    });

    await this.persistRawResponse("createRecipient", recipient.id.toString(), recipient);

    return recipient;
  }

  async createTransfer(
    request: PayoutRequest,
    quoteUuid: string,
    targetAccountId: number
  ): Promise<WiseTransferResponse> {
    const transfer = await this.client.post<WiseTransferResponse>("/v1/transfers", {
      targetAccount: targetAccountId,
      quoteUuid,
      customerTransactionId: request.idempotencyKey,
      details: {
        reference: request.description
      }
    });

    await this.persistRawResponse("createTransfer", transfer.id?.toString(), transfer);

    return transfer;
  }

  async fundTransfer(transferId: number): Promise<WiseFundingResponse> {
    const funding = await this.client.post<WiseFundingResponse>(
      `/v3/profiles/${encodeURIComponent(this.config.profileId)}/transfers/${transferId}/payments`,
      {
        type: "BALANCE"
      }
    );

    await this.persistRawResponse("fundTransfer", transferId.toString(), funding);

    if (funding.status && funding.status !== "COMPLETED") {
      throw new Error(`Wise transfer funding did not complete: ${funding.status}`);
    }

    return funding;
  }

  async retrieveTransfer(transferId: string): Promise<WiseTransferResponse> {
    if (!transferId.trim()) {
      throw new Error("Wise transfer retrieval requires a transfer ID");
    }

    const transfer = await this.client.get<WiseTransferResponse>(`/v1/transfers/${encodeURIComponent(transferId)}`);

    await this.persistRawResponse("retrieveTransfer", transfer.id?.toString(), transfer);

    return transfer;
  }

  async pollTransfer(transferId: string, options: PayoutPollingOptions = {}): Promise<ProviderPayoutResponse> {
    const intervalMs = options.intervalMs ?? this.config.transferPollIntervalMs;
    const timeoutMs = options.timeoutMs ?? this.config.transferPollTimeoutMs;
    const deadline = Date.now() + timeoutMs;

    if (intervalMs <= 0 || timeoutMs <= 0) {
      throw new Error("Wise transfer polling requires positive interval and timeout values");
    }

    let latest = await this.retrieveTransfer(transferId);
    let normalized = mapWiseTransferResponse(latest, this.config);

    while (!isTerminalStatus(normalized.status) && Date.now() < deadline) {
      await delay(Math.min(intervalMs, Math.max(deadline - Date.now(), 0)));
      latest = await this.retrieveTransfer(transferId);
      normalized = mapWiseTransferResponse(latest, this.config);
    }

    return normalized;
  }

  async verifySettlement(transferId: string): Promise<WiseSettlementPayment[]> {
    const payments = await this.client.get<WiseSettlementPayment[]>(
      `/v1/transfers/${encodeURIComponent(transferId)}/payments`
    );

    await this.persistRawResponse("verifySettlement", transferId, payments);

    return payments;
  }

  private async persistRawResponse(
    operation:
      | "createQuote"
      | "createRecipient"
      | "retrieveRecipient"
      | "createTransfer"
      | "fundTransfer"
      | "retrieveTransfer"
      | "verifySettlement",
    providerTransactionId: string | undefined,
    payload: unknown
  ): Promise<void> {
    if (!this.rawResponseStore) {
      return;
    }

    await this.rawResponseStore.save({
      provider: "wise",
      operation,
      providerTransactionId,
      payload,
      receivedAt: new Date()
    });
  }
}

export function mapWiseStatus(status: string | undefined): ProviderPayoutStatus {
  switch (status) {
    case "outgoing_payment_sent":
    case "funds_refunded":
      return "succeeded";
    case "incoming_payment_waiting":
    case "incoming_payment_initiated":
    case "incoming_payment_processed":
    case "processing":
    case "funds_converted":
    case "funds_received":
      return "processing";
    case "cancelled":
      return "canceled";
    case "bounced_back":
    case "charged_back":
      return "failed";
    default:
      return "unknown";
  }
}

function mapWiseTransferResponse(
  transfer: WiseTransferResponse,
  config: WisePaymentConfig
): ProviderPayoutResponse {
  return {
    provider: "wise",
    environment: config.environment,
    status: mapWiseStatus(transfer.status),
    providerTransactionId: transfer.id?.toString(),
    providerReference: transfer.reference,
    rawResponse: transfer
  };
}

function validatePayoutRequest(request: PayoutRequest, config: WisePaymentConfig): void {
  if (!request.idempotencyKey.trim()) {
    throw new Error("Wise transfer execution requires a non-empty idempotency key");
  }

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(request.idempotencyKey)) {
    throw new Error("Wise customerTransactionId must be a UUID idempotency key");
  }

  if (!/^[a-zA-Z]{3}$/.test(request.amount.currency)) {
    throw new Error("Wise target currency must be a three-letter ISO currency code");
  }

  if (!/^[a-zA-Z]{3}$/.test(config.sourceCurrency)) {
    throw new Error("Wise source currency must be a three-letter ISO currency code");
  }

  const amount = Number(request.amount.value);

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Wise transfer amount must be a positive numeric string");
  }
}

function validateWiseEnvironment(config: WisePaymentConfig): void {
  const baseUrl = new URL(config.baseUrl);

  if (config.environment === "sandbox" && baseUrl.hostname !== "api.wise-sandbox.com") {
    throw new Error("Wise sandbox environment requires https://api.wise-sandbox.com");
  }

  if (config.environment === "live" && baseUrl.hostname !== "api.wise.com") {
    throw new Error("Wise live environment requires https://api.wise.com");
  }

  if (baseUrl.protocol !== "https:") {
    throw new Error("Wise base URL must use HTTPS");
  }

  if (config.requestTimeoutMs <= 0 || config.transferPollIntervalMs <= 0 || config.transferPollTimeoutMs <= 0) {
    throw new Error("Wise timeout settings must be positive integers");
  }
}

function isTerminalStatus(status: ProviderPayoutStatus): boolean {
  return status === "succeeded" || status === "failed" || status === "canceled";
}

function toWiseProviderError(message: string, error: unknown): PaymentProviderError {
  if (error instanceof PaymentProviderError) {
    return error;
  }

  if (error instanceof WiseClientError) {
    return new PaymentProviderError(message, "wise", error, error.code, error.statusCode);
  }

  return new PaymentProviderError(message, "wise", error);
}
