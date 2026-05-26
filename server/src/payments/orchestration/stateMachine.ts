import type { PayoutLifecycleState } from "./types";

const transitions: Record<PayoutLifecycleState, readonly PayoutLifecycleState[]> = {
  CREATED: ["VALIDATED", "FAILED"],
  VALIDATED: ["QUEUED", "FAILED"],
  QUEUED: ["EXECUTING", "FAILED"],
  EXECUTING: ["PROVIDER_PENDING", "PROVIDER_PROCESSING", "SUCCESS", "FAILED"],
  PROVIDER_PENDING: ["PROVIDER_PROCESSING", "SUCCESS", "FAILED"],
  PROVIDER_PROCESSING: ["SUCCESS", "FAILED"],
  SUCCESS: [],
  FAILED: []
};

export function assertPayoutStateTransition(from: PayoutLifecycleState, to: PayoutLifecycleState): void {
  if (!transitions[from].includes(to)) {
    throw new Error(`Invalid payout orchestration transition: ${from} -> ${to}`);
  }
}

export function isTerminalPayoutState(state: PayoutLifecycleState): boolean {
  return state === "SUCCESS" || state === "FAILED";
}

export function allowedPayoutStateTransitions(state: PayoutLifecycleState): readonly PayoutLifecycleState[] {
  return transitions[state];
}
