import type {
  CreatePayoutExecutionLogInput,
  PaymentSqlExecutor,
  PaymentTransactionRunner,
  PersistProviderTransactionInput,
  PersistWebhookEventInput,
  PayoutExecutionLogRecord,
  ProviderStatusHistoryEntry,
  ProviderTransactionQuery,
  ProviderTransactionRecord,
  WebhookEventQuery,
  WebhookEventRecord
} from "./types";

interface ProviderTransactionRow {
  id: string;
  provider: ProviderTransactionRecord["provider"];
  environment: ProviderTransactionRecord["environment"];
  idempotency_key: string;
  provider_transaction_id: string | null;
  provider_reference: string | null;
  status: ProviderTransactionRecord["status"];
  amount_value: string;
  amount_currency: string;
  recipient: unknown;
  metadata: unknown;
  raw_response: unknown;
  failure_code: string | null;
  failure_message: string | null;
  status_history: unknown;
  created_at: Date;
  updated_at: Date;
}

interface WebhookEventRow {
  id: string;
  provider: WebhookEventRecord["provider"];
  environment: WebhookEventRecord["environment"];
  provider_event_id: string;
  event_type: string;
  provider_transaction_id: string | null;
  normalized_status: WebhookEventRecord["normalizedStatus"];
  payload: unknown;
  headers: unknown;
  verification_status: "verified";
  received_at: Date;
  processed_at: Date | null;
  created_at: Date;
}

interface PayoutExecutionLogRow {
  id: string;
  provider: PayoutExecutionLogRecord["provider"];
  environment: PayoutExecutionLogRecord["environment"];
  idempotency_key: string | null;
  provider_transaction_id: string | null;
  operation: PayoutExecutionLogRecord["operation"];
  previous_status: PayoutExecutionLogRecord["previousStatus"] | null;
  next_status: PayoutExecutionLogRecord["nextStatus"] | null;
  message: string | null;
  request_payload: unknown;
  response_payload: unknown;
  error_code: string | null;
  error_message: string | null;
  created_at: Date;
}

export class ProviderTransactionRepository {
  constructor(private readonly executor: PaymentSqlExecutor) {}

  async persistIdempotent(input: PersistProviderTransactionInput): Promise<ProviderTransactionRecord> {
    const statusEntry: ProviderStatusHistoryEntry = {
      status: input.status,
      changedAt: new Date(),
      source: input.statusSource,
      providerEventId: input.providerEventId
    };
    const result = await this.executor.query<ProviderTransactionRow>(
      `
        INSERT INTO provider_transactions (
          provider,
          environment,
          idempotency_key,
          provider_transaction_id,
          provider_reference,
          status,
          amount_value,
          amount_currency,
          recipient,
          metadata,
          raw_response,
          failure_code,
          failure_message,
          status_history
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11::jsonb, $12, $13, $14::jsonb)
        ON CONFLICT (provider, environment, idempotency_key)
        DO UPDATE SET
          provider_transaction_id = COALESCE(EXCLUDED.provider_transaction_id, provider_transactions.provider_transaction_id),
          provider_reference = COALESCE(EXCLUDED.provider_reference, provider_transactions.provider_reference),
          status = EXCLUDED.status,
          raw_response = EXCLUDED.raw_response,
          failure_code = EXCLUDED.failure_code,
          failure_message = EXCLUDED.failure_message,
          status_history = provider_transactions.status_history || EXCLUDED.status_history,
          updated_at = NOW()
        RETURNING *
      `,
      [
        input.provider,
        input.environment,
        input.idempotencyKey,
        input.providerTransactionId ?? null,
        input.providerReference ?? null,
        input.status,
        input.amountValue,
        input.amountCurrency.toUpperCase(),
        json(input.recipient),
        json(input.metadata ?? {}),
        json(input.rawResponse ?? null),
        input.failureCode ?? null,
        input.failureMessage ?? null,
        json([serializeStatusEntry(statusEntry)])
      ]
    );

    return requireOne(result.rows, "provider transaction").map(mapProviderTransactionRow);
  }

  async findByIdempotencyKey(
    provider: PersistProviderTransactionInput["provider"],
    environment: PersistProviderTransactionInput["environment"],
    idempotencyKey: string
  ): Promise<ProviderTransactionRecord | undefined> {
    const result = await this.executor.query<ProviderTransactionRow>(
      `
        SELECT *
        FROM provider_transactions
        WHERE provider = $1 AND environment = $2 AND idempotency_key = $3
        LIMIT 1
      `,
      [provider, environment, idempotencyKey]
    );

    return result.rows[0] ? mapProviderTransactionRow(result.rows[0]) : undefined;
  }

  async findByProviderTransactionId(
    provider: PersistProviderTransactionInput["provider"],
    environment: PersistProviderTransactionInput["environment"],
    providerTransactionId: string
  ): Promise<ProviderTransactionRecord | undefined> {
    const result = await this.executor.query<ProviderTransactionRow>(
      `
        SELECT *
        FROM provider_transactions
        WHERE provider = $1 AND environment = $2 AND provider_transaction_id = $3
        LIMIT 1
      `,
      [provider, environment, providerTransactionId]
    );

    return result.rows[0] ? mapProviderTransactionRow(result.rows[0]) : undefined;
  }

