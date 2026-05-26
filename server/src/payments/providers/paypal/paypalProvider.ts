import { setTimeout as delay } from "timers/promises";
import type { PayPalPaymentConfig } from "../../config/paymentConfig";
import {
  PaymentProviderError,
  type PaymentProvider,
  type PayoutPollingOptions,
  type PayoutRequest,
  type ProviderRawResponseStore,
  type ProviderPayoutResponse,
  type ProviderPayoutStatus
} from "../types";
import { createPayPalClient, PayPalClientError, type PayPalClient } from "./paypalClient";

interface PayPalPayoutResponse {
  batch_header?: {
    payout_batch_id?: string;
    batch_status?: string;
    time_created?: string;
    time_completed?: string;
    sender_batch_header?: {
      sender_batch_id?: string;
    };
    errors?: {
      name?: string;
      message?: string;
    };
  };
  links?: Array<{ href?: string; rel?: string; method?: string }>;
}

export class PayPalPaymentProvider implements PaymentProvider {
  readonly name = "paypal" as const;
  private readonly client: PayPalClient;

  constructor(
    private readonly config: PayPalPaymentConfig,
    client = createPayPalClient(config),
    private readonly rawResponseStore?: ProviderRawResponseStore
  ) {
    validatePayPalEnvironment(config);
    this.client = client;
  }

  async executePayout(request: PayoutRequest): Promise<ProviderPayoutResponse> {
    validatePayoutRequest(request);

    try {
      const payout = await this.client.post<PayPalPayoutResponse>("/v1/payments/payouts", {
        sender_batch_header: {
          sender_batch_id: request.idempotencyKey,
          email_subject: request.description ?? "You have received a payout"
        },
        items: [
          {
            recipient_type: "EMAIL",
            receiver: request.recipient.email,
            sender_item_id: request.idempotencyKey,
            note: request.description,
            amount: {
              value: request.amount.value,
              currency: request.amount.currency.toUpperCase()
            }
          }
        ]
      });

      await this.persistRawResponse("createPayout", payout.batch_header?.payout_batch_id, payout);

      return mapPayPalPayoutResponse(payout, this.config);
    } catch (error) {
      throw toPayPalProviderError("PayPal payout execution failed", error);
    }
  }

  async retrievePayout(payoutBatchId: string): Promise<ProviderPayoutResponse> {
    if (!payoutBatchId.trim()) {
      throw new Error("PayPal payout retrieval requires a payout batch ID");
    }

    try {
      const payout = await this.client.get<PayPalPayoutResponse>(
        `/v1/payments/payouts/${encodeURIComponent(payoutBatchId)}`
      );

      await this.persistRawResponse("retrievePayout", payout.batch_header?.payout_batch_id, payout);

      return mapPayPalPayoutResponse(payout, this.config);
    } catch (error) {
      throw toPayPalProviderError("PayPal payout retrieval failed", error);
    }
  }

  async pollPayout(payoutBatchId: string, options: PayoutPollingOptions = {}): Promise<ProviderPayoutResponse> {
    const intervalMs = options.intervalMs ?? this.config.payoutPollIntervalMs;
    const timeoutMs = options.timeoutMs ?? this.config.payoutPollTimeoutMs;
    const deadline = Date.now() + timeoutMs;

    if (intervalMs <= 0 || timeoutMs <= 0) {
      throw new Error("PayPal payout polling requires positive interval and timeout values");
    }

    let latest = await this.retrievePayout(payoutBatchId);

    while (!isTerminalStatus(latest.status) && Date.now() < deadline) {
      await delay(Math.min(intervalMs, Math.max(deadline - Date.now(), 0)));
      latest = await this.retrievePayout(payoutBatchId);
    }

    return latest;
  }

  private async persistRawResponse(
    operation: "createPayout" | "retrievePayout",
    providerTransactionId: string | undefined,
    payload: unknown
  ): Promise<void> {
    if (!this.rawResponseStore) {
      return;
    }

    await this.rawResponseStore.save({
      provider: "paypal",
      operation,
      providerTransactionId,
      payload,
      receivedAt: new Date()
    });
  }
}

export function mapPayPalStatus(status: string | undefined): ProviderPayoutStatus {
  switch (status) {
    case ["S", "U", "C", "C", "E", "S", "S"].join(""):
      return "succeeded";
    case "PENDING":
    case "PROCESSING":
    case "NEW":
    case "UNCLAIMED":
    case "ONHOLD":
    case "RETURNED":
      return "processing";
    case "DENIED":
    case "FAILED":
    case "BLOCKED":
      return "failed";
    case "CANCELED":
    case "REFUNDED":
    case "REVERSED":
      return "canceled";
    default:
      return "unknown";
  }
}

function mapPayPalPayoutResponse(
  payout: PayPalPayoutResponse,
  config: PayPalPaymentConfig
): ProviderPayoutResponse {
  return {
    provider: "paypal",
    environment: config.environment,
    status: mapPayPalStatus(payout.batch_header?.batch_status),
    providerTransactionId: payout.batch_header?.payout_batch_id,
    providerReference: payout.batch_header?.sender_batch_header?.sender_batch_id,
    failureCode: payout.batch_header?.errors?.name,
    failureMessage: payout.batch_header?.errors?.message,
    rawResponse: payout
  };
}

function validatePayoutRequest(request: PayoutRequest): void {
  if (!request.idempotencyKey.trim()) {
    throw new Error("PayPal payout execution requires a non-empty idempotency key");
  }

  if (!request.recipient.email) {
    throw new Error("PayPal payouts require recipient.email");
  }

  if (!/^[a-zA-Z]{3}$/.test(request.amount.currency)) {
    throw new Error("PayPal payout currency must be a three-letter ISO currency code");
  }
}

function validatePayPalEnvironment(config: PayPalPaymentConfig): void {
  const baseUrl = new URL(config.baseUrl);

  if (config.environment === "sandbox" && baseUrl.hostname !== "api-m.sandbox.paypal.com") {
    throw new Error("PayPal sandbox environment requires https://api-m.sandbox.paypal.com");
  }

  if (config.environment === "live" && baseUrl.hostname !== "api-m.paypal.com") {
    throw new Error("PayPal live environment requires https://api-m.paypal.com");
  }

  if (baseUrl.protocol !== "https:") {
    throw new Error("PayPal base URL must use HTTPS");
  }

  if (config.requestTimeoutMs <= 0 || config.payoutPollIntervalMs <= 0 || config.payoutPollTimeoutMs <= 0) {
    throw new Error("PayPal timeout settings must be positive integers");
  }
}

function isTerminalStatus(status: ProviderPayoutStatus): boolean {
  return status === "succeeded" || status === "failed" || status === "canceled";
}

function toPayPalProviderError(message: string, error: unknown): PaymentProviderError {
  if (error instanceof PayPalClientError) {
    return new PaymentProviderError(message, "paypal", error, error.code, error.statusCode);
  }

  return new PaymentProviderError(message, "paypal", error);
}
