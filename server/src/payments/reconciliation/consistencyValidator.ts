import type { ProviderPayoutStatus } from "../providers";
import { allowedPayoutStateTransitions } from "../orchestration";
import type {
  PayoutConsistencyValidator,
  ReconciliationAnomaly,
  ReconciliationPolicy,
  ReconciliationSnapshot
} from "./types";
import { lifecycleStateToProviderStatus } from "./types";

export class DefaultPayoutConsistencyValidator implements PayoutConsistencyValidator {
  validate(snapshot: ReconciliationSnapshot, policy: ReconciliationPolicy): ReconciliationAnomaly[] {
    return [
      ...missingProviderTransaction(snapshot),
      ...missingRuntimeState(snapshot),
      ...missingWebhook(snapshot, policy),
      ...inconsistentProviderStatuses(snapshot),
      ...stuckPayout(snapshot, policy),
      ...orphanedTransaction(snapshot),
      ...invalidLifecycleTransition(snapshot),
      ...providerMismatch(snapshot),
      ...settlementVerification(snapshot, policy)
    ];
  }
}

function missingProviderTransaction(snapshot: ReconciliationSnapshot): ReconciliationAnomaly[] {
  if (snapshot.orchestration && !snapshot.providerTransaction && snapshot.orchestration.providerTransactionId) {
    return [
      anomaly("MISSING_PROVIDER_TRANSACTION", "critical", "Orchestration references a provider transaction missing from datastore", true, {
        orchestrationId: snapshot.orchestration.orchestrationId,
        providerTransactionId: snapshot.orchestration.providerTransactionId
      })
    ];
  }

  return [];
}

function missingRuntimeState(snapshot: ReconciliationSnapshot): ReconciliationAnomaly[] {
  if (snapshot.providerTransaction?.providerTransactionId && !snapshot.providerRuntime) {
    return [
      anomaly("MISSING_PROVIDER_RUNTIME_STATE", "warning", "Provider runtime state could not be retrieved", true, {
        providerTransactionId: snapshot.providerTransaction.providerTransactionId
      })
    ];
  }

  return [];
}

function missingWebhook(snapshot: ReconciliationSnapshot, policy: ReconciliationPolicy): ReconciliationAnomaly[] {
  if (!policy.requireWebhookForTerminalProviderState || !snapshot.providerRuntime) {
    return [];
  }

  if (isTerminalProviderStatus(snapshot.providerRuntime.status) && snapshot.webhooks.length === 0) {
    return [
      anomaly("MISSING_WEBHOOK", "warning", "Provider is terminal but no webhook has been recorded", true, {
        providerTransactionId: snapshot.providerRuntime.providerTransactionId,
        providerStatus: snapshot.providerRuntime.status
      })
    ];
  }

  return [];
}

function inconsistentProviderStatuses(snapshot: ReconciliationSnapshot): ReconciliationAnomaly[] {
  const statuses = [
    snapshot.providerTransaction?.status,
    snapshot.providerRuntime?.status,
    latestWebhookStatus(snapshot)
  ].filter((status): status is ProviderPayoutStatus => Boolean(status));
  const unique = new Set(statuses);

  if (unique.size <= 1) {
    return [];
  }

  return [
    anomaly("INCONSISTENT_PROVIDER_STATUS", "critical", "Provider statuses disagree across datastore/runtime/webhook sources", true, {
      datastoreStatus: snapshot.providerTransaction?.status,
      runtimeStatus: snapshot.providerRuntime?.status,
      webhookStatus: latestWebhookStatus(snapshot)
    })
  ];
}

function stuckPayout(snapshot: ReconciliationSnapshot, policy: ReconciliationPolicy): ReconciliationAnomaly[] {
  const orchestration = snapshot.orchestration;
  const state = orchestration?.state;

  if (!state || state === "SUCCESS" || state === "FAILED") {
    return [];
  }

  const ageMs = snapshot.observedAt.getTime() - orchestration.updatedAt.getTime();

  if (ageMs <= policy.stuckPayoutAfterMs) {
    return [];
  }

  return [
    anomaly("STUCK_PAYOUT", "warning", "Payout has remained in a non-terminal state beyond policy threshold", true, {
      state,
      ageMs,
      thresholdMs: policy.stuckPayoutAfterMs
    })
  ];
}

