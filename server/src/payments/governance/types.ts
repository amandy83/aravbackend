import type { PaymentEnvironment, PaymentProviderName, PayoutRequest } from "../providers";
import type { PayoutOrchestrationRecord } from "../orchestration";
import type { PaymentJob } from "../workers";
import type { ReconciliationResult } from "../reconciliation";
import type { RiskEvaluationResult, RiskSeverity } from "../risk";
import type { PaymentObservabilityContext } from "../observability";

export type GovernanceOutcome = "ALLOWED" | "MANUAL_REVIEW" | "REJECTED" | "ESCALATED";

export type GovernancePolicyType =
  | "PAYOUT_POLICY"
  | "PROVIDER_ELIGIBILITY"
  | "ENVIRONMENT_EXECUTION"
  | "MANUAL_APPROVAL"
  | "PAYOUT_THRESHOLD"
  | "JURISDICTION_RESTRICTION"
  | "COMPLIANCE_RULE"
  | "PROVIDER_CAPABILITY"
  | "RISK_ESCALATION"
  | "ORCHESTRATION_AUTHORIZATION"
  | "WORKER_EXECUTION_AUTHORIZATION";

export interface GovernanceEvaluationInput {
  provider?: PaymentProviderName;
  environment: PaymentEnvironment;
  payoutRequest?: PayoutRequest;
  orchestration?: PayoutOrchestrationRecord;
  workerJob?: PaymentJob;
  reconciliationResult?: ReconciliationResult;
  riskResult?: RiskEvaluationResult;
  observabilityContext?: PaymentObservabilityContext;
  jurisdiction?: string;
}

export interface GovernancePolicyDecision {
  policyType: GovernancePolicyType;
  policyId: string;
  outcome: GovernanceOutcome;
  reason: string;
  evidence: Record<string, unknown>;
}

export interface GovernanceDecision {
  decisionId: string;
  outcome: GovernanceOutcome;
  decisions: GovernancePolicyDecision[];
  trace: GovernanceDecisionTrace;
  evaluatedAt: Date;
}

export interface GovernanceDecisionTrace {
  traceId: string;
  evaluatedPolicyIds: string[];
  outcomePrecedence: GovernanceOutcome[];
  context: Record<string, unknown>;
}

export interface GovernancePolicy {
  readonly policyId: string;
  readonly policyType: GovernancePolicyType;
  evaluate(input: GovernanceEvaluationInput): Promise<GovernancePolicyDecision>;
}

export interface PayoutPolicyEvaluator extends GovernancePolicy {}
export interface ProviderEligibilityPolicy extends GovernancePolicy {}
export interface EnvironmentExecutionPolicy extends GovernancePolicy {}
export interface ManualApprovalPolicy extends GovernancePolicy {}
export interface PayoutThresholdControl extends GovernancePolicy {}
export interface JurisdictionRestrictionContract extends GovernancePolicy {}
export interface ComplianceRule extends GovernancePolicy {}
export interface ProviderCapabilityGovernance extends GovernancePolicy {}
export interface RiskEscalationPolicyHook extends GovernancePolicy {}
export interface OrchestrationAuthorizationPolicy extends GovernancePolicy {}
export interface WorkerExecutionAuthorization extends GovernancePolicy {}

export interface GovernanceAuditRecord {
  decisionId: string;
  outcome: GovernanceOutcome;
  inputSummary: Record<string, unknown>;
  decisions: GovernancePolicyDecision[];
  trace: GovernanceDecisionTrace;
  createdAt: Date;
}

export interface GovernanceAuditLogger {
  log(record: GovernanceAuditRecord): Promise<void> | void;
}

export interface GovernanceEngineDependencies {
  policies: GovernancePolicy[];
  auditLogger: GovernanceAuditLogger;
  now?: () => Date;
}

export interface PayoutThreshold {
  currency: string;
  amount: number;
  outcome: GovernanceOutcome;
}

export interface ProviderEligibilityRule {
  provider: PaymentProviderName;
  enabled: boolean;
  environments?: PaymentEnvironment[];
  reason?: string;
}

export interface JurisdictionRestriction {
  jurisdiction: string;
  outcome: GovernanceOutcome;
  reason: string;
}

export interface RiskEscalationRule {
  minimumSeverity: RiskSeverity;
  outcome: GovernanceOutcome;
}
