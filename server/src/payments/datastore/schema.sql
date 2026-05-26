CREATE TABLE IF NOT EXISTS provider_transactions (
  id BIGSERIAL PRIMARY KEY,
  provider VARCHAR(32) NOT NULL,
  environment VARCHAR(16) NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  provider_transaction_id VARCHAR(255),
  provider_reference VARCHAR(255),
  status VARCHAR(32) NOT NULL,
  amount_value VARCHAR(64) NOT NULL,
  amount_currency CHAR(3) NOT NULL,
  recipient JSONB NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  raw_response JSONB,
  failure_code VARCHAR(255),
  failure_message TEXT,
  status_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT provider_transactions_provider_check CHECK (provider IN ('stripe', 'paypal', 'wise')),
  CONSTRAINT provider_transactions_environment_check CHECK (environment IN ('sandbox', 'live')),
  CONSTRAINT provider_transactions_status_check CHECK (
    status IN ('pending', 'processing', 'succeeded', 'failed', 'canceled', 'requires_action', 'unknown')
  ),
  CONSTRAINT provider_transactions_idempotency_unique UNIQUE (provider, environment, idempotency_key),
  CONSTRAINT provider_transactions_provider_id_unique UNIQUE (provider, environment, provider_transaction_id)
);

CREATE INDEX IF NOT EXISTS provider_transactions_status_idx
  ON provider_transactions (provider, environment, status);

CREATE INDEX IF NOT EXISTS provider_transactions_created_at_idx
  ON provider_transactions (created_at);

CREATE TABLE IF NOT EXISTS webhook_events (
  id BIGSERIAL PRIMARY KEY,
  provider VARCHAR(32) NOT NULL,
  environment VARCHAR(16) NOT NULL,
  provider_event_id VARCHAR(255) NOT NULL,
  event_type VARCHAR(255) NOT NULL,
  provider_transaction_id VARCHAR(255),
  normalized_status VARCHAR(32) NOT NULL,
  payload JSONB NOT NULL,
  headers JSONB NOT NULL,
  verification_status VARCHAR(32) NOT NULL,
  received_at TIMESTAMPTZ NOT NULL,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT webhook_events_provider_check CHECK (provider IN ('stripe', 'paypal', 'wise')),
  CONSTRAINT webhook_events_environment_check CHECK (environment IN ('sandbox', 'live')),
  CONSTRAINT webhook_events_status_check CHECK (
    normalized_status IN ('pending', 'processing', 'succeeded', 'failed', 'canceled', 'requires_action', 'unknown')
  ),
  CONSTRAINT webhook_events_verification_check CHECK (verification_status IN ('verified')),
  CONSTRAINT webhook_events_dedupe_unique UNIQUE (provider, environment, provider_event_id)
);

CREATE INDEX IF NOT EXISTS webhook_events_provider_transaction_idx
  ON webhook_events (provider, environment, provider_transaction_id);

CREATE INDEX IF NOT EXISTS webhook_events_received_at_idx
  ON webhook_events (received_at);

CREATE TABLE IF NOT EXISTS payout_execution_logs (
  id BIGSERIAL PRIMARY KEY,
  provider VARCHAR(32) NOT NULL,
  environment VARCHAR(16) NOT NULL,
  idempotency_key VARCHAR(128),
  provider_transaction_id VARCHAR(255),
  operation VARCHAR(64) NOT NULL,
  previous_status VARCHAR(32),
  next_status VARCHAR(32),
  message TEXT,
  request_payload JSONB,
  response_payload JSONB,
  error_code VARCHAR(255),
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT payout_execution_logs_provider_check CHECK (provider IN ('stripe', 'paypal', 'wise')),
  CONSTRAINT payout_execution_logs_environment_check CHECK (environment IN ('sandbox', 'live')),
  CONSTRAINT payout_execution_logs_previous_status_check CHECK (
    previous_status IS NULL OR previous_status IN ('pending', 'processing', 'succeeded', 'failed', 'canceled', 'requires_action', 'unknown')
  ),
  CONSTRAINT payout_execution_logs_next_status_check CHECK (
    next_status IS NULL OR next_status IN ('pending', 'processing', 'succeeded', 'failed', 'canceled', 'requires_action', 'unknown')
  )
);

CREATE INDEX IF NOT EXISTS payout_execution_logs_transaction_idx
  ON payout_execution_logs (provider, environment, provider_transaction_id);

CREATE INDEX IF NOT EXISTS payout_execution_logs_idempotency_idx
  ON payout_execution_logs (provider, environment, idempotency_key);

CREATE INDEX IF NOT EXISTS payout_execution_logs_created_at_idx
  ON payout_execution_logs (created_at);
