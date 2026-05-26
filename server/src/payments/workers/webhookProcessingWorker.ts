import type { PayoutOrchestrator } from "../orchestration";
import { TimeoutAwarePaymentWorker } from "./baseWorker";
import type { PaymentJob, PaymentWorkerContext, WebhookProcessingJobPayload } from "./types";
import { assertPaymentJobPayload } from "./types";

export class WebhookProcessingWorker extends TimeoutAwarePaymentWorker<WebhookProcessingJobPayload> {
  readonly jobType = "WEBHOOK_PROCESSING" as const;

  constructor(private readonly orchestrator: PayoutOrchestrator) {
    super();
  }

  protected async processJob(job: PaymentJob<WebhookProcessingJobPayload>, context: PaymentWorkerContext): Promise<void> {
    const typedJob = assertPaymentJobPayload<WebhookProcessingJobPayload>(job, "WEBHOOK_PROCESSING");
    this.throwIfCancelled(context);
    await this.orchestrator.handleWebhookStatusUpdate({
      event: typedJob.payload.event,
      environment: typedJob.payload.environment
    });
  }
}
