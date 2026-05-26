import { TimeoutAwarePaymentWorker } from "./baseWorker";
import type { PaymentJob, PaymentWorkerContext, ProviderPollingHandler, ProviderPollingJobPayload } from "./types";
import { assertPaymentJobPayload } from "./types";

export class ProviderPollingWorker extends TimeoutAwarePaymentWorker<ProviderPollingJobPayload> {
  readonly jobType = "PROVIDER_POLLING" as const;

  constructor(private readonly pollingHandler: ProviderPollingHandler) {
    super();
  }

  protected async processJob(job: PaymentJob<ProviderPollingJobPayload>, context: PaymentWorkerContext): Promise<void> {
    const typedJob = assertPaymentJobPayload<ProviderPollingJobPayload>(job, "PROVIDER_POLLING");
    this.throwIfCancelled(context);
    await this.pollingHandler.poll(typedJob.payload.subject);
  }
}
