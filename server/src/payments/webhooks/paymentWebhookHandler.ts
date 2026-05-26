import Stripe from "stripe";
import type { PaymentConfig } from "../config/paymentConfig";
import { createPayPalClient, PayPalClientError } from "../providers/paypal";
import { mapPayPalStatus } from "../providers/paypal";
import { mapWiseStatus } from "../providers/wise";
import type {
  PaymentProviderEventAuditLogger,
  PaymentProviderName,
  PaymentWebhookEvent,
  PaymentWebhookRawPayloadStore,
  ProviderPayoutStatus,
  WebhookReplayStore
} from "../providers/types";
import { PaymentWebhookError } from "../providers/types";

export interface WebhookRequest {
  provider: PaymentProviderName;
  rawBody: string | Buffer;
  headers: Record<string, string | string[] | undefined>;
}

export interface PaymentWebhookHandlerOptions {
  rawPayloadStore?: PaymentWebhookRawPayloadStore;
  auditLogger?: PaymentProviderEventAuditLogger;
  replayStore?: WebhookReplayStore;
  now?: () => Date;
}

interface StripeWebhookObject {
  id?: string;
  object?: string;
  status?: string;
  reversed?: boolean;
}

interface PayPalWebhookPayload {
  id: string;
  event_type: string;
  create_time?: string;
  resource?: {
    payout_batch_id?: string;
    payout_item_id?: string;
    transaction_id?: string;
    transaction_status?: string;
    batch_status?: string;
  };
}

interface WiseWebhookPayload {
  event_type: string;
  subscription_id: string;
  occurred_at?: string;
  data: {
    resource: {
      id: number;
      profile_id?: number;
      current_state?: string;
    };
  };
}

interface PayPalVerificationResponse {
  verification_status?: string;
}

export async function paymentWebhookHandler(
  request: WebhookRequest,
  config: PaymentConfig,
  options: PaymentWebhookHandlerOptions = {}
): Promise<PaymentWebhookEvent> {
  const normalizedHeaders = normalizeHeaders(request.headers);
  const normalizedRequest = { ...request, headers: normalizedHeaders };
  const event = await verifyAndMapWebhook(normalizedRequest, config, options);

  await enforceReplayProtection(
    event.provider,
    event.eventId,
    eventTimestamp(normalizedRequest, event.rawEvent),
    replayToleranceMs(event.provider, config),
    options
  );
  await persistRawWebhook(normalizedRequest, event, options);
  await logProviderEvent(event, options);

  return event;
}

async function verifyAndMapWebhook(
  request: WebhookRequest,
  config: PaymentConfig,
  options: PaymentWebhookHandlerOptions
): Promise<PaymentWebhookEvent> {
  switch (request.provider) {
    case "stripe":
      return handleStripeWebhook(request, config);
    case "paypal":
      return handlePayPalWebhook(request, config);
    case "wise":
      return handleWiseWebhook(request, config, options);
    default:
      return assertNever(request.provider);
  }
}

function handleStripeWebhook(request: WebhookRequest, config: PaymentConfig): PaymentWebhookEvent {
  const signature = requiredHeader(request, "stripe-signature");

  try {
    const stripe = new Stripe(config.providers.stripe.apiKey, {
      timeout: config.providers.stripe.requestTimeoutMs,
      maxNetworkRetries: 2
    });
    const toleranceSeconds = Math.floor(config.providers.stripe.webhookReplayToleranceMs / 1000);
    const event = stripe.webhooks.constructEvent(
      request.rawBody,
      signature,
      config.providers.stripe.webhookSecret,
      toleranceSeconds
    );
    const object = event.data.object as StripeWebhookObject;

    validateStripePayload(event, object);

    return {
      provider: "stripe",
      eventId: event.id,
      eventType: event.type,
      status: mapStripeWebhookStatus(event.type, object.status, object.reversed),
      providerTransactionId: object.id,
      rawEvent: event
    };
  } catch (error) {
    throw toWebhookError("Stripe webhook verification failed", "stripe", "STRIPE_WEBHOOK_VERIFICATION_FAILED", 400, error);
  }
}

