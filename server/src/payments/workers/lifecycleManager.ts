import { setTimeout as delay } from "timers/promises";
import { classifyWorkerError } from "./errors";
import { NoAutomaticRetryPolicy } from "./retryPolicy";
import type {
  JobRetryPolicy,
  PaymentJob,
  PaymentJobPayload,
  PaymentWorker,
  WorkerLifecycleManagerOptions
} from "./types";

export class PaymentWorkerLifecycleManager {
  private readonly workersByType = new Map<string, PaymentWorker>();
  private readonly retryPolicy: JobRetryPolicy;

  constructor(
    private readonly options: WorkerLifecycleManagerOptions,
    retryPolicy: JobRetryPolicy = new NoAutomaticRetryPolicy()
  ) {
    this.retryPolicy = retryPolicy;

    for (const worker of options.workers) {
      this.workersByType.set(worker.jobType, worker);
    }
  }

  async runOnce(signal: AbortSignal): Promise<boolean> {
    const job = await this.options.queue.reserve({
      workerId: this.options.workerId,
      jobTypes: this.options.workers.map((worker) => worker.jobType),
      leaseMs: this.options.leaseMs
    });

    if (!job) {
      return false;
    }

    await this.processReservedJob(job, signal);
    return true;
  }

  async runLoop(signal: AbortSignal, idleDelayMs = 1_000): Promise<void> {
    while (!signal.aborted) {
      const processed = await this.runOnce(signal);

      if (!processed) {
        await delay(idleDelayMs, undefined, { signal });
      }
    }
  }

  private async processReservedJob(job: PaymentJob, parentSignal: AbortSignal): Promise<void> {
    const startedAt = new Date();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.options.jobTimeoutMs);
    const abortForwarder = () => controller.abort();
    parentSignal.addEventListener("abort", abortForwarder, { once: true });

    try {
      await this.options.queue.markRunning(job.jobId, this.options.workerId);
      await this.options.heartbeatStore.beat(this.options.workerId, job.jobId, new Date());
      await this.audit(job, "RUNNING", "Payment job started");
      await this.workerFor(job).process(job as PaymentJob<PaymentJobPayload>, {
        workerId: this.options.workerId,
        signal: controller.signal,
        startedAt,
        timeoutMs: this.options.jobTimeoutMs
      });
      await this.options.queue.markCompleted(job.jobId, this.options.workerId);
      this.options.metrics?.increment("payment_job_completed", { type: job.type });
      this.options.metrics?.observe("payment_job_duration_ms", Date.now() - startedAt.getTime(), { type: job.type });
      await this.audit(job, "COMPLETED", "Payment job completed");
    } catch (error) {
      const classified = classifyWorkerError(error);
      const shouldRetry = this.retryPolicy.shouldRetry(job, classified);

      if (shouldRetry) {
        await this.options.queue.markFailed(job.jobId, this.options.workerId, classified);
        this.options.metrics?.increment("payment_job_failed", { type: job.type, category: classified.category });
        await this.audit(job, "FAILED", classified.message);
      } else {
        await this.options.queue.moveToDeadLetter(job.jobId, this.options.workerId, classified);
        await this.options.deadLetterQueue.publish(job, classified);
        this.options.metrics?.increment("payment_job_dead_lettered", { type: job.type, category: classified.category });
        await this.audit(job, "DEAD_LETTER", classified.message);
      }
    } finally {
      clearTimeout(timeout);
      parentSignal.removeEventListener("abort", abortForwarder);
      await this.options.heartbeatStore.beat(this.options.workerId, undefined, new Date());
    }
  }

  private workerFor(job: PaymentJob): PaymentWorker {
    const worker = this.workersByType.get(job.type);

    if (!worker) {
      throw new Error(`No worker registered for job type ${job.type}`);
    }

    return worker;
  }

  private async audit(job: PaymentJob, state: PaymentJob["state"], message: string): Promise<void> {
    await this.options.auditLogger.log({
      jobId: job.jobId,
      workerId: this.options.workerId,
      type: job.type,
      state,
      message,
      createdAt: new Date()
    });
  }
}
