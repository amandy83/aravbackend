import Stripe from "stripe";
import type { StripePaymentConfig } from "../../config/paymentConfig";

export function createStripeClient(config: StripePaymentConfig): Stripe {
  return new Stripe(config.apiKey, {
    maxNetworkRetries: 2,
    timeout: config.requestTimeoutMs
  });
}
