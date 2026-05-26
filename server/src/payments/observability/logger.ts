import type {
  ObservabilitySeverity,
  ObservabilityJsonObject,
  PaymentObservabilityContext,
  StructuredPaymentLogEntry,
  StructuredPaymentLogSink
} from "./types";

export class StructuredPaymentLogger {
  constructor(private readonly sink: StructuredPaymentLogSink) {}

  info(message: string, context: PaymentObservabilityContext, data?: ObservabilityJsonObject): Promise<void> | void {
    return this.write("INFO", message, context, data);
  }

  warn(message: string, context: PaymentObservabilityContext, data?: ObservabilityJsonObject): Promise<void> | void {
    return this.write("WARN", message, context, data);
  }

  error(message: string, context: PaymentObservabilityContext, error: unknown, data?: ObservabilityJsonObject): Promise<void> | void {
    return this.write("ERROR", message, context, data, error);
  }

  critical(message: string, context: PaymentObservabilityContext, error: unknown, data?: ObservabilityJsonObject): Promise<void> | void {
    return this.write("CRITICAL", message, context, data, error);
  }

  write(
    severity: ObservabilitySeverity,
    message: string,
    context: PaymentObservabilityContext,
    data?: ObservabilityJsonObject,
    error?: unknown
  ): Promise<void> | void {
    const entry: StructuredPaymentLogEntry = {
      timestamp: new Date().toISOString(),
      severity,
      message,
      context,
      data,
      error: error ? serializeError(error) : undefined
    };

    return this.sink.write(entry);
  }
}

export class ConsoleJsonPaymentLogSink implements StructuredPaymentLogSink {
  write(entry: StructuredPaymentLogEntry): void {
    console.log(JSON.stringify(entry));
  }
}

function serializeError(error: unknown): StructuredPaymentLogEntry["error"] {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack
    };
  }

  return {
    name: "UnknownError",
    message: String(error)
  };
}
