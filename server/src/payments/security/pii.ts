import type { SensitiveFieldFilter, SensitivePayloadFilter } from "./types";

const piiKeys = ["email", "phone", "address", "ssn", "iban", "routing", "accountNumber", "name"];

export class DefaultSensitiveFieldFilter implements SensitiveFieldFilter, SensitivePayloadFilter {
  filter<T>(value: T): T {
    return redact(value);
  }
}

export function redact<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => redact(item)) as T;
  }

  if (!isObject(value)) {
    return value;
  }

  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    output[key] = piiKeys.some((candidate) => key.toLowerCase().includes(candidate.toLowerCase()))
      ? "[REDACTED]"
      : redact(entry);
  }

  return output as T;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
