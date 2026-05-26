import type {
  PaymentMetricName,
  PaymentMetricTags,
  ProviderMetricsRegistry,
  PayoutLatencyRecord,
  WebhookProcessingMetricRecord,
  WorkerHealthMetricRecord
} from "./types";
import type { ReconciliationAnomaly } from "../reconciliation";

export class NoopProviderMetricsRegistry implements ProviderMetricsRegistry {
  increment(_name: PaymentMetricName, _value: number, _tags?: PaymentMetricTags): void {}
  gauge(_name: PaymentMetricName, _value: number, _tags?: PaymentMetricTags): void {}
  histogram(_name: PaymentMetricName, _value: number, _tags?: PaymentMetricTags): void {}
}

export class PaymentMetricsRecorder {
  constructor(private readonly registry: ProviderMetricsRegistry) {}

  recordPayoutLatency(record: PayoutLatencyRecord): void {
    this.registry.histogram("payment_payout_latency_ms", record.latencyMs, {
      provider: record.provider,
      environment: record.environment,
      state: record.lifecycleState ?? record.status
    });
  }

  recordWebhookProcessing(record: WebhookProcessingMetricRecord): void {
    this.registry.histogram("payment_webhook_processing_latency_ms", record.latencyMs, {
      provider: record.provider,
      environment: record.environment,
      state: record.status
    });
  }

  recordReconciliationAnomaly(anomaly: ReconciliationAnomaly, provider?: PaymentMetricTags["provider"]): void {
    this.registry.increment("payment_reconciliation_anomaly_total", 1, {
      provider,
      anomalyType: anomaly.type,
      severity: anomaly.severity
    });
  }

  recordWorkerHealth(record: WorkerHealthMetricRecord): void {
    this.registry.gauge("payment_worker_heartbeat", record.healthy ? 1 : 0, {
      workerId: record.workerId,
      jobType: record.jobType,
      state: record.state
    });
  }

  recordQueueDepth(depth: number, tags?: PaymentMetricTags): void {
    this.registry.gauge("payment_queue_depth", depth, tags);
  }
}
