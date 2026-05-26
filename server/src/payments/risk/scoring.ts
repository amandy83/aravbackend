import type {
  DuplicatePayoutDetector,
  DuplicatePayoutLookup,
  ManualReviewEscalationContract,
  ManualReviewFlag,
  ReconciliationRiskMapper,
  RiskEvaluationInput,
  RiskEvaluationResult,
  RiskSeverity,
  RiskSignal,
  VelocityLimitFramework,
  VelocityLimitRule,
  VelocityWindowReader
} from "./types";

export class ThresholdManualReviewEscalation implements ManualReviewEscalationContract {
  createFlags(result: Omit<RiskEvaluationResult, "manualReviewFlags">): ManualReviewFlag[] {
    if (result.severity === "LOW") {
      return [];
    }

    return [
      {
        severity: result.severity,
        reason: `Risk score ${result.score} requires manual review`,
        signalTypes: result.signals.map((signal) => signal.type),
        context: {
          riskId: result.riskId,
          score: result.score
        }
      }
    ];
  }
}

export class RuleBasedVelocityLimitFramework implements VelocityLimitFramework {
  constructor(
    private readonly rules: VelocityLimitRule[],
    private readonly reader: VelocityWindowReader
  ) {}

  async evaluate(input: RiskEvaluationInput): Promise<RiskSignal[]> {
    const signals: RiskSignal[] = [];

    for (const rule of this.rules) {
      const window = await this.reader.read(input, rule);

      if (!window) {
        continue;
      }

      if ((rule.maxCount !== undefined && window.count > rule.maxCount) || (rule.maxAmount !== undefined && window.amountTotal > rule.maxAmount)) {
        signals.push({
          type: "VELOCITY_LIMIT",
          severity: rule.severity,
          score: severityScore(rule.severity),
          reason: `Velocity rule exceeded: ${rule.key}`,
          evidence: { rule, window }
        });
      }
    }

    return signals;
  }
}

export class LookupDuplicatePayoutDetector implements DuplicatePayoutDetector {
  constructor(private readonly lookup: DuplicatePayoutLookup) {}

  async detect(input: RiskEvaluationInput): Promise<RiskSignal[]> {
    const duplicates = await this.lookup.findPotentialDuplicates(input);

    if (duplicates.length === 0) {
      return [];
    }

    return [
      {
        type: "DUPLICATE_PAYOUT",
        severity: "HIGH",
        score: severityScore("HIGH"),
        reason: "Potential duplicate payout detected",
        evidence: { duplicates }
      }
    ];
  }
}

export class DefaultReconciliationRiskMapper implements ReconciliationRiskMapper {
  map(anomaly: Parameters<ReconciliationRiskMapper["map"]>[0]): RiskSignal {
    const severity = anomaly.severity === "critical" ? "CRITICAL" : anomaly.severity === "warning" ? "HIGH" : "MEDIUM";

    return {
      type: "RECONCILIATION_ANOMALY",
      severity,
      score: severityScore(severity),
      reason: anomaly.message,
      evidence: {
        anomalyType: anomaly.type,
        evidence: anomaly.evidence
      }
    };
  }
}

export function aggregateRiskScore(signals: RiskSignal[]): number {
  return Math.min(
    100,
    signals.reduce((total, signal) => total + signal.score, 0)
  );
}

export function severityFromScore(score: number): RiskSeverity {
  if (score >= 90) {
    return "CRITICAL";
  }

  if (score >= 65) {
    return "HIGH";
  }

  if (score >= 35) {
    return "MEDIUM";
  }

  return "LOW";
}

export function severityScore(severity: RiskSeverity): number {
  switch (severity) {
    case "LOW":
      return 10;
    case "MEDIUM":
      return 35;
    case "HIGH":
      return 65;
    case "CRITICAL":
      return 90;
    default:
      return assertNever(severity);
  }
}

function assertNever(value: never): never {
  throw new Error(`Unhandled risk severity: ${value}`);
}