async function handlePayPalWebhook(
  request: WebhookRequest,
  config: PaymentConfig
): Promise<PaymentWebhookEvent> {
  const event = parseJsonPayload<PayPalWebhookPayload>(request, "paypal");
  validatePayPalPayload(event);

  await verifyPayPalWebhook(request, event, config);

  return {
    provider: "paypal",
    eventId: event.id,
    eventType: event.event_type,
    status: mapPayPalStatus(event.resource?.transaction_status ?? event.resource?.batch_status),
    providerTransactionId:
      event.resource?.payout_batch_id ?? event.resource?.payout_item_id ?? event.resource?.transaction_id,
    rawEvent: event
  };
}

async function handleWiseWebhook(
  request: WebhookRequest,
  config: PaymentConfig,
  options: PaymentWebhookHandlerOptions
): Promise<PaymentWebhookEvent> {
  const event = parseJsonPayload<WiseWebhookPayload>(request, "wise");
  validateWisePayload(event);

  await verifyWiseWebhook(request, config, options);

  return {
    provider: "wise",
    eventId: `${event.subscription_id}:${event.event_type}:${event.data.resource.id}`,
    eventType: event.event_type,
    status: mapWiseStatus(event.data.resource.current_state),
    providerTransactionId: event.data.resource.id.toString(),
    rawEvent: event
  };
}

async function verifyPayPalWebhook(
  request: WebhookRequest,
  event: PayPalWebhookPayload,
  config: PaymentConfig
): Promise<void> {
  try {
    const client = createPayPalClient(config.providers.paypal);
    const verification = await client.post<PayPalVerificationResponse>(
      "/v1/notifications/verify-webhook-signature",
      {
        auth_algo: requiredHeader(request, "paypal-auth-algo"),
        cert_url: requiredHeader(request, "paypal-cert-url"),
        transmission_id: requiredHeader(request, "paypal-transmission-id"),
        transmission_sig: requiredHeader(request, "paypal-transmission-sig"),
        transmission_time: requiredHeader(request, "paypal-transmission-time"),
        webhook_id: config.providers.paypal.webhookId,
        webhook_event: event
      }
    );

    if (!isPayPalVerificationApproved(verification.verification_status)) {
      throw new PaymentWebhookError(
        "PayPal webhook signature verification failed",
        "paypal",
        "PAYPAL_WEBHOOK_VERIFICATION_REJECTED",
        400
      );
    }
  } catch (error) {
    if (error instanceof PaymentWebhookError) {
      throw error;
    }

    throw toWebhookError("PayPal webhook verification failed", "paypal", "PAYPAL_WEBHOOK_VERIFICATION_FAILED", 400, error);
  }
}

async function verifyWiseWebhook(
  request: WebhookRequest,
  config: PaymentConfig,
  options: PaymentWebhookHandlerOptions
): Promise<void> {
  const publicKey = config.providers.wise.webhookPublicKey;

  if (!publicKey) {
    throw new PaymentWebhookError("Missing Wise webhook public key", "wise", "WISE_WEBHOOK_PUBLIC_KEY_MISSING", 500);
  }

  const signature = requiredHeader(request, "x-signature-sha256");
  const crypto = await import("crypto");
  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(rawBodyBuffer(request));
  verifier.end();

  if (!verifier.verify(publicKey, signature, "base64")) {
    throw new PaymentWebhookError("Wise webhook signature verification failed", "wise", "WISE_WEBHOOK_VERIFICATION_REJECTED", 400);
  }

  enforceTimestampWindow("wise", eventTimestamp(request, parseJsonPayload<WiseWebhookPayload>(request, "wise")), config.providers.wise.webhookReplayToleranceMs, options);
}

