import { randomUUID } from "crypto";
import { aggregateRiskScore, severityFromScore } from "./scoring";
import type { RiskEngineDependencies, RiskEvaluationInput, RiskEvaluationResult, RiskSignal } from "./types";

export class RiskEngine {
  constructor(private readonly dependencies: RiskEngineDependencies) {}

  async evaluate(input: RiskEvaluationInput): Promise<RiskEvaluationResult> {
    const signals = await this.collectSignals(input);
    const score = aggregateRiskScore(signals);
    const severity = severityFromScore(score);
    const partial = {
      riskId: randomUUID(),
      environment: input.environment,
      provider: input.provider,
      decision: severity === "LOW" ? "ALLOW_OBSERVE" as const : "MANUAL_REVIEW" as const,
      severity,
      score,
      signals,
      evaluatedAt: this.dependencies.now?.() ?? new Date()
    };
    const result: RiskEvaluationResult = {
      ...partial,
      manualReviewFlags: this.dependencies.manualReviewEscalation.createFlags(partial)
    };

    await this.dependencies.auditLogger.log({
      riskId: result.riskId,
      provider: result.provider,
      environment: result.environment,
      decision: result.decision,
      severity: result.severity,
      score: result.score,
      signals: result.signals,
      manualReviewFlags: result.manualReviewFlags,
      createdAt: result.evaluatedAt
    });

    return result;
  }

  private async collectSignals(input: RiskEvaluationInput): Promise<RiskSignal[]> {
    const signalGroups = await Promise.all([
      ...((this.dependencies.scorers ?? []).map((scorer) => scorer.score(input))),
      this.dependencies.velocityFramework?.evaluate(input) ?? Promise.resolve([]),
      this.dependencies.duplicateDetector?.detect(input) ?? Promise.resolve([]),
      ...((this.dependencies.anomalyClassifiers ?? []).map((classifier) => classifier.classify(input))),
      ...((this.dependencies.sanctionsHooks ?? []).map((hook) => hook.screen(input))),
      ...((this.dependencies.behavioralAnalyzers ?? []).map((analyzer) => analyzer.analyze(input))),
      this.dependencies.suspiciousWebhookDetector?.detect(input) ?? Promise.resolve([]),
      this.dependencies.workerAbuseDetector?.detect(input) ?? Promise.resolve([]),
      this.trustScoreSignal(input)
    ]);

    return signalGroups.flat();
  }

  private async trustScoreSignal(input: RiskEvaluationInput): Promise<RiskSignal[]> {
    if (!this.dependencies.trustScoring) {
      return [];
    }

    const trust = await this.dependencies.trustScoring.score(input);

    return [
      {
        type: "TRUST_SCORE",
        severity: trust.severity,
        score: Math.max(0, 100 - trust.score),
        reason: trust.reasons.join("; "),
        evidence: {
          trustScore: trust.score,
          reasons: trust.reasons
        }
      }
    ];
  }
}
