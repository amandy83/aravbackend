import type { ReconciliationEngine } from "../reconciliation";
import { TimeoutAwarePaymentWorker } from "./baseWorker";
import type { PaymentJob, PaymentWorkerContext, ReconciliationJobPayload } from "./types";
import { assertPaymentJobPayload } from "./types";

export class ReconciliationWorker extends TimeoutAwarePaymentWorker<ReconciliationJobPayload> {
  readonly jobType = "RECONCILIATION" as const;

  constructor(private readonly reconciliationEngine: ReconciliationEngine) {
    super();
  }

  protected async processJob(job: PaymentJob<ReconciliationJobPayload>, context: PaymentWorkerContext): Promise<void> {
    const typedJob = assertPaymentJobPayload<ReconciliationJobPayload>(job, "RECONCILIATION");
    this.throwIfCancelled(context);
    await this.reconciliationEngine.reconcile(typedJob.payload.input);
  }
}
