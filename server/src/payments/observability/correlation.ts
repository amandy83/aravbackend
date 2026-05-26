import { randomUUID } from "crypto";
import type { PaymentCorrelationIds, PaymentObservabilityContext, TraceContext } from "./types";

export function createPaymentCorrelationIds(input: Partial<PaymentCorrelationIds> = {}): PaymentCorrelationIds {
  return {
    correlationId: input.correlationId ?? randomUUID(),
    idempotencyKey: input.idempotencyKey,
    orchestrationId: input.orchestrationId,
    providerTransactionId: input.providerTransactionId,
    providerEventId: input.providerEventId,
    workerId: input.workerId,
    jobId: input.jobId
  };
}

export function childTraceContext(parent: TraceContext): TraceContext {
  return {
    traceId: parent.traceId,
    spanId: randomUUID(),
    parentSpanId: parent.spanId,
    traceState: parent.traceState,
    baggage: parent.baggage
  };
}

export function createTraceContext(input: Partial<TraceContext> = {}): TraceContext {
  return {
    traceId: input.traceId ?? randomUUID(),
    spanId: input.spanId ?? randomUUID(),
    parentSpanId: input.parentSpanId,
    traceState: input.traceState,
    baggage: input.baggage
  };
}

export function linkWebhookToPayoutTrace(
  context: PaymentObservabilityContext,
  providerEventId: string,
  providerTransactionId?: string
): PaymentObservabilityContext {
  return {
    ...context,
    correlation: {
      ...context.correlation,
      providerEventId,
      providerTransactionId: providerTransactionId ?? context.correlation.providerTransactionId
    }
  };
}
