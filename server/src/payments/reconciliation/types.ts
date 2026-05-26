import type {
  ProviderTransactionRecord,
  WebhookEventRecord
} from "../datastore";
import type {
  PaymentEnvironment,
  PaymentProviderName,
  ProviderPayoutResponse,
  ProviderPayoutStatus
} from "../providers";
import type { PayoutLifecycleState, PayoutOrchestrationRecord } from "../orchestration";

export type ReconciliationAnomalyType =
  | "MISSING_WEBHOOK"
  | "DUPLICATE_PROVIDER_EXECUTION"
  | "INCONSISTENT_PROVIDER_STATUS"
  | "STUCK_PAYOUT"
  | "ORPHANED_TRANSACTION"
  | "INVALID_LIFECYCLE_TRANSITION"
  | "PROVIDER_MISMATCH_STATE"
  | "MISSING_PROVIDER_TRANSACTION"
  | "MISSING_PROVIDER_RUNTIME_STATE"
  | "SETTLEMENT_UNVERIFIED";

export type ReconciliationSeverity = "info" | "warning" | "critical";

export type ReconciliationDecision = "consistent" | "anomaly_detected" | "manual_review_required";

export interface ReconciliationSubject {
  provider: PaymentProviderName;
  environment: PaymentEnvironment;
  idempotencyKey?: string;
  providerTransactionId?: string;
  orchestrationId?: string;
}

export interface ProviderRuntimeState {
  provider: PaymentProviderName;
  environment: PaymentEnvironment;
  providerTransactionId: string;
  status: ProviderPayoutStatus;
  rawResponse: unknown;
  observedAt: Date;
}

export interface SettlementVerificationSnapshot {
  provider: PaymentProviderName;
  environment: PaymentEnvironment;
  providerTransactionId: string;
  verified: boolean;
  rawEvidence?: unknown;
  observedAt: Date;
}

export interface ReconciliationSnapshot {
  subject: ReconciliationSubject;
  orchestration?: PayoutOrchestrationRecord;
  providerTransaction?: ProviderTransactionRecord;
  providerRuntime?: ProviderRuntimeState;
  webhooks: WebhookEventRecord[];
  settlement?: SettlementVerificationSnapshot;
  observedAt: Date;
}

export interface ReconciliationAnomaly {
  type: ReconciliationAnomalyType;
  severity: ReconciliationSeverity;
  message: string;
  manualReviewRequired: boolean;
  evidence: Record<string, unknown>;
}

export interface ReconciliationResult {
  reconciliationId: string;
  subject: ReconciliationSubject;
  decision: ReconciliationDecision;
  anomalies: ReconciliationAnomaly[];
  observedAt: Date;
}

export interface ReconciliationAuditRecord {
  reconciliationId: string;
  subject: ReconciliationSubject;
  decision: ReconciliationDecision;
  anomalyCount: number;
  manualReviewRequired: boolean;
  snapshot: ReconciliationSnapshot;
  createdAt: Date;
}

export interface PersistReconciliationResultInput {
  result: ReconciliationResult;
  snapshot: ReconciliationSnapshot;
}

export interface ReconciliationResultStore {
  save(input: PersistReconciliationResultInput): Promise<void>;
}

export interface ReconciliationAuditLogger {
  log(record: ReconciliationAuditRecord): Promise<void>;
}

export interface ReconciliationDatastore {
  findOrchestration(subject: ReconciliationSubject): Promise<PayoutOrchestrationRecord | undefined>;
  findProviderTransaction(subject: ReconciliationSubject): Promise<ProviderTransactionRecord | undefined>;
  findWebhooks(subject: ReconciliationSubject): Promise<WebhookEventRecord[]>;
  findDuplicateProviderExecutions(subject: ReconciliationSubject): Promise<ProviderTransactionRecord[]>;
}

export interface ProviderReconciliationAdapter {
  readonly provider: PaymentProviderName;
  fetchRuntimeState(subject: ReconciliationSubject): Promise<ProviderRuntimeState | undefined>;
  verifySettlement(subject: ReconciliationSubject): Promise<SettlementVerificationSnapshot | undefined>;
}

export interface ProviderReconciliationAdapterRegistry {
  get(provider: PaymentProviderName): ProviderReconciliationAdapter;
}

export interface ProviderRuntimeReader {
  retrieve(providerTransactionId: string): Promise<ProviderPayoutResponse>;
}

export interface SettlementVerificationContract {
  verify(subject: ReconciliationSubject): Promise<SettlementVerificationSnapshot | undefined>;
}

export interface ReconciliationEngineDependencies {
  datastore: ReconciliationDatastore;
  providerAdapters: ProviderReconciliationAdapterRegistry;
  resultStore: ReconciliationResultStore;
  auditLogger: ReconciliationAuditLogger;
  validator?: PayoutConsistencyValidator;
  stateSyncEngine?: ProviderStateSyncEngine;
  now?: () => Date;
}

export interface ReconciliationPolicy {
  stuckPayoutAfterMs: number;
  requireWebhookForTerminalProviderState: boolean;
  requireSettlementVerificationForSuccess: boolean;
}

export interface PayoutConsistencyValidator {
  validate(snapshot: ReconciliationSnapshot, policy: ReconciliationPolicy): ReconciliationAnomaly[];
}

export interface ProviderStateSyncEngine {
  buildSnapshot(subject: ReconciliationSubject): Promise<ReconciliationSnapshot>;
}

export interface ReconciliationRunInput {
  subject: ReconciliationSubject;
  policy?: Partial<ReconciliationPolicy>;
}

export type ProviderPollingReconciliationHook = (
  subject: ReconciliationSubject
) => Promise<ProviderRuntimeState | undefined>;

export function lifecycleStateToProviderStatus(state: PayoutLifecycleState): ProviderPayoutStatus | undefined {
  switch (state) {
    case "CREATED":
    case "VALIDATED":
    case "QUEUED":
    case "EXECUTING":
      return undefined;
    case "PROVIDER_PENDING":
      return "pending";
    case "PROVIDER_PROCESSING":
      return "processing";
    case "SUCCESS":
      return "succeeded";
    case "FAILED":
      return "failed";
    default:
      return assertNever(state);
  }
}

function assertNever(value: never): never {
  throw new Error(`Unhandled lifecycle state: ${value}`);
}
