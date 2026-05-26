import type { SecureTraceSanitizer } from "./types";
import type { TraceContext } from "../observability";

const sensitiveTraceKeys = ["token", "secret", "signature", "authorization", "credential", "password"];

export class DefaultSecureTraceSanitizer implements SecureTraceSanitizer {
  sanitize(trace: TraceContext, redactKeys: string[] = sensitiveTraceKeys): TraceContext {
    return {
      ...trace,
      baggage: trace.baggage ? sanitizeRecord(trace.baggage, redactKeys) : undefined,
      traceState: trace.traceState ? sanitizeString(trace.traceState, redactKeys) : undefined
    };
  }
}

function sanitizeRecord(record: Record<string, string>, redactKeys: string[]): Record<string, string> {
  const output: Record<string, string> = {};

  for (const [key, value] of Object.entries(record)) {
    output[key] = redactKeys.some((candidate) => key.toLowerCase().includes(candidate.toLowerCase()))
      ? "[REDACTED]"
      : sanitizeString(value, redactKeys);
  }

  return output;
}

function sanitizeString(value: string, redactKeys: string[]): string {
  if (redactKeys.some((candidate) => value.toLowerCase().includes(candidate.toLowerCase()))) {
    return "[REDACTED]";
  }

  return value;
}
