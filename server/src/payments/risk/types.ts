import type { PaymentEnvironment, PaymentProviderName, PaymentWebhookEvent, PayoutRequest } from "../providers";
import type { PayoutOrchestrationRecord } from "../orchestration";
import type { ReconciliationAnomaly, ReconciliationResult } from "../reconciliation";
import type { PaymentObservabilityContext } from "../observability";
import type { PaymentJob } from "../workers";

export type RiskSeverity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type RiskDecision = "ALLOW_OBSERVE" | "MANUAL_REVIEW";

export type RiskSignalType =
  | "VELOCITY_LIMIT"
  | "DUPLICATE_PAYOUT"
  | "PAYOUT_ANOMALY"
  | "PROVIDER_RISK_SIGNAL"
  | "SANCTIONS_COMPLIANCE"
  | "SUSPICIOUS_WEBHOOK"
  | "WORKER_ABUSE"
  | "RECONCILIATION_ANOMALY"
  | "TRUST_SCORE";

export interface RiskSignal {
  type: RiskSignalType;
  severity: RiskSeverity;
  score: number;
  reason: string;
  evidence: Record<string, unknown>;
}

export interface RiskEvaluationInput {
  provider?: PaymentProviderName;
  environment: PaymentEnvironment;
  payoutRequest?: PayoutRequest;
  orchestration?: PayoutOrchestrationRecord;
  webhookEvent?: PaymentWebhookEvent;
  reconciliationResult?: ReconciliationResult;
  workerJob?: PaymentJob;
  observabilityContext?: PaymentObservabilityContext;
}

export interface RiskEvaluationResult {
  riskId: string;
  environment: PaymentEnvironment;
  provider?: PaymentProviderName;
  decision: RiskDecision;
  severity: RiskSeverity;
  score: number;
  signals: RiskSignal[];
  manualReviewFlags: ManualReviewFlag[];
  evaluatedAt: Date;
}

export interface ManualReviewFlag {
  severity: RiskSeverity;
  reason: string;
  signalTypes: RiskSignalType[];
  context: Record<string, unknown>;
}

export interface PayoutRiskScoringContract {
  score(input: RiskEvaluationInput): Promise<RiskSignal[]>;
}

export interface VelocityLimitFramework {
  evaluate(input: RiskEvaluationInput): Promise<RiskSignal[]>;
}

export interface DuplicatePayoutDetector {
  detect(input: RiskEvaluationInput): Promise<RiskSignal[]>;
}

export interface AnomalyRiskClassifier {
  classify(input: RiskEvaluationInput): Promise<RiskSignal[]>;
}

export interface ProviderRiskSignalNormalizer {
  normalize(provider: PaymentProviderName, rawSignal: unknown): RiskSignal[];
}

export interface SanctionsComplianceHook {
  screen(input: RiskEvaluationInput): Promise<RiskSignal[]>;
}

export interface ManualReviewEscalationContract {
  createFlags(result: Omit<RiskEvaluationResult, "manualReviewFlags">): ManualReviewFlag[];
}

export interface PayoutBehavioralAnalysisContract {
  analyze(input: RiskEvaluationInput): Promise<RiskSignal[]>;
}

export interface SuspiciousWebhookDetector {
  detect(input: RiskEvaluationInput): Promise<RiskSignal[]>;
}

export interface WorkerAbuseDetectionHook {
  detect(input: RiskEvaluationInput): Promise<RiskSignal[]>;
}

export interface RiskAuditLogger {
  log(record: RiskAuditRecord): Promise<void> | void;
}

export interface RiskAuditRecord {
  riskId: string;
  provider?: PaymentProviderName;
  environment: PaymentEnvironment;
  decision: RiskDecision;
  severity: RiskSeverity;
  score: number;
  signals: RiskSignal[];
  manualReviewFlags: ManualReviewFlag[];
  createdAt: Date;
}

export interface PayoutTrustScore {
  score: number;
  severity: RiskSeverity;
  reasons: string[];
}

export interface PayoutTrustScoringFoundation {
  score(input: RiskEvaluationInput): Promise<PayoutTrustScore>;
}

export interface RiskEngineDependencies {
  scorers?: PayoutRiskScoringContract[];
  velocityFramework?: VelocityLimitFramework;
  duplicateDetector?: DuplicatePayoutDetector;
  anomalyClassifiers?: AnomalyRiskClassifier[];
  sanctionsHooks?: SanctionsComplianceHook[];
  behavioralAnalyzers?: PayoutBehavioralAnalysisContract[];
  suspiciousWebhookDetector?: SuspiciousWebhookDetector;
  workerAbuseDetector?: WorkerAbuseDetectionHook;
  trustScoring?: PayoutTrustScoringFoundation;
  manualReviewEscalation: ManualReviewEscalationContract;
  auditLogger: RiskAuditLogger;
  now?: () => Date;
}

export interface VelocityWindow {
  key: string;
  count: number;
  amountTotal: number;
  windowMs: number;
}

export interface VelocityLimitRule {
  key: string;
  maxCount?: number;
  maxAmount?: number;
  windowMs: number;
  severity: RiskSeverity;
}

export interface VelocityWindowReader {
  read(input: RiskEvaluationInput, rule: VelocityLimitRule): Promise<VelocityWindow | undefined>;
}

export interface DuplicatePayoutLookup {
  findPotentialDuplicates(input: RiskEvaluationInput): Promise<Array<{ idempotencyKey?: string; providerTransactionId?: string; amountValue?: string }>>;
}

export interface ReconciliationRiskMapper {
  map(anomaly: ReconciliationAnomaly): RiskSignal;
}
