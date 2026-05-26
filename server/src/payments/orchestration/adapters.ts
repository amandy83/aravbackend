import type { PaymentProvider, PaymentProviderName, PayoutRequest, ProviderPayoutResponse } from "../providers";
import type { PaymentProviderFactory, ProviderExecutionAdapter, ProviderExecutionAdapterRegistry } from "./types";

export class PaymentProviderExecutionAdapter implements ProviderExecutionAdapter {
  constructor(
    readonly provider: PaymentProviderName,
    private readonly paymentProvider: PaymentProvider
  ) {}

  execute(request: PayoutRequest): Promise<ProviderPayoutResponse> {
    return this.paymentProvider.executePayout(request);
  }
}

export class StaticProviderExecutionAdapterRegistry implements ProviderExecutionAdapterRegistry {
  private readonly adapters = new Map<PaymentProviderName, ProviderExecutionAdapter>();

  constructor(adapters: ProviderExecutionAdapter[]) {
    for (const adapter of adapters) {
      this.adapters.set(adapter.provider, adapter);
    }
  }

  get(provider: PaymentProviderName): ProviderExecutionAdapter {
    const adapter = this.adapters.get(provider);

    if (!adapter) {
      throw new Error(`Missing provider execution adapter: ${provider}`);
    }

    return adapter;
  }
}

export class FactoryBackedProviderExecutionAdapterRegistry implements ProviderExecutionAdapterRegistry {
  constructor(private readonly factory: PaymentProviderFactory) {}

  get(provider: PaymentProviderName): ProviderExecutionAdapter {
    return new PaymentProviderExecutionAdapter(provider, this.factory.create(provider));
  }
}
