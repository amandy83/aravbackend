import type { PaymentEnvironment, PaymentProviderName, ProviderPayoutStatus } from "../providers";
import type { PayoutLifecycleState } from "../orchestration";
import type { PaymentJobState, PaymentJobType } from "../workers";
import type { ReconciliationAnomalyType, ReconciliationSeverity } from "../reconciliation";

export type ObservabilitySeverity = "INFO" | "WARN" | "ERROR" | "CRITICAL";

export type ObservabilityJsonPrimitive = string | number | boolean | null;
export type ObservabilityJsonValue =
  | ObservabilityJsonPrimitive
  | ObservabilityJsonValue[]
  | { [key: string]: ObservabilityJsonValue };
export type ObservabilityJsonObject = { [key: string]: ObservabilityJsonValue };

export interface TraceContext {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  traceState?: string;
  baggage?: Record<string, string>;
}

export interface PaymentCorrelationIds {
  correlationId: string;
  idempotencyKey?: string;
  orchestrationId?: string;
  providerTransactionId?: string;
  providerEventId?: string;
  workerId?: string;
  jobId?: string;
}

export interface PaymentObservabilityContext {
  provider?: PaymentProviderName;
  environment?: PaymentEnvironment;
  trace?: TraceContext;
  correlation: PaymentCorrelationIds;
}

export interface StructuredPaymentLogEntry {
  timestamp: string;
  severity: ObservabilitySeverity;
  message: string;
  context: PaymentObservabilityContext;
  eventType?: string;
  data?: ObservabilityJsonObject;
  error?: {
    name: string;
    message: string;
    code?: string;
    stack?: string;
  };
}

export interface StructuredPaymentLogSink {
  write(entry: StructuredPaymentLogEntry): void | Promise<void>;
}

export interface PaymentMetricTags {
  provider?: PaymentProviderName;
  environment?: PaymentEnvironment;
  workerId?: string;
  jobType?: PaymentJobType;
  state?: string;
  anomalyType?: ReconciliationAnomalyType;
  severity?: ObservabilitySeverity | ReconciliationSeverity;
}

export type PaymentMetricName =
  | "payment_payout_latency_ms"
  | "payment_webhook_processing_latency_ms"
  | "payment_reconciliation_anomaly_total"
  | "payment_worker_heartbeat"
  | "payment_worker_job_total"
  | "payment_queue_depth"
  | "payment_provider_sla_latency_ms"
  | "payment_timeout_total"
  | "payment_escalation_total"
  | "payment_audit_event_total";

export interface ProviderMetricsRegistry {
  increment(name: PaymentMetricName, value: number, tags?: PaymentMetricTags): void;
  gauge(name: PaymentMetricName, value: number, tags?: PaymentMetricTags): void;
  histogram(name: PaymentMetricName, value: number, tags?: PaymentMetricTags): void;
}

export interface OperationalAlert {
  alertId: string;
  severity: ObservabilitySeverity;
  classification: IncidentClassification;
  message: string;
  context: PaymentObservabilityContext;
  data?: ObservabilityJsonObject;
  createdAt: Date;
}

export type IncidentClassification =
  | "PROVIDER_DEGRADED"
  | "WEBHOOK_FAILURE"
  | "PAYOUT_STUCK"
  | "RECONCILIATION_ANOMALY"
  | "WORKER_UNHEALTHY"
  | "QUEUE_BACKLOG"
  | "TIMEOUT_THRESHOLD_EXCEEDED"
  | "DATA_CONSISTENCY_RISK";

export interface OperationalAlertSink {
  publish(alert: OperationalAlert): Promise<void> | void;
}

export interface AuditEvent {
  auditId: string;
  severity: ObservabilitySeverity;
  action: string;
  context: PaymentObservabilityContext;
  data?: ObservabilityJsonObject;
  createdAt: Date;
}

export interface AuditEventSink {
  emit(event: AuditEvent): Promise<void> | void;
}

export interface ProviderSlaThreshold {
  provider: PaymentProviderName;
  environment: PaymentEnvironment;
  operation: string;
  latencyMs: number;
}

export interface TimeoutEscalationRecord {
  provider?: PaymentProviderName;
  environment?: PaymentEnvironment;
  operation: string;
  timeoutMs: number;
  elapsedMs: number;
  context: PaymentObservabilityContext;
  severity: ObservabilitySeverity;
  createdAt: Date;
}

export interface PayoutLatencyRecord {
  provider: PaymentProviderName;
  environment: PaymentEnvironment;
  status: ProviderPayoutStatus;
  lifecycleState?: PayoutLifecycleState;
  latencyMs: number;
  context: PaymentObservabilityContext;
}

export interface WebhookProcessingMetricRecord {
  provider: PaymentProviderName;
  environment: PaymentEnvironment;
  eventType: string;
  status: ProviderPayoutStatus;
  latencyMs: number;
  context: PaymentObservabilityContext;
}

export interface WorkerHealthMetricRecord {
  workerId: string;
  jobType?: PaymentJobType;
  state?: PaymentJobState;
  healthy: boolean;
  context: PaymentObservabilityContext;
}