  async query(input: ProviderTransactionQuery): Promise<ProviderTransactionRecord[]> {
    const { where, params } = buildWhereClause([
      ["provider", input.provider],
      ["environment", input.environment],
      ["status", input.status],
      ["provider_transaction_id", input.providerTransactionId],
      ["idempotency_key", input.idempotencyKey]
    ]);
    const limit = clampLimit(input.limit);
    const offset = Math.max(input.offset ?? 0, 0);
    const result = await this.executor.query<ProviderTransactionRow>(
      `
        SELECT *
        FROM provider_transactions
        ${where}
        ORDER BY created_at DESC
        LIMIT $${params.length + 1}
        OFFSET $${params.length + 2}
      `,
      [...params, limit, offset]
    );

    return result.rows.map(mapProviderTransactionRow);
  }
}

export class WebhookEventRepository {
  constructor(private readonly executor: PaymentSqlExecutor) {}

  async persistDeduplicated(input: PersistWebhookEventInput): Promise<WebhookEventRecord> {
    const result = await this.executor.query<WebhookEventRow>(
      `
        INSERT INTO webhook_events (
          provider,
          environment,
          provider_event_id,
          event_type,
          provider_transaction_id,
          normalized_status,
          payload,
          headers,
          verification_status,
          received_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, 'verified', $9)
        ON CONFLICT (provider, environment, provider_event_id)
        DO UPDATE SET processed_at = COALESCE(webhook_events.processed_at, EXCLUDED.processed_at)
        RETURNING *
      `,
      [
        input.provider,
        input.environment,
        input.providerEventId,
        input.eventType,
        input.providerTransactionId ?? null,
        input.normalizedStatus,
        json(input.payload),
        json(input.headers),
        input.receivedAt
      ]
    );

    return requireOne(result.rows, "webhook event").map(mapWebhookEventRow);
  }

  async hasProviderEvent(
    provider: PersistWebhookEventInput["provider"],
    environment: PersistWebhookEventInput["environment"],
    providerEventId: string
  ): Promise<boolean> {
    const result = await this.executor.query<{ exists: boolean }>(
      `
        SELECT EXISTS (
          SELECT 1 FROM webhook_events
          WHERE provider = $1 AND environment = $2 AND provider_event_id = $3
        ) AS "exists"
      `,
      [provider, environment, providerEventId]
    );

    return result.rows[0]?.exists ?? false;
  }

  async markProcessed(
    provider: PersistWebhookEventInput["provider"],
    environment: PersistWebhookEventInput["environment"],
    providerEventId: string,
    processedAt = new Date()
  ): Promise<void> {
    await this.executor.query(
      `
        UPDATE webhook_events
        SET processed_at = $4
        WHERE provider = $1 AND environment = $2 AND provider_event_id = $3
      `,
      [provider, environment, providerEventId, processedAt]
    );
  }

  async query(input: WebhookEventQuery): Promise<WebhookEventRecord[]> {
    const { where, params } = buildWhereClause([
      ["provider", input.provider],
      ["environment", input.environment],
      ["provider_transaction_id", input.providerTransactionId],
      ["event_type", input.eventType]
    ]);
    const limit = clampLimit(input.limit);
    const offset = Math.max(input.offset ?? 0, 0);
    const result = await this.executor.query<WebhookEventRow>(
      `
        SELECT *
        FROM webhook_events
        ${where}
        ORDER BY received_at DESC
        LIMIT $${params.length + 1}
        OFFSET $${params.length + 2}
      `,
      [...params, limit, offset]
    );

    return result.rows.map(mapWebhookEventRow);
  }
}

export class PayoutExecutionLogRepository {
  constructor(private readonly executor: PaymentSqlExecutor) {}

  async create(input: CreatePayoutExecutionLogInput): Promise<PayoutExecutionLogRecord> {
    const result = await this.executor.query<PayoutExecutionLogRow>(
      `
        INSERT INTO payout_execution_logs (
          provider,
          environment,
          idempotency_key,
          provider_transaction_id,
          operation,
          previous_status,
          next_status,
          message,
          request_payload,
          response_payload,
          error_code,
          error_message
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11, $12)
        RETURNING *
      `,
      [
        input.provider,
        input.environment,
        input.idempotencyKey ?? null,
        input.providerTransactionId ?? null,
        input.operation,
        input.previousStatus ?? null,
        input.nextStatus ?? null,
        input.message ?? null,
        json(input.requestPayload ?? null),
        json(input.responsePayload ?? null),
        input.errorCode ?? null,
        input.errorMessage ?? null
      ]
    );

    return requireOne(result.rows, "payout execution log").map(mapPayoutExecutionLogRow);
  }

