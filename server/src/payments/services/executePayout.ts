import { getPaymentConfig, type PaymentConfig } from "../config/paymentConfig";
import {
  PayPalPaymentProvider,
  StripePaymentProvider,
  WisePaymentProvider,
  type PaymentProvider,
  type PaymentProviderName,
  type PayoutRequest,
  type ProviderPayoutResponse
} from "../providers";

export interface ExecutePayoutOptions {
  provider?: PaymentProviderName;
  config?: PaymentConfig;
}

export async function executePayout(
  request: PayoutRequest,
  options: ExecutePayoutOptions = {}
): Promise<ProviderPayoutResponse> {
  const config = options.config ?? getPaymentConfig();
  const providerName = options.provider ?? config.defaultProvider;
  const provider = createPaymentProvider(providerName, config);

  return provider.executePayout(request);
}

export function createPaymentProvider(providerName: PaymentProviderName, config: PaymentConfig): PaymentProvider {
  switch (providerName) {
    case "stripe":
      return new StripePaymentProvider(config.providers.stripe);
    case "paypal":
      return new PayPalPaymentProvider(config.providers.paypal);
    case "wise":
      return new WisePaymentProvider(config.providers.wise);
    default:
      return assertNever(providerName);
  }
}

function assertNever(value: never): never {
  throw new Error(`Unsupported payment provider: ${value}`);
}
