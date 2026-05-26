import type { PaymentProviderName } from "../providers";
import type { ProviderCapability, ProviderCapabilityRegistry } from "./types";

const capabilities: Record<PaymentProviderName, ProviderCapability> = {
  stripe: {
    provider: "stripe",
    supportsPayouts: true,
    supportsWebhooks: true,
    supportsPolling: true,
    requiredRecipientFields: ["providerAccountId"]
  },
  paypal: {
    provider: "paypal",
    supportsPayouts: true,
    supportsWebhooks: true,
    supportsPolling: true,
    requiredRecipientFields: ["email"]
  },
  wise: {
    provider: "wise",
    supportsPayouts: true,
    supportsWebhooks: true,
    supportsPolling: true,
    requiredRecipientFields: ["providerAccountId", "wiseAccount"]
  }
};

export class StaticProviderCapabilityRegistry implements ProviderCapabilityRegistry {
  get(provider: PaymentProviderName): ProviderCapability {
    return capabilities[provider];
  }

  list(): ProviderCapability[] {
    return Object.values(capabilities);
  }
}
