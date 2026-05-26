import { randomUUID } from "crypto";
import { DefaultPayoutConsistencyValidator } from "./consistencyValidator";
import { DefaultProviderStateSyncEngine } from "./stateSyncEngine";
import type {
  ReconciliationDecision,
  ReconciliationEngineDependencies,
  ReconciliationPolicy,
  ReconciliationResult,
  ReconciliationRunInput
} from "./types";

const defaultPolicy: ReconciliationPolicy = {
  stuckPayoutAfterMs: 30 * 60 * 1000,
  requireWebhookForTerminalProviderState: true,
  requireSettlementVerificationForSuccess: true
};

export class ReconciliationEngine {
  private readonly validator;
  private readonly stateSyncEngine;

  constructor(private readonly dependencies: ReconciliationEngineDependencies) {
    this.validator = dependencies.validator ?? new DefaultPayoutConsistencyValidator();
    this.stateSyncEngine =
      dependencies.stateSyncEngine ??
      new DefaultProviderStateSyncEngine(
        dependencies.datastore,
        dependencies.providerAdapters,
        dependencies.now
      );
  }

  async reconcile(input: ReconciliationRunInput): Promise<ReconciliationResult> {
    const policy = { ...defaultPolicy, ...input.policy };
    const snapshot = await this.stateSyncEngine.buildSnapshot(input.subject);
    const duplicateExecutions = await this.dependencies.datastore.findDuplicateProviderExecutions(snapshot.subject);
    const anomalies = [
      ...this.validator.validate(snapshot, policy),
      ...duplicateExecutions.map((duplicate) => ({
        type: "DUPLICATE_PROVIDER_EXECUTION" as const,
        severity: "critical" as const,
        message: "Multiple provider transactions share reconciliation identity",
        manualReviewRequired: true,
        evidence: {
          providerTransactionId: duplicate.providerTransactionId,
          idempotencyKey: duplicate.idempotencyKey
        }
      }))
    ];
    const result: ReconciliationResult = {
      reconciliationId: randomUUID(),
      subject: snapshot.subject,
      decision: decisionForAnomalies(anomalies),
      anomalies,
      observedAt: snapshot.observedAt
    };

    await this.dependencies.resultStore.save({ result, snapshot });
    await this.dependencies.auditLogger.log({
      reconciliationId: result.reconciliationId,
      subject: result.subject,
      decision: result.decision,
      anomalyCount: anomalies.length,
      manualReviewRequired: anomalies.some((anomaly) => anomaly.manualReviewRequired),
      snapshot,
      createdAt: this.dependencies.now?.() ?? new Date()
    });

    return result;
  }
}

function decisionForAnomalies(anomalies: ReconciliationResult["anomalies"]): ReconciliationDecision {
  if (anomalies.length === 0) {
    return "consistent";
  }

  if (anomalies.some((anomaly) => anomaly.manualReviewRequired)) {
    return "manual_review_required";
  }

  return "anomaly_detected";
}
