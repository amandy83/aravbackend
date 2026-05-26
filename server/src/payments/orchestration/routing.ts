import type { PaymentProviderName, PayoutRecipient } from "../providers";
import type { ProviderCapability, ProviderCapabilityRegistry, ProviderRoutingContext, ProviderRoutingStrategy } from "./types";

export class DefaultProviderRoutingStrategy implements ProviderRoutingStrategy {
  selectProvider(context: ProviderRoutingContext, registry: ProviderCapabilityRegistry): PaymentProviderName {
    const preferred = context.requestedProvider ?? context.config.defaultProvider;
    const preferredCapability = registry.get(preferred);

    if (canRouteToProvider(preferredCapability, context.request.recipient, context.request.amount.currency)) {
      return preferred;
    }

    const fallback = registry
      .list()
      .find((capability) => canRouteToProvider(capability, context.request.recipient, context.request.amount.currency));

    if (!fallback) {
      throw new Error("No payment provider can satisfy the payout request recipient/currency requirements");
    }

    return fallback.provider;
  }
}

function canRouteToProvider(
  capability: ProviderCapability,
  recipient: PayoutRecipient,
  currency: string
): boolean {
  if (!capability.supportsPayouts) {
    return false;
  }

  if (capability.supportedCurrencies && !capability.supportedCurrencies.includes(currency.toUpperCase())) {
    return false;
  }

  return capability.requiredRecipientFields.some((field) => Boolean(recipient[field]));
}