  async findByProviderTransactionId(
    provider: CreatePayoutExecutionLogInput["provider"],
    environment: CreatePayoutExecutionLogInput["environment"],
    providerTransactionId: string
  ): Promise<PayoutExecutionLogRecord[]> {
    const result = await this.executor.query<PayoutExecutionLogRow>(
      `
        SELECT *
        FROM payout_execution_logs
        WHERE provider = $1 AND environment = $2 AND provider_transaction_id = $3
        ORDER BY created_at ASC
      `,
      [provider, environment, providerTransactionId]
    );

    return result.rows.map(mapPayoutExecutionLogRow);
  }
}

export class PaymentPersistenceUnitOfWork {
  constructor(private readonly runner: PaymentTransactionRunner) {}

  async transaction<T>(work: (repositories: PaymentRepositories) => Promise<T>): Promise<T> {
    return this.runner.transaction((executor) => work(createPaymentRepositories(executor)));
  }
}

export interface PaymentRepositories {
  providerTransactions: ProviderTransactionRepository;
  webhookEvents: WebhookEventRepository;
  payoutExecutionLogs: PayoutExecutionLogRepository;
}

export function createPaymentRepositories(executor: PaymentSqlExecutor): PaymentRepositories {
  return {
    providerTransactions: new ProviderTransactionRepository(executor),
    webhookEvents: new WebhookEventRepository(executor),
    payoutExecutionLogs: new PayoutExecutionLogRepository(executor)
  };
}

function mapProviderTransactionRow(row: ProviderTransactionRow): ProviderTransactionRecord {
  return {
    id: row.id,
    provider: row.provider,
    environment: row.environment,
    idempotencyKey: row.idempotency_key,
    providerTransactionId: row.provider_transaction_id ?? undefined,
    providerReference: row.provider_reference ?? undefined,
    status: row.status,
    amountValue: row.amount_value,
    amountCurrency: row.amount_currency,
    recipient: row.recipient as ProviderTransactionRecord["recipient"],
    metadata: (row.metadata ?? {}) as Record<string, string>,
    rawResponse: row.raw_response ?? undefined,
    failureCode: row.failure_code ?? undefined,
    failureMessage: row.failure_message ?? undefined,
    statusHistory: parseStatusHistory(row.status_history),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapWebhookEventRow(row: WebhookEventRow): WebhookEventRecord {
  return {
    id: row.id,
    provider: row.provider,
    environment: row.environment,
    providerEventId: row.provider_event_id,
    eventType: row.event_type,
    providerTransactionId: row.provider_transaction_id ?? undefined,
    normalizedStatus: row.normalized_status,
    payload: row.payload,
    headers: (row.headers ?? {}) as WebhookEventRecord["headers"],
    verificationStatus: row.verification_status,
    receivedAt: row.received_at,
    processedAt: row.processed_at ?? undefined,
    createdAt: row.created_at
  };
}

function mapPayoutExecutionLogRow(row: PayoutExecutionLogRow): PayoutExecutionLogRecord {
  return {
    id: row.id,
    provider: row.provider,
    environment: row.environment,
    idempotencyKey: row.idempotency_key ?? undefined,
    providerTransactionId: row.provider_transaction_id ?? undefined,
    operation: row.operation,
    previousStatus: row.previous_status ?? undefined,
    nextStatus: row.next_status ?? undefined,
    message: row.message ?? undefined,
    requestPayload: row.request_payload ?? undefined,
    responsePayload: row.response_payload ?? undefined,
    errorCode: row.error_code ?? undefined,
    errorMessage: row.error_message ?? undefined,
    createdAt: row.created_at
  };
}

function parseStatusHistory(value: unknown): ProviderStatusHistoryEntry[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.map((entry) => ({
    ...(entry as Omit<ProviderStatusHistoryEntry, "changedAt"> & { changedAt: string }),
    changedAt: new Date((entry as { changedAt: string }).changedAt)
  }));
}

function serializeStatusEntry(entry: ProviderStatusHistoryEntry): Record<string, unknown> {
  return {
    ...entry,
    changedAt: entry.changedAt.toISOString()
  };
}

function json(value: unknown): string {
  return JSON.stringify(value);
}

function requireOne<T>(rows: T[], entity: string): { map<TResult>(mapper: (row: T) => TResult): TResult } {
  const row = rows[0];

  if (!row) {
    throw new Error(`Expected ${entity} persistence query to return one row`);
  }

  return {
    map: (mapper) => mapper(row)
  };
}

function buildWhereClause(filters: Array<[string, unknown | undefined]>): { where: string; params: unknown[] } {
  const params: unknown[] = [];
  const clauses: string[] = [];

  for (const [column, value] of filters) {
    if (value === undefined) {
      continue;
    }

    params.push(value);
    clauses.push(`${column} = $${params.length}`);
  }

  return {
    where: clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "",
    params
  };
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined) {
    return 100;
  }

  return Math.min(Math.max(limit, 1), 500);
}
