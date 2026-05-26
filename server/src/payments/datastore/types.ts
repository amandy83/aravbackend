import type {
  PaymentEnvironment,
  PaymentProviderName,
  ProviderPayoutStatus,
  PayoutRecipient
} from "../providers/types";

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export interface PaymentSqlExecutor {
  query<T>(sql: string, params?: readonly unknown[]): Promise<PaymentQueryResult<T>>;
}

export interface PaymentQueryResult<T> {
  rows: T[];
  rowCount: number;
}

export interface PaymentTransactionRunner {
  transaction<T>(work: (executor: PaymentSqlExecutor) => Promise<T>): Promise<T>;
}

export interface ProviderStatusHistoryEntry {
  status: ProviderPayoutStatus;
  changedAt: Date;
  source: "provider_response" | "webhook" | "polling" | "manual_review";
  providerEventId?: string;
}

export interface ProviderTransactionRecord {
  id: string;
  provider: PaymentProviderName;
  environment: PaymentEnvironment;
  idempotencyKey: string;
  providerTransactionId?: string;
  providerReference?: string;
  status: ProviderPayoutStatus;
  amountValue: string;
  amountCurrency: string;
  recipient: PayoutRecipient;
  metadata: Record<string, string>;
  rawResponse?: unknown;
  failureCode?: string;
  failureMessage?: string;
  statusHistory: ProviderStatusHistoryEntry[];
  createdAt: Date;
  updatedAt: Date;
}

export interface PersistProviderTransactionInput {
  provider: PaymentProviderName;
  environment: PaymentEnvironment;
  idempotencyKey: string;
  providerTransactionId?: string;
  providerReference?: string;
  status: ProviderPayoutStatus;
  amountValue: string;
  amountCurrency: string;
  recipient: PayoutRecipient;
  metadata?: Record<string, string>;
  rawResponse?: unknown;
  failureCode?: string;
  failureMessage?: string;
  statusSource: ProviderStatusHistoryEntry["source"];
  providerEventId?: string;
}

export interface WebhookEventRecord {
  id: string;
  provider: PaymentProviderName;
  environment: PaymentEnvironment;
  providerEventId: string;
  eventType: string;
  providerTransactionId?: string;
  normalizedStatus: ProviderPayoutStatus;
  payload: unknown;
  headers: Record<string, string | string[] | undefined>;
  verificationStatus: "verified";
  receivedAt: Date;
  processedAt?: Date;
  createdAt: Date;
}

export interface PersistWebhookEventInput {
  provider: PaymentProviderName;
  environment: PaymentEnvironment;
  providerEventId: string;
  eventType: string;
  providerTransactionId?: string;
  normalizedStatus: ProviderPayoutStatus;
  payload: unknown;
  headers: Record<string, string | string[] | undefined>;
  receivedAt: Date;
}

export interface PayoutExecutionLogRecord {
  id: string;
  provider: PaymentProviderName;
  environment: PaymentEnvironment;
  idempotencyKey?: string;
  providerTransactionId?: string;
  operation: PayoutExecutionOperation;
  previousStatus?: ProviderPayoutStatus;
  nextStatus?: ProviderPayoutStatus;
  message?: string;
  requestPayload?: unknown;
  responsePayload?: unknown;
  errorCode?: string;
  errorMessage?: string;
  createdAt: Date;
}

export type PayoutExecutionOperation =
  | "orchestration_created"
  | "orchestration_validated"
  | "orchestration_queued"
  | "orchestration_executing"
  | "provider_pending"
  | "provider_processing"
  | "orchestration_success"
  | "orchestration_failed"
  | "create_quote"
  | "create_recipient"
  | "create_payout"
  | "create_transfer"
  | "fund_transfer"
  | "retrieve"
  | "poll"
  | "webhook"
  | "status_transition"
  | "error";

export interface CreatePayoutExecutionLogInput {
  provider: PaymentProviderName;
  environment: PaymentEnvironment;
  idempotencyKey?: string;
  providerTransactionId?: string;
  operation: PayoutExecutionOperation;
  previousStatus?: ProviderPayoutStatus;
  nextStatus?: ProviderPayoutStatus;
  message?: string;
  requestPayload?: unknown;
  responsePayload?: unknown;
  errorCode?: string;
  errorMessage?: string;
}

export interface ProviderTransactionQuery {
  provider?: PaymentProviderName;
  environment?: PaymentEnvironment;
  status?: ProviderPayoutStatus;
  providerTransactionId?: string;
  idempotencyKey?: string;
  limit?: number;
  offset?: number;
}

export interface WebhookEventQuery {
  provider?: PaymentProviderName;
  environment?: PaymentEnvironment;
  providerTransactionId?: string;
  eventType?: string;
  limit?: number;
  offset?: number;
}
