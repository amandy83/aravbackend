import type { PayoutOrchestrator } from "../orchestration";
import { TimeoutAwarePaymentWorker } from "./baseWorker";
import type { PaymentJob, PaymentWorkerContext, PayoutExecutionJobPayload } from "./types";
import { assertPaymentJobPayload } from "./types";

export class PayoutExecutionWorker extends TimeoutAwarePaymentWorker<PayoutExecutionJobPayload> {
  readonly jobType = "PAYOUT_EXECUTION" as const;

  constructor(private readonly orchestrator: PayoutOrchestrator) {
    super();
  }

  protected async processJob(job: PaymentJob<PayoutExecutionJobPayload>, context: PaymentWorkerContext): Promise<void> {
    const typedJob = assertPaymentJobPayload<PayoutExecutionJobPayload>(job, "PAYOUT_EXECUTION");
    this.throwIfCancelled(context);
    await this.orchestrator.execute(typedJob.payload.input);
  }
}
