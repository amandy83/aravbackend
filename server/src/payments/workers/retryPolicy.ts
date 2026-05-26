import type { ClassifiedWorkerError, JobRetryPolicy, PaymentJob } from "./types";

export class NoAutomaticRetryPolicy implements JobRetryPolicy {
  shouldRetry(_job: PaymentJob, _error: ClassifiedWorkerError): boolean {
    return false;
  }

  maxAttempts(job: PaymentJob): number {
    return job.maxAttempts;
  }
}
