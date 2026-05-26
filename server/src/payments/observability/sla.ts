import type {
  OperationalAlertSink,
  ProviderSlaThreshold,
  TimeoutEscalationRecord
} from "./types";
import { OperationalAlertPublisher } from "./alerts";

export class ProviderSlaTracker {
  constructor(private readonly thresholds: ProviderSlaThreshold[]) {}

  thresholdFor(input: Omit<ProviderSlaThreshold, "latencyMs">): ProviderSlaThreshold | undefined {
    return this.thresholds.find(
      (threshold) =>
        threshold.provider === input.provider &&
        threshold.environment === input.environment &&
        threshold.operation === input.operation
    );
  }

  isBreached(input: ProviderSlaThreshold): boolean {
    const threshold = this.thresholdFor(input);
    return threshold ? input.latencyMs > threshold.latencyMs : false;
  }
}

export class TimeoutEscalationTracker {
  private readonly alerts: OperationalAlertPublisher;

  constructor(alertSink: OperationalAlertSink) {
    this.alerts = new OperationalAlertPublisher(alertSink);
  }

  track(record: TimeoutEscalationRecord): Promise<void> | void {
    return this.alerts.publish(
      record.severity,
      "TIMEOUT_THRESHOLD_EXCEEDED",
      `Payment operation exceeded timeout: ${record.operation}`,
      record.context,
      {
        operation: record.operation,
        timeoutMs: record.timeoutMs,
        elapsedMs: record.elapsedMs
      }
    );
  }
}
