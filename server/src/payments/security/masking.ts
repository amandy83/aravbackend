import type { PaymentProviderName } from "../providers";

const sensitiveKeys = [
  "apiKey",
  "apiKeySecret",
  "clientSecret",
  "secret",
  "token",
  "accessToken",
  "refreshToken",
  "webhookSecret",
  "signature"
];

export function maskCredential(value: string, visibleChars = 4): string {
  if (value.length <= visibleChars) {
    return "*".repeat(value.length);
  }

  return `${value.slice(0, visibleChars)}${"*".repeat(Math.max(0, value.length - visibleChars))}`;
}

export function maskProviderCredential(value: string, provider?: PaymentProviderName): string {
  if (!provider) {
    return maskCredential(value);
  }

  return `${provider}:${maskCredential(value)}`;
}

export function maskSensitiveObject<T>(input: T): T {
  if (Array.isArray(input)) {
    return input.map((item) => maskSensitiveObject(item)) as T;
  }

  if (!isObject(input)) {
    return input;
  }

  const result: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(input)) {
    result[key] = sensitiveKeys.some((candidate) => key.toLowerCase().includes(candidate.toLowerCase()))
      ? "[REDACTED]"
      : maskSensitiveObject(value);
  }

  return result as T;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
