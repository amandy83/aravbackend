import type {
  EnvironmentExecutionPolicy,
  GovernanceEvaluationInput,
  GovernanceOutcome,
  GovernancePolicyDecision,
  JurisdictionRestriction,
  JurisdictionRestrictionContract,
  PayoutThreshold,
  PayoutThresholdControl,
  ProviderEligibilityPolicy,
  ProviderEligibilityRule,
  RiskEscalationPolicyHook,
  RiskEscalationRule,
  WorkerExecutionAuthorization
} from "./types";

export class StaticProviderEligibilityPolicy implements ProviderEligibilityPolicy {
  readonly policyId = "provider-eligibility";
  readonly policyType = "PROVIDER_ELIGIBILITY" as const;

  constructor(private readonly rules: ProviderEligibilityRule[]) {}

  async evaluate(input: GovernanceEvaluationInput): Promise<GovernancePolicyDecision> {
    const provider = input.provider ?? input.orchestration?.provider;
    const rule = this.rules.find((candidate) => candidate.provider === provider);

    if (!provider || !rule) {
      return allow(this.policyType, this.policyId, "No provider eligibility restriction matched");
    }

    if (!rule.enabled || (rule.environments && !rule.environments.includes(input.environment))) {
      return decision(this.policyType, this.policyId, "REJECTED", rule.reason ?? "Provider is not eligible", { provider });
    }

    return allow(this.policyType, this.policyId, "Provider is eligible", { provider });
  }
}

export class StrictEnvironmentExecutionPolicy implements EnvironmentExecutionPolicy {
  readonly policyId = "environment-execution";
  readonly policyType = "ENVIRONMENT_EXECUTION" as const;

  async evaluate(input: GovernanceEvaluationInput): Promise<GovernancePolicyDecision> {
    if (input.environment !== "sandbox" && input.environment !== "live") {
      return decision(this.policyType, this.policyId, "REJECTED", "Unknown payment execution environment", {
        environment: input.environment
      });
    }

    return allow(this.policyType, this.policyId, "Execution environment is valid", { environment: input.environment });
  }
}

export class ConfiguredPayoutThresholdControl implements PayoutThresholdControl {
  readonly policyId = "payout-threshold";
  readonly policyType = "PAYOUT_THRESHOLD" as const;

  constructor(private readonly thresholds: PayoutThreshold[]) {}

  async evaluate(input: GovernanceEvaluationInput): Promise<GovernancePolicyDecision> {
    const amount = Number(input.payoutRequest?.amount.value);
    const currency = input.payoutRequest?.amount.currency.toUpperCase();

    if (!currency || !Number.isFinite(amount)) {
      return allow(this.policyType, this.policyId, "No payout amount available for threshold evaluation");
    }

    const threshold = this.thresholds.find((candidate) => candidate.currency.toUpperCase() === currency && amount >= candidate.amount);

    if (!threshold) {
      return allow(this.policyType, this.policyId, "Payout is below configured thresholds", { amount, currency });
    }

    return decision(this.policyType, this.policyId, threshold.outcome, "Payout threshold matched", {
      amount,
      currency,
      threshold
    });
  }
}

export class StaticJurisdictionRestrictionPolicy implements JurisdictionRestrictionContract {
  readonly policyId = "jurisdiction-restriction";
  readonly policyType = "JURISDICTION_RESTRICTION" as const;

  constructor(private readonly restrictions: JurisdictionRestriction[]) {}

  async evaluate(input: GovernanceEvaluationInput): Promise<GovernancePolicyDecision> {
    if (!input.jurisdiction) {
      return allow(this.policyType, this.policyId, "No jurisdiction supplied");
    }

    const restriction = this.restrictions.find((candidate) => candidate.jurisdiction === input.jurisdiction);

    if (!restriction) {
      return allow(this.policyType, this.policyId, "Jurisdiction is unrestricted", { jurisdiction: input.jurisdiction });
    }

    return decision(this.policyType, this.policyId, restriction.outcome, restriction.reason, {
      jurisdiction: input.jurisdiction
    });
  }
}

export class RiskSeverityEscalationPolicy implements RiskEscalationPolicyHook {
  readonly policyId = "risk-escalation";
  readonly policyType = "RISK_ESCALATION" as const;

  constructor(private readonly rules: RiskEscalationRule[]) {}

  async evaluate(input: GovernanceEvaluationInput): Promise<GovernancePolicyDecision> {
    const risk = input.riskResult;

    if (!risk) {
      return allow(this.policyType, this.policyId, "No risk result supplied");
    }

    const rule = this.rules.find((candidate) => severityRank(risk.severity) >= severityRank(candidate.minimumSeverity));

    if (!rule) {
      return allow(this.policyType, this.policyId, "Risk severity does not trigger governance escalation", {
        riskSeverity: risk.severity
      });
    }

    return decision(this.policyType, this.policyId, rule.outcome, "Risk severity triggered governance policy", {
      riskSeverity: risk.severity,
      riskScore: risk.score
    });
  }
}

export class WorkerStateAuthorizationPolicy implements WorkerExecutionAuthorization {
  readonly policyId = "worker-execution-authorization";
  readonly policyType = "WORKER_EXECUTION_AUTHORIZATION" as const;

  async evaluate(input: GovernanceEvaluationInput): Promise<GovernancePolicyDecision> {
    if (!input.workerJob) {
      return allow(this.policyType, this.policyId, "No worker job supplied");
    }

    if (input.workerJob.state === "DEAD_LETTER" || input.workerJob.state === "COMPLETED") {
      return decision(this.policyType, this.policyId, "REJECTED", "Terminal worker job cannot be executed", {
        jobId: input.workerJob.jobId,
        state: input.workerJob.state
      });
    }

    return allow(this.policyType, this.policyId, "Worker job is executable", {
      jobId: input.workerJob.jobId,
      state: input.workerJob.state
    });
  }
}

function allow(
  policyType: GovernancePolicyDecision["policyType"],
  policyId: string,
  reason: string,
  evidence: Record<string, unknown> = {}
): GovernancePolicyDecision {
  return decision(policyType, policyId, "ALLOWED", reason, evidence);
}

function decision(
  policyType: GovernancePolicyDecision["policyType"],
  policyId: string,
  outcome: GovernanceOutcome,
  reason: string,
  evidence: Record<string, unknown>
): GovernancePolicyDecision {
  return {
    policyType,
    policyId,
    outcome,
    reason,
    evidence
  };
}

function severityRank(severity: NonNullable<GovernanceEvaluationInput["riskResult"]>["severity"]): number {
  switch (severity) {
    case "LOW":
      return 1;
    case "MEDIUM":
      return 2;
    case "HIGH":
      return 3;
    case "CRITICAL":
      return 4;
    default:
      return assertNever(severity);
  }
}

function assertNever(value: never): never {
  throw new Error(`Unhandled risk severity: ${value}`);
}
