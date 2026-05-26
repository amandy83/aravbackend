import type Stripe from "stripe";
import { setTimeout as delay } from "timers/promises";
import type { StripePaymentConfig } from "../../config/paymentConfig";
import {
  PaymentProviderError,
  type PaymentProvider,
  type PayoutPollingOptions,
  type PayoutRequest,
  type ProviderRawResponseStore,
  type ProviderPayoutResponse,
  type ProviderPayoutStatus
} from "../types";
import { createStripeClient } from "./stripeClient";

type StripePayoutTerminalStatus = "succeeded" | "failed" | "canceled";

export class StripePaymentProvider implements PaymentProvider {
  readonly name = "stripe" as const;
  private readonly client: Stripe;

  constructor(
    private readonly config: StripePaymentConfig,
    client = createStripeClient(config),
    private readonly rawResponseStore?: ProviderRawResponseStore
  ) {
    validateStripeEnvironment(config);
    this.client = client;
  }

  async executePayout(request: PayoutRequest): Promise<ProviderPayoutResponse> {
    validatePayoutRequest(request);

    try {
      const payout = await this.client.payouts.create(createStripePayoutParams(request), requestOptions(this.config, {
        idempotencyKey: request.idempotencyKey,
        stripeAccount: request.recipient.providerAccountId
      }));

      await this.persistRawResponse("createPayout", payout.id, payout);

      return mapStripePayoutResponse(payout, this.config);
    } catch (error) {
      throw toStripeProviderError("Stripe payout execution failed", error);
    }
  }

  async retrievePayout(payoutId: string, stripeAccount?: string): Promise<ProviderPayoutResponse> {
    if (!payoutId.trim()) {
      throw new Error("Stripe payout retrieval requires a payout ID");
    }

    try {
      const payout = await this.client.payouts.retrieve(
        payoutId,
        requestOptions(this.config, { stripeAccount })
      );

      await this.persistRawResponse("retrievePayout", payout.id, payout);

      return mapStripePayoutResponse(payout, this.config);
    } catch (error) {
      throw toStripeProviderError("Stripe payout retrieval failed", error);
    }
  }

  async pollPayout(
    payoutId: string,
    stripeAccount?: string,
    options: PayoutPollingOptions = {}
  ): Promise<ProviderPayoutResponse> {
    const intervalMs = options.intervalMs ?? this.config.payoutPollIntervalMs;
    const timeoutMs = options.timeoutMs ?? this.config.payoutPollTimeoutMs;
    const deadline = Date.now() + timeoutMs;

    if (intervalMs <= 0 || timeoutMs <= 0) {
      throw new Error("Stripe payout polling requires positive interval and timeout values");
    }

    let latest = await this.retrievePayout(payoutId, stripeAccount);

    while (!isTerminalStatus(latest.status) && Date.now() < deadline) {
      await delay(Math.min(intervalMs, Math.max(deadline - Date.now(), 0)));
      latest = await this.retrievePayout(payoutId, stripeAccount);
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
      provider: "stripe",
      operation,
      providerTransactionId,
      payload,
      receivedAt: new Date()
    });
  }
}

function toMinorUnits(value: string): number {
  const parsed = Number(value);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error("Payout amount must be a positive numeric string");
  }

  return Math.round(parsed * 100);
}

function createStripePayoutParams(request: PayoutRequest): Stripe.PayoutCreateParams {
  return {
    amount: toMinorUnits(request.amount.value),
    currency: request.amount.currency.toLowerCase(),
    description: request.description,
    destination: request.recipient.externalAccountId,
    metadata: request.metadata
  };
}

function mapStripePayoutResponse(payout: Stripe.Payout, config: StripePaymentConfig): ProviderPayoutResponse {
  return {
    provider: "stripe",
    environment: config.environment,
    status: mapStripePayoutStatus(payout.status),
    providerTransactionId: payout.id,
    providerReference: stringValue(payout.balance_transaction),
    failureCode: payout.failure_code ?? undefined,
    failureMessage: payout.failure_message ?? undefined,
    rawResponse: payout
  };
}

function mapStripePayoutStatus(status: string): ProviderPayoutStatus {
  switch (status) {
    case "paid":
      return "succeeded";
    case "pending":
      return "pending";
    case "in_transit":
      return "processing";
    case "failed":
      return "failed";
    case "canceled":
      return "canceled";
    default:
      return "unknown";
  }
}

function isTerminalStatus(status: ProviderPayoutStatus): status is StripePayoutTerminalStatus {
  return status === "succeeded" || status === "failed" || status === "canceled";
}

function validatePayoutRequest(request: PayoutRequest): void {
  if (!request.idempotencyKey.trim()) {
    throw new Error("Stripe payout execution requires a non-empty idempotency key");
  }

  if (!request.recipient.providerAccountId) {
    throw new Error("Stripe payouts require recipient.providerAccountId");
  }

  if (!/^[a-zA-Z]{3}$/.test(request.amount.currency)) {
    throw new Error("Stripe payout currency must be a three-letter ISO currency code");
  }
}

function validateStripeEnvironment(config: StripePaymentConfig): void {
  if (config.environment === "sandbox" && !config.apiKey.startsWith("sk_test_")) {
    throw new Error("Stripe sandbox environment requires a test secret key");
  }

  if (config.environment === "live" && !config.apiKey.startsWith("sk_live_")) {
    throw new Error("Stripe live environment requires a live secret key");
  }

  if (!config.webhookSecret.startsWith("whsec_")) {
    throw new Error("Stripe webhook secret must start with whsec_");
  }

  if (config.requestTimeoutMs <= 0 || config.payoutPollIntervalMs <= 0 || config.payoutPollTimeoutMs <= 0) {
    throw new Error("Stripe timeout settings must be positive integers");
  }
}

function requestOptions(
  config: StripePaymentConfig,
  options: { idempotencyKey?: string; stripeAccount?: string } = {}
): Stripe.RequestOptions {
  return {
    idempotencyKey: options.idempotencyKey,
    stripeAccount: options.stripeAccount,
    timeout: config.requestTimeoutMs
  };
}

function stringValue(value: string | Stripe.BalanceTransaction | null): string | undefined {
  if (!value) {
    return undefined;
  }

  return typeof value === "string" ? value : value.id;
}

function toStripeProviderError(message: string, error: unknown): PaymentProviderError {
  if (isStripeError(error)) {
    return new PaymentProviderError(message, "stripe", error, error.code, error.statusCode);
  }

  return new PaymentProviderError(message, "stripe", error);
}

function isStripeError(error: unknown): error is Stripe.StripeRawError {
  return typeof error === "object" && error !== null && "type" in error;
}
