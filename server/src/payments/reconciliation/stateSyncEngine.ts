import type {
  ProviderStateSyncEngine,
  ReconciliationDatastore,
  ReconciliationSnapshot,
  ReconciliationSubject
} from "./types";
import type { ProviderReconciliationAdapterRegistry } from "./types";

export class DefaultProviderStateSyncEngine implements ProviderStateSyncEngine {
  constructor(
    private readonly datastore: ReconciliationDatastore,
    private readonly providerAdapters: ProviderReconciliationAdapterRegistry,
    private readonly now: () => Date = () => new Date()
  ) {}

  async buildSnapshot(subject: ReconciliationSubject): Promise<ReconciliationSnapshot> {
    const orchestration = await this.datastore.findOrchestration(subject);
    const providerTransaction = await this.datastore.findProviderTransaction(subject);
    const resolvedSubject = {
      ...subject,
      providerTransactionId: subject.providerTransactionId ?? providerTransaction?.providerTransactionId
    };
    const adapter = this.providerAdapters.get(subject.provider);
    const providerRuntime = await adapter.fetchRuntimeState(resolvedSubject);
    const settlement = await adapter.verifySettlement(resolvedSubject);
    const webhooks = await this.datastore.findWebhooks(resolvedSubject);

    return {
      subject: resolvedSubject,
      orchestration,
      providerTransaction,
      providerRuntime,
      webhooks,
      settlement,
      observedAt: this.now()
    };
  }
}
