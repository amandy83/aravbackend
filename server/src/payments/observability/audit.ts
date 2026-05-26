import { randomUUID } from "crypto";
import type {
  AuditEvent,
  AuditEventSink,
  ObservabilityJsonObject,
  ObservabilitySeverity,
  PaymentObservabilityContext
} from "./types";

export class PaymentAuditEventEmitter {
  constructor(private readonly sink: AuditEventSink) {}

  emit(
    severity: ObservabilitySeverity,
    action: string,
    context: PaymentObservabilityContext,
    data?: ObservabilityJsonObject
  ): Promise<void> | void {
    return this.sink.emit({
      auditId: randomUUID(),
      severity,
      action,
      context,
      data,
      createdAt: new Date()
    });
  }
}
