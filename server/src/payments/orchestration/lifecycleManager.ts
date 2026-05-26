import type { PayoutLifecycleManager, PayoutLifecycleState, PayoutOrchestrationRecord, PayoutOrchestrationStore, LifecycleTransitionContext } from "./types";
import { assertPayoutStateTransition } from "./stateMachine";

export class DefaultPayoutLifecycleManager implements PayoutLifecycleManager {
  constructor(private readonly store: PayoutOrchestrationStore) {}

  async transition(
    orchestration: PayoutOrchestrationRecord,
    nextState: PayoutLifecycleState,
    context: LifecycleTransitionContext = {}
  ): Promise<PayoutOrchestrationRecord> {
    assertPayoutStateTransition(orchestration.state, nextState);

    return this.store.transition({
      orchestrationId: orchestration.orchestrationId,
      from: orchestration.state,
      to: nextState,
      failureCode: context.failureCode,
      failureMessage: context.failureMessage
    });
  }
}
