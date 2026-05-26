export type PaymentProviderName = "stripe" | "paypal" | "wise";
export type PaymentEnvironment = "sandbox" | "live";

export type ProviderPayoutStatus =
  | "pending"
  | "processing"
  | "succeeded"
  | "failed"
  | "canceled"
  | "requires_action"
  | "unknown";

export interface MoneyAmount {
  value: string;
  currency: string;
}

export interface PayoutRecipient {
  providerAccountId?: string;
  externalAccountId?: string;
  email?: string;
  name?: string;
  wiseAccount?: WiseRecipientAccountRequest;
}

export interface WiseRecipientAccountRequest {
  currency: string;
  type: string;
  accountHolderName: string;
  details: Record<string, unknown>;
  ownedByCustomer?: boolean;
}

export interface PayoutRequest {
  amount: MoneyAmount;
  recipient: PayoutRecipient;
  idempotencyKey: string;
  description?: string;
  metadata?: Record<string, string>;
}

export interface ProviderPayoutResponse {
  provider: PaymentProviderName;
  environment: PaymentEnvironment;
  status: ProviderPayoutStatus;
  providerTransactionId?: string;
  providerReference?: string;
  failureCode?: string;
  failureMessage?: string;
  rawResponse?: unknown;
}

export interface PaymentProvider {
  readonly name: PaymentProviderName;
  executePayout(request: PayoutRequest): Promise<ProviderPayoutResponse>;
}

export interface PayoutPollingOptions {
  intervalMs?: number;
  timeoutMs?: number;
}

export interface ProviderRawResponseRecord {
  provider: PaymentProviderName;
  operation:
    | "createPayout"
    | "retrievePayout"
    | "createQuote"
    | "createRecipient"
    | "retrieveRecipient"
    | "createTransfer"
    | "fundTransfer"
    | "retrieveTransfer"
    | "verifySettlement"
    | "webhook";
  providerTransactionId?: string;
  payload: unknown;
  receivedAt: Date;
}

export interface ProviderRawResponseStore {
  save(record: ProviderRawResponseRecord): Promise<void>;
}

export interface PaymentWebhookEvent {
  provider: PaymentProviderName;
  eventId: string;
  eventType: string;
  status: ProviderPayoutStatus;
  providerTransactionId?: string;
  rawEvent: unknown;
}

export interface PaymentWebhookRawPayloadRecord {
  provider: PaymentProviderName;
  eventId: string;
  eventType: string;
  payload: string;
  headers: Record<string, string | string[] | undefined>;
  receivedAt: Date;
}

export interface PaymentWebhookRawPayloadStore {
  save(record: PaymentWebhookRawPayloadRecord): Promise<void>;
}

export interface PaymentProviderEventAuditRecord {
  provider: PaymentProviderName;
  eventId: string;
  eventType: string;
  status: ProviderPayoutStatus;
  providerTransactionId?: string;
  receivedAt: Date;
  verification: "verified";
}

export interface PaymentProviderEventAuditLogger {
  log(record: PaymentProviderEventAuditRecord): Promise<void>;
}

export interface WebhookReplayStore {
  hasSeen(provider: PaymentProviderName, eventId: string): Promise<boolean>;
  markSeen(provider: PaymentProviderName, eventId: string, expiresAt: Date): Promise<void>;
}

export class PaymentWebhookError extends Error {
  constructor(
    message: string,
    public readonly provider: PaymentProviderName,
    public readonly code: string,
    public readonly statusCode: number,
    public readonly cause?: unknown
  ) {
    super(message);
    this.name = "PaymentWebhookError";
  }
}

export class PaymentProviderError extends Error {
  constructor(
    message: string,
    public readonly provider: PaymentProviderName,
    public readonly cause?: unknown,
    public readonly code?: string,
    public readonly statusCode?: number
  ) {
    super(message);
    this.name = "PaymentProviderError";
  }
}