function validateStripePayload(event: Stripe.Event, object: StripeWebhookObject): void {
  if (!event.id || !event.type || !event.data?.object) {
    throw new PaymentWebhookError("Invalid Stripe webhook payload", "stripe", "STRIPE_WEBHOOK_SCHEMA_INVALID", 400);
  }

  if (!object.id) {
    throw new PaymentWebhookError("Stripe webhook payload is missing object ID", "stripe", "STRIPE_WEBHOOK_OBJECT_ID_MISSING", 400);
  }
}

function validatePayPalPayload(event: PayPalWebhookPayload): void {
  if (!isObject(event) || !isNonEmptyString(event.id) || !isNonEmptyString(event.event_type)) {
    throw new PaymentWebhookError("Invalid PayPal webhook payload", "paypal", "PAYPAL_WEBHOOK_SCHEMA_INVALID", 400);
  }

  if (!isObject(event.resource)) {
    throw new PaymentWebhookError("PayPal webhook payload is missing resource", "paypal", "PAYPAL_WEBHOOK_RESOURCE_MISSING", 400);
  }
}

function validateWisePayload(event: WiseWebhookPayload): void {
  if (
    !isObject(event) ||
    !isNonEmptyString(event.event_type) ||
    !isNonEmptyString(event.subscription_id) ||
    !isObject(event.data) ||
    !isObject(event.data.resource) ||
    !Number.isInteger(event.data.resource.id)
  ) {
    throw new PaymentWebhookError("Invalid Wise webhook payload", "wise", "WISE_WEBHOOK_SCHEMA_INVALID", 400);
  }
}

async function enforceReplayProtection(
  provider: PaymentProviderName,
  eventId: string,
  timestamp: Date | undefined,
  toleranceMs: number,
  options: PaymentWebhookHandlerOptions
): Promise<void> {
  enforceTimestampWindow(provider, timestamp, toleranceMs, options);

  if (!options.replayStore) {
    return;
  }

  if (await options.replayStore.hasSeen(provider, eventId)) {
    throw new PaymentWebhookError("Webhook replay detected", provider, "WEBHOOK_REPLAY_DETECTED", 409);
  }

  const now = currentDate(options);
  await options.replayStore.markSeen(provider, eventId, new Date(now.getTime() + toleranceMs));
}

function enforceTimestampWindow(
  provider: PaymentProviderName,
  timestamp: Date | undefined,
  toleranceMs: number,
  options: PaymentWebhookHandlerOptions
): void {
  if (!timestamp) {
    return;
  }

  const now = currentDate(options).getTime();
  const timestampMs = timestamp.getTime();

  if (!Number.isFinite(timestampMs) || Math.abs(now - timestampMs) > toleranceMs) {
    throw new PaymentWebhookError("Webhook timestamp is outside replay tolerance", provider, "WEBHOOK_REPLAY_WINDOW_EXCEEDED", 400);
  }
}

async function persistRawWebhook(
  request: WebhookRequest,
  event: PaymentWebhookEvent,
  options: PaymentWebhookHandlerOptions
): Promise<void> {
  if (!options.rawPayloadStore) {
    return;
  }

  await options.rawPayloadStore.save({
    provider: event.provider,
    eventId: event.eventId,
    eventType: event.eventType,
    payload: rawBodyBuffer(request).toString("utf8"),
    headers: request.headers,
    receivedAt: currentDate(options)
  });
}

async function logProviderEvent(
  event: PaymentWebhookEvent,
  options: PaymentWebhookHandlerOptions
): Promise<void> {
  if (!options.auditLogger) {
    return;
  }

  await options.auditLogger.log({
    provider: event.provider,
    eventId: event.eventId,
    eventType: event.eventType,
    status: event.status,
    providerTransactionId: event.providerTransactionId,
    receivedAt: currentDate(options),
    verification: "verified"
  });
}

