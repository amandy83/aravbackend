import type {
  AnomalyRiskClassifier,
  PayoutBehavioralAnalysisContract,
  PayoutTrustScore,
  PayoutTrustScoringFoundation,
  ProviderRiskSignalNormalizer,
  RiskEvaluationInput,
  RiskSignal,
  SuspiciousWebhookDetector,
  WorkerAbuseDetectionHook
} from "./types";
import { severityScore } from "./scoring";

export class ReconciliationAnomalyRiskClassifier implements AnomalyRiskClassifier {
  async classify(input: RiskEvaluationInput): Promise<RiskSignal[]> {
    return (input.reconciliationResult?.anomalies ?? []).map((anomaly) => {
      const severity = anomaly.severity === "critical" ? "CRITICAL" : anomaly.severity === "warning" ? "HIGH" : "MEDIUM";

      return {
        type: "RECONCILIATION_ANOMALY",
        severity,
        score: severityScore(severity),
        reason: anomaly.message,
        evidence: anomaly.evidence
      };
    });
  }
}

export class BasicSuspiciousWebhookDetector implements SuspiciousWebhookDetector {
  async detect(input: RiskEvaluationInput): Promise<RiskSignal[]> {
    const event = input.webhookEvent;

    if (!event) {
      return [];
    }

    if (!event.providerTransactionId || event.status === "unknown") {
      return [
        {
          type: "SUSPICIOUS_WEBHOOK",
          severity: "MEDIUM",
          score: severityScore("MEDIUM"),
          reason: "Webhook lacks transaction linkage or normalized status",
          evidence: {
            eventId: event.eventId,
            eventType: event.eventType,
            status: event.status
          }
        }
      ];
    }

    return [];
  }
}

export class BasicWorkerAbuseDetector implements WorkerAbuseDetectionHook {
  async detect(input: RiskEvaluationInput): Promise<RiskSignal[]> {
    const job = input.workerJob;

    if (!job || job.attempts <= job.maxAttempts) {
      return [];
    }

    return [
      {
        type: "WORKER_ABUSE",
        severity: "HIGH",
        score: severityScore("HIGH"),
        reason: "Worker job attempts exceeded configured max attempts",
        evidence: {
          jobId: job.jobId,
          attempts: job.attempts,
          maxAttempts: job.maxAttempts
        }
      }
    ];
  }
}

export class PassthroughProviderRiskSignalNormalizer implements ProviderRiskSignalNormalizer {
  normalize(_provider: NonNullable<RiskEvaluationInput["provider"]>, rawSignal: unknown): RiskSignal[] {
    if (!rawSignal || typeof rawSignal !== "object") {
      return [];
    }

    const signal = rawSignal as Partial<RiskSignal>;

    if (!signal.type || !signal.severity || !signal.reason) {
      return [];
    }

    return [
      {
        type: "PROVIDER_RISK_SIGNAL",
        severity: signal.severity,
        score: signal.score ?? severityScore(signal.severity),
        reason: signal.reason,
        evidence: signal.evidence ?? {}
      }
    ];
  }
}

export class NoopBehavioralAnalysis implements PayoutBehavioralAnalysisContract {
  async analyze(_input: RiskEvaluationInput): Promise<RiskSignal[]> {
    return [];
  }
}

export class BaselinePayoutTrustScoring implements PayoutTrustScoringFoundation {
  async score(_input: RiskEvaluationInput): Promise<PayoutTrustScore> {
    return {
      score: 50,
      severity: "LOW",
      reasons: ["Baseline trust score; no enforcement action is taken"]
    };
  }
}
