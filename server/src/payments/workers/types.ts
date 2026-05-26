import type { PaymentEnvironment, PaymentProviderName, PaymentWebhookEvent } from "../providers";
import type { StartPayoutInput } from "../orchestration";
import type { ReconciliationRunInput, ReconciliationSubject } from "../reconciliation";

export type PaymentJobState = "PENDING" | "RESERVED" | "RUNNING" | "COMPLETED" | "FAILED" | "DEAD_LETTER";

export type PaymentJobType =
  | "PAYOUT_EXECUTION"
  | "WEBHOOK_PROCESSING"
  | "RECONCILIATION"
  | "PROVIDER_POLLING";

export type WorkerErrorCategory =
  | "timeout"
  | "cancelled"
  | "validation"
  | "provider"
  | "datastore"
  | "concurrency"
  | "unknown";

export interface PaymentJob<TPayload extends PaymentJobPayload = PaymentJobPayload> {
  jobId: string;
  type: PaymentJobType;
  state: PaymentJobState;
  idempotencyKey: string;
  payload: TPayload;
  attempts: number;
  maxAttempts: number;
  reservedBy?: string;
  reservedUntil?: Date;
  lastErrorCode?: string;
  lastErrorMessage?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type PaymentJobPayload =
  | PayoutExecutionJobPayload
  | WebhookProcessingJobPayload
  | ReconciliationJobPayload
  | ProviderPollingJobPayload;

export interface PayoutExecutionJobPayload {
  kind: "PAYOUT_EXECUTION";
  input: StartPayoutInput;
}

export interface WebhookProcessingJobPayload {
  kind: "WEBHOOK_PROCESSING";
  event: PaymentWebhookEvent;
  environment: PaymentEnvironment;
}

export interface ReconciliationJobPayload {
  kind: "RECONCILIATION";
  input: ReconciliationRunInput;
}

export interface ProviderPollingJobPayload {
  kind: "PROVIDER_POLLING";
  subject: ReconciliationSubject;
}

export interface EnqueuePaymentJobInput<TPayload extends PaymentJobPayload> {
  type: PaymentJobType;
  idempotencyKey: string;
  payload: TPayload;
  maxAttempts: number;
}

export interface ReservePaymentJobInput {
  workerId: string;
  jobTypes: PaymentJobType[];
  leaseMs: number;
}

export interface PaymentJobQueue {
  enqueue<TPayload extends PaymentJobPayload>(input: EnqueuePaymentJobInput<TPayload>): Promise<PaymentJob<TPayload>>;
  reserve(input: ReservePaymentJobInput): Promise<PaymentJob | undefined>;
  markRunning(jobId: string, workerId: string): Promise<void>;
  markCompleted(jobId: string, workerId: string): Promise<void>;
  markFailed(jobId: string, workerId: string, error: ClassifiedWorkerError): Promise<void>;
  moveToDeadLetter(jobId: string, workerId: string, error: ClassifiedWorkerError): Promise<void>;
  heartbeat(jobId: string, workerId: string, leaseMs: number): Promise<void>;
}

export interface DeadLetterQueue {
  publish(job: PaymentJob, error: ClassifiedWorkerError): Promise<void>;
}

export interface WorkerHeartbeatStore {
  beat(workerId: string, jobId: string | undefined, at: Date): Promise<void>;
}

export interface QueueEventAuditLogger {
  log(event: QueueEventAuditRecord): Promise<void>;
}

export interface QueueEventAuditRecord {
  jobId: string;
  workerId?: string;
  type: PaymentJobType;
  state: PaymentJobState;
  message: string;
  createdAt: Date;
}

export interface QueueMetrics {
  increment(metric: QueueMetricName, tags?: Record<string, string>): void;
  observe(metric: QueueMetricName, value: number, tags?: Record<string, string>): void;
}

export type QueueMetricName =
  | "payment_job_reserved"
  | "payment_job_completed"
  | "payment_job_failed"
  | "payment_job_dead_lettered"
  | "payment_job_duration_ms";

export interface PaymentWorkerContext {
  workerId: string;
  signal: AbortSignal;
  startedAt: Date;
  timeoutMs: number;
}

export interface PaymentWorker<TPayload extends PaymentJobPayload = PaymentJobPayload> {
  readonly jobType: PaymentJobType;
  process(job: PaymentJob<TPayload>, context: PaymentWorkerContext): Promise<void>;
}

export interface WorkerLifecycleManagerOptions {
  workerId: string;
  queue: PaymentJobQueue;
  workers: PaymentWorker[];
  heartbeatStore: WorkerHeartbeatStore;
  auditLogger: QueueEventAuditLogger;
  deadLetterQueue: DeadLetterQueue;
  metrics?: QueueMetrics;
  leaseMs: number;
  jobTimeoutMs: number;
}

export interface JobRetryPolicy {
  shouldRetry(job: PaymentJob, error: ClassifiedWorkerError): boolean;
  maxAttempts(job: PaymentJob): number;
}

export interface ClassifiedWorkerError {
  category: WorkerErrorCategory;
  code: string;
  message: string;
  cause?: unknown;
}

export interface WorkerIdFactory {
  create(prefix?: string): string;
}

export interface ProviderPollingHandler {
  poll(subject: ReconciliationSubject): Promise<void>;
}

export interface CancellationToken {
  readonly signal: AbortSignal;
}

export function assertPaymentJobPayload<TPayload extends PaymentJobPayload>(
  job: PaymentJob,
  kind: TPayload["kind"]
): PaymentJob<TPayload> {
  if (job.payload.kind !== kind) {
    throw new Error(`Invalid job payload kind: expected ${kind}, received ${job.payload.kind}`);
  }

  return job as PaymentJob<TPayload>;
}
