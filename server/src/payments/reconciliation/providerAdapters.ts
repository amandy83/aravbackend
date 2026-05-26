import type { PaymentProviderName, ProviderPayoutResponse } from "../providers";
import type {
  ProviderReconciliationAdapter,
  ProviderReconciliationAdapterRegistry,
  ProviderRuntimeReader,
  ProviderRuntimeState,
  ReconciliationSubject,
  SettlementVerificationContract,
  SettlementVerificationSnapshot
} from "./types";

export class RuntimeReaderReconciliationAdapter implements ProviderReconciliationAdapter {
  constructor(
    readonly provider: PaymentProviderName,
    private readonly reader: ProviderRuntimeReader,
    private readonly settlementVerifier?: SettlementVerificationContract
  ) {}

  async fetchRuntimeState(subject: ReconciliationSubject): Promise<ProviderRuntimeState | undefined> {
    if (!subject.providerTransactionId) {
      return undefined;
    }

    const response = await this.reader.retrieve(subject.providerTransactionId);

    return runtimeStateFromProviderResponse(response, subject.providerTransactionId);
  }

  verifySettlement(subject: ReconciliationSubject): Promise<SettlementVerificationSnapshot | undefined> {
    return this.settlementVerifier?.verify(subject) ?? Promise.resolve(undefined);
  }
}

export class StaticProviderReconciliationAdapterRegistry implements ProviderReconciliationAdapterRegistry {
  private readonly adapters = new Map<PaymentProviderName, ProviderReconciliationAdapter>();

  constructor(adapters: ProviderReconciliationAdapter[]) {
    for (const adapter of adapters) {
      this.adapters.set(adapter.provider, adapter);
    }
  }

  get(provider: PaymentProviderName): ProviderReconciliationAdapter {
    const adapter = this.adapters.get(provider);

    if (!adapter) {
      throw new Error(`Missing provider reconciliation adapter: ${provider}`);
    }

    return adapter;
  }
}

function runtimeStateFromProviderResponse(
  response: ProviderPayoutResponse,
  fallbackProviderTransactionId: string
): ProviderRuntimeState {
  return {
    provider: response.provider,
    environment: response.environment,
    providerTransactionId: response.providerTransactionId ?? fallbackProviderTransactionId,
    status: response.status,
    rawResponse: response.rawResponse,
    observedAt: new Date()
  };
}
