import { randomUUID } from "crypto";
import type {
  GovernanceDecision,
  GovernanceEngineDependencies,
  GovernanceEvaluationInput,
  GovernanceOutcome,
  GovernancePolicyDecision
} from "./types";

const outcomePrecedence: GovernanceOutcome[] = ["REJECTED", "ESCALATED", "MANUAL_REVIEW", "ALLOWED"];

export class GovernanceEngine {
  constructor(private readonly dependencies: GovernanceEngineDependencies) {}

  async evaluate(input: GovernanceEvaluationInput): Promise<GovernanceDecision> {
    const decisions = await Promise.all(this.dependencies.policies.map((policy) => policy.evaluate(input)));
    const outcome = resolveOutcome(decisions);
    const decision: GovernanceDecision = {
      decisionId: randomUUID(),
      outcome,
      decisions,
      trace: {
        traceId: input.observabilityContext?.trace?.traceId ?? randomUUID(),
        evaluatedPolicyIds: decisions.map((item) => item.policyId),
        outcomePrecedence,
        context: summarizeInput(input)
      },
      evaluatedAt: this.dependencies.now?.() ?? new Date()
    };

    await this.dependencies.auditLogger.log({
      decisionId: decision.decisionId,
      outcome: decision.outcome,
      inputSummary: decision.trace.context,
      decisions: decision.decisions,
      trace: decision.trace,
      createdAt: decision.evaluatedAt
    });

    return decision;
  }
}

function resolveOutcome(decisions: GovernancePolicyDecision[]): GovernanceOutcome {
  for (const outcome of outcomePrecedence) {
    if (decisions.some((decision) => decision.outcome === outcome)) {
      return outcome;
    }
  }

  return "ALLOWED";
}

function summarizeInput(input: GovernanceEvaluationInput): Record<string, unknown> {
  return {
    provider: input.provider ?? input.orchestration?.provider,
    environment: input.environment,
    idempotencyKey: input.payoutRequest?.idempotencyKey ?? input.orchestration?.idempotencyKey,
    orchestrationId: input.orchestration?.orchestrationId,
    workerJobId: input.workerJob?.jobId,
    riskId: input.riskResult?.riskId,
    reconciliationId: input.reconciliationResult?.reconciliationId,
    jurisdiction: input.jurisdiction
  };
}
