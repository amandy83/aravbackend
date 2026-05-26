import type { PaymentJob, PaymentJobPayload, PaymentWorker, PaymentWorkerContext } from "./types";
import { PaymentWorkerError } from "./errors";

export abstract class TimeoutAwarePaymentWorker<TPayload extends PaymentJobPayload> implements PaymentWorker<TPayload> {
  abstract readonly jobType: PaymentJob<TPayload>["type"];

  async process(job: PaymentJob<TPayload>, context: PaymentWorkerContext): Promise<void> {
    if (context.signal.aborted) {
      throw new PaymentWorkerError("Worker context is already aborted", "cancelled", "WORKER_ABORTED");
    }

    await this.processJob(job, context);
  }

  protected abstract processJob(job: PaymentJob<TPayload>, context: PaymentWorkerContext): Promise<void>;

  protected throwIfCancelled(context: PaymentWorkerContext): void {
    if (context.signal.aborted) {
      throw new PaymentWorkerError("Worker execution was cancelled", "cancelled", "WORKER_CANCELLED");
    }
  }
}