function orphanedTransaction(snapshot: ReconciliationSnapshot): ReconciliationAnomaly[] {
  if (snapshot.providerTransaction && !snapshot.orchestration) {
    return [
      anomaly("ORPHANED_TRANSACTION", "critical", "Provider transaction exists without matching orchestration", true, {
        providerTransactionId: snapshot.providerTransaction.providerTransactionId,
        idempotencyKey: snapshot.providerTransaction.idempotencyKey
      })
    ];
  }

  return [];
}

function invalidLifecycleTransition(snapshot: ReconciliationSnapshot): ReconciliationAnomaly[] {
  const history = snapshot.providerTransaction?.statusHistory ?? [];

  if (history.length < 2) {
    return [];
  }

  const invalid = history.find((entry, index) => {
    const previous = history[index - 1];

    if (!previous) {
      return false;
    }

    const previousLifecycle = lifecycleFromProviderStatus(previous.status);
    const nextLifecycle = lifecycleFromProviderStatus(entry.status);

    return !allowedPayoutStateTransitions(previousLifecycle).includes(nextLifecycle) && previousLifecycle !== nextLifecycle;
  });

  if (!invalid) {
    return [];
  }

  return [
    anomaly("INVALID_LIFECYCLE_TRANSITION", "critical", "Provider status history implies an invalid lifecycle transition", true, {
      invalidStatus: invalid.status
    })
  ];
}

function providerMismatch(snapshot: ReconciliationSnapshot): ReconciliationAnomaly[] {
  const providers = [
    snapshot.orchestration?.provider,
    snapshot.providerTransaction?.provider,
    snapshot.providerRuntime?.provider,
    snapshot.webhooks[0]?.provider
  ].filter(Boolean);
  const unique = new Set(providers);

  if (unique.size <= 1) {
    return [];
  }

  return [
    anomaly("PROVIDER_MISMATCH_STATE", "critical", "Reconciliation sources refer to different providers", true, {
      providers
    })
  ];
}

function settlementVerification(snapshot: ReconciliationSnapshot, policy: ReconciliationPolicy): ReconciliationAnomaly[] {
  if (!policy.requireSettlementVerificationForSuccess || snapshot.providerRuntime?.status !== "succeeded") {
    return [];
  }

  if (!snapshot.settlement?.verified) {
    return [
      anomaly("SETTLEMENT_UNVERIFIED", "warning", "Provider indicates success but settlement evidence is not verified", true, {
        providerTransactionId: snapshot.providerRuntime.providerTransactionId
      })
    ];
  }

  return [];
}

function latestWebhookStatus(snapshot: ReconciliationSnapshot): ProviderPayoutStatus | undefined {
  return snapshot.webhooks[0]?.normalizedStatus;
}

function isTerminalProviderStatus(status: ProviderPayoutStatus): boolean {
  return status === "succeeded" || status === "failed" || status === "canceled";
}

function lifecycleFromProviderStatus(status: ProviderPayoutStatus) {
  switch (status) {
    case "pending":
      return "PROVIDER_PENDING";
    case "processing":
    case "requires_action":
    case "unknown":
      return "PROVIDER_PROCESSING";
    case "succeeded":
      return "SUCCESS";
    case "failed":
    case "canceled":
      return "FAILED";
    default:
      return assertNever(status);
  }
}

function anomaly(
  type: ReconciliationAnomaly["type"],
  severity: ReconciliationAnomaly["severity"],
  message: string,
  manualReviewRequired: boolean,
  evidence: Record<string, unknown>
): ReconciliationAnomaly {
  return {
    type,
    severity,
    message,
    manualReviewRequired,
    evidence
  };
}

function assertNever(value: never): never {
  throw new Error(`Unhandled provider status: ${value}`);
}