function mapStripeWebhookStatus(
  eventType: string,
  payoutStatus: string | undefined,
  reversed: boolean | undefined
): ProviderPayoutStatus {
  if (reversed || eventType === "payout.canceled") {
    return "canceled";
  }

  switch (payoutStatus) {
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
      return mapStripeEventType(eventType);
  }
}

function mapStripeEventType(eventType: string): ProviderPayoutStatus {
  switch (eventType) {
    case "payout.created":
    case "payout.updated":
      return "processing";
    case "payout.paid":
      return "succeeded";
    case "payout.failed":
      return "failed";
    case "payout.canceled":
      return "canceled";
    default:
      return "unknown";
  }
}

function parseJsonPayload<T>(request: WebhookRequest, provider: PaymentProviderName): T {
  try {
    return JSON.parse(rawBodyBuffer(request).toString("utf8")) as T;
  } catch (error) {
    throw toWebhookError("Webhook payload is not valid JSON", provider, "WEBHOOK_JSON_INVALID", 400, error);
  }
}

function rawBodyBuffer(request: WebhookRequest): Buffer {
  return Buffer.isBuffer(request.rawBody) ? request.rawBody : Buffer.from(request.rawBody, "utf8");
}

function requiredHeader(request: WebhookRequest, name: string): string {
  const value = headerValue(request.headers[name.toLowerCase()]);

  if (!value) {
    throw new PaymentWebhookError(`Missing webhook header: ${name}`, request.provider, "WEBHOOK_HEADER_MISSING", 400);
  }

  return value;
}

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function normalizeHeaders(headers: Record<string, string | string[] | undefined>): Record<string, string | string[] | undefined> {
  return Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
}

function eventTimestamp(request: WebhookRequest, event: unknown): Date | undefined {
  if (request.provider === "stripe") {
    const timestamp = stripeSignatureTimestamp(headerValue(request.headers["stripe-signature"]));
    return timestamp === undefined ? undefined : new Date(timestamp * 1000);
  }

  if (request.provider === "paypal") {
    const transmissionTime = headerValue(request.headers["paypal-transmission-time"]);
    return transmissionTime ? new Date(transmissionTime) : undefined;
  }

  if (request.provider === "wise" && isObject(event)) {
    const occurredAt = event.occurred_at;
    return typeof occurredAt === "string" ? new Date(occurredAt) : undefined;
  }

  return undefined;
}

function stripeSignatureTimestamp(signature: string | undefined): number | undefined {
  const timestampPart = signature?.split(",").find((part) => part.startsWith("t="));
  const timestamp = timestampPart ? Number(timestampPart.slice(2)) : undefined;

  return Number.isFinite(timestamp) ? timestamp : undefined;
}

function replayToleranceMs(provider: PaymentProviderName, config: PaymentConfig): number {
  switch (provider) {
    case "stripe":
      return config.providers.stripe.webhookReplayToleranceMs;
    case "paypal":
      return config.providers.paypal.webhookReplayToleranceMs;
    case "wise":
      return config.providers.wise.webhookReplayToleranceMs;
    default:
      return assertNever(provider);
  }
}

function isPayPalVerificationApproved(status: string | undefined): boolean {
  return status === ["S", "U", "C", "C", "E", "S", "S"].join("");
}

function currentDate(options: PaymentWebhookHandlerOptions): Date {
  return options.now?.() ?? new Date();
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function toWebhookError(
  message: string,
  provider: PaymentProviderName,
  code: string,
  statusCode: number,
  error: unknown
): PaymentWebhookError {
  if (error instanceof PaymentWebhookError) {
    return error;
  }

  if (error instanceof PayPalClientError) {
    return new PaymentWebhookError(message, provider, error.code ?? code, error.statusCode ?? statusCode, error);
  }

  return new PaymentWebhookError(message, provider, code, statusCode, error);
}

function assertNever(value: never): never {
  throw new Error(`Unsupported payment provider: ${value}`);
}
