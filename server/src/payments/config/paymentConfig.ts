import type { PaymentEnvironment, PaymentProviderName } from "../providers/types";

export interface StripePaymentConfig {
  provider: "stripe";
  environment: PaymentEnvironment;
  apiKey: string;
  webhookSecret: string;
  requestTimeoutMs: number;
  payoutPollIntervalMs: number;
  payoutPollTimeoutMs: number;
  webhookReplayToleranceMs: number;
}

export interface PayPalPaymentConfig {
  provider: "paypal";
  environment: PaymentEnvironment;
  clientId: string;
  clientSecret: string;
  baseUrl: string;
  webhookId: string;
  requestTimeoutMs: number;
  payoutPollIntervalMs: number;
  payoutPollTimeoutMs: number;
  webhookReplayToleranceMs: number;
}

export interface WisePaymentConfig {
  provider: "wise";
  environment: PaymentEnvironment;
  apiToken: string;
  profileId: string;
  sourceCurrency: string;
  baseUrl: string;
  webhookPublicKey?: string;
  requestTimeoutMs: number;
  transferPollIntervalMs: number;
  transferPollTimeoutMs: number;
  webhookReplayToleranceMs: number;
}

export interface PaymentConfig {
  environment: PaymentEnvironment;
  defaultProvider: PaymentProviderName;
  providers: {
    stripe: StripePaymentConfig;
    paypal: PayPalPaymentConfig;
    wise: WisePaymentConfig;
  };
}

const providerNames: PaymentProviderName[] = ["stripe", "paypal", "wise"];

export function getPaymentConfig(env: NodeJS.ProcessEnv = process.env): PaymentConfig {
  const environment = parseEnvironment(env.PAYMENT_ENVIRONMENT);
  const defaultProvider = parseProviderName(env.DEFAULT_PAYMENT_PROVIDER);

  return {
    environment,
    defaultProvider,
    providers: {
      stripe: {
        provider: "stripe",
        environment,
        apiKey: requiredEnv(env, "STRIPE_SECRET_KEY"),
        webhookSecret: requiredEnv(env, "STRIPE_WEBHOOK_SECRET"),
        requestTimeoutMs: parsePositiveInteger(env.STRIPE_REQUEST_TIMEOUT_MS, 30_000),
        payoutPollIntervalMs: parsePositiveInteger(env.STRIPE_PAYOUT_POLL_INTERVAL_MS, 2_000),
        payoutPollTimeoutMs: parsePositiveInteger(env.STRIPE_PAYOUT_POLL_TIMEOUT_MS, 60_000),
        webhookReplayToleranceMs: parsePositiveInteger(env.STRIPE_WEBHOOK_REPLAY_TOLERANCE_MS, 300_000)
      },
      paypal: {
        provider: "paypal",
        environment,
        clientId: requiredEnv(env, "PAYPAL_CLIENT_ID"),
        clientSecret: requiredEnv(env, "PAYPAL_CLIENT_SECRET"),
        webhookId: requiredEnv(env, "PAYPAL_WEBHOOK_ID"),
        requestTimeoutMs: parsePositiveInteger(env.PAYPAL_REQUEST_TIMEOUT_MS, 30_000),
        payoutPollIntervalMs: parsePositiveInteger(env.PAYPAL_PAYOUT_POLL_INTERVAL_MS, 2_000),
        payoutPollTimeoutMs: parsePositiveInteger(env.PAYPAL_PAYOUT_POLL_TIMEOUT_MS, 60_000),
        webhookReplayToleranceMs: parsePositiveInteger(env.PAYPAL_WEBHOOK_REPLAY_TOLERANCE_MS, 300_000),
        baseUrl:
          env.PAYPAL_BASE_URL ??
          (environment === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com")
      },
      wise: {
        provider: "wise",
        environment,
        apiToken: requiredEnv(env, "WISE_API_TOKEN"),
        profileId: requiredEnv(env, "WISE_PROFILE_ID"),
        sourceCurrency: requiredEnv(env, "WISE_SOURCE_CURRENCY").toUpperCase(),
        baseUrl:
          env.WISE_BASE_URL ??
          (environment === "live" ? "https://api.wise.com" : "https://api.wise-sandbox.com"),
        webhookPublicKey: env.WISE_WEBHOOK_PUBLIC_KEY,
        requestTimeoutMs: parsePositiveInteger(env.WISE_REQUEST_TIMEOUT_MS, 30_000),
        transferPollIntervalMs: parsePositiveInteger(env.WISE_TRANSFER_POLL_INTERVAL_MS, 2_000),
        transferPollTimeoutMs: parsePositiveInteger(env.WISE_TRANSFER_POLL_TIMEOUT_MS, 60_000),
        webhookReplayToleranceMs: parsePositiveInteger(env.WISE_WEBHOOK_REPLAY_TOLERANCE_MS, 300_000)
      }
    }
  };
}

function parseEnvironment(value: string | undefined): PaymentEnvironment {
  if (value === "sandbox" || value === "live") {
    return value;
  }

  return "sandbox";
}

function parseProviderName(value: string | undefined): PaymentProviderName {
  if (providerNames.includes(value as PaymentProviderName)) {
    return value as PaymentProviderName;
  }

  return "stripe";
}

function requiredEnv(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];

  if (!value) {
    throw new Error(`Missing required payment environment variable: ${name}`);
  }

  return value;
}

function parsePositiveInteger(value: string | undefined, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }

  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Payment environment variable must be a positive integer: ${value}`);
  }

  return parsed;
}
