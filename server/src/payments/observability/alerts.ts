import { randomUUID } from "crypto";
import type {
  IncidentClassification,
  ObservabilitySeverity,
  ObservabilityJsonObject,
  OperationalAlert,
  OperationalAlertSink,
  PaymentObservabilityContext
} from "./types";

export class OperationalAlertPublisher {
  constructor(private readonly sink: OperationalAlertSink) {}

  publish(
    severity: ObservabilitySeverity,
    classification: IncidentClassification,
    message: string,
    context: PaymentObservabilityContext,
    data?: ObservabilityJsonObject
  ): Promise<void> | void {
    const alert: OperationalAlert = {
      alertId: randomUUID(),
      severity,
      classification,
      message,
      context,
      data,
      createdAt: new Date()
    };

    return this.sink.publish(alert);
  }
}
