import type { PersistProviderTransactionInput } from "../datastore";
import type { ProviderPayoutResponse, ProviderPayoutStatus } from "../providers";
import { DefaultPayoutLifecycleManager } from "./lifecycleManager";
import { isTerminalPayoutState } from "./stateMachine";
import { lifecycleStateFromProviderStatus, normalizeWebhookEvent } from "./eventDispatcher";
import type {
  PayoutLifecycleState,
  PayoutOrchestrationRecord,
  PayoutOrchestrationResult,
  PayoutOrchestratorDependencies,
  StartPayoutInput,
  WebhookStatusUpdateInput
} from "./types";

export class PayoutOrchestrator {
  private readonly lifecycleManager;

  constructor(private readonly dependencies: PayoutOrchestratorDependencies) {
    this.lifecycleManager =
      dependencies.lifecycleManager ?? new DefaultPayoutLifecycleManager(dependencies.orchestrationStore);
  }

  async execute(input: StartPayoutInput): Promise<PayoutOrchestrationResult> {
    const existing = await this.dependencies.orchestrationStore.findByIdempotencyKey(
      input.config.environment,
      input.request.idempotencyKey
    );

    if (existing) {
      return { orchestration: existing };
    }

    let orchestration = await this.dependencies.orchestrationStore.create({
      environment: input.config.environment,
      idempotencyKey: input.request.idempotencyKey,
      request: input.request,
      initialState: "CREATED"
    });

    orchestration = await this.transitionAndAudit(orchestration, "VALIDATED", input);
    orchestration = await this.transitionAndAudit(orchestration, "QUEUED", input);

    const provider = this.dependencies.routingStrategy.selectProvider(
      {
        request: input.request,
        requestedProvider: input.provider,
        config: input.config
      },
      this.dependencies.capabilityRegistry
    );
    const adapter = this.dependencies.providerAdapters.get(provider);

    orchestration = await this.dependencies.orchestrationStore.attachProviderTransaction({
      orchestrationId: orchestration.orchestrationId,
      provider
    });
    orchestration = await this.transitionAndAudit(orchestration, "EXECUTING", input);

    try {
      await this.dependencies.timeoutHooks?.beforeProviderExecution?.(orchestration);
      const providerResponse = await adapter.execute(input.request);
      await this.dependencies.timeoutHooks?.afterProviderExecution?.(orchestration);

      orchestration = await this.persistProviderResult(orchestration, input, providerResponse);

      return { orchestration, providerResponse };
    } catch (error) {
      await this.dependencies.retryHooks?.onRetryEligible?.(orchestration, error);
      await this.dependencies.failoverHooks?.onFailoverEligible?.(orchestration, error);
      orchestration = await this.transitionAndAudit(orchestration, "FAILED", input, {
        failureCode: "PROVIDER_EXECUTION_FAILED",
        failureMessage: error instanceof Error ? error.message : "Provider execution failed"
      });

      throw error;
    }
  }

  async handleWebhookStatusUpdate(input: WebhookStatusUpdateInput): Promise<void> {
    const normalized = normalizeWebhookEvent(input);

    if (this.dependencies.eventDispatcher) {
      await this.dependencies.eventDispatcher.dispatch(normalized);
    } else {
      await this.dependencies.repositories.webhookEvents.persistDeduplicated({
        provider: normalized.provider,
        environment: normalized.environment,
        providerEventId: normalized.eventId,
        eventType: normalized.eventType,
        providerTransactionId: normalized.providerTransactionId,
        normalizedStatus: normalized.providerStatus,
        payload: normalized.rawEvent,
        headers: {},
        receivedAt: new Date()
      });
    }

    if (!normalized.providerTransactionId) {
      return;
    }

    const orchestration = await this.dependencies.orchestrationStore.findByProviderTransactionId(
      normalized.environment,
      normalized.provider,
      normalized.providerTransactionId
    );

    if (!orchestration || isTerminalPayoutState(orchestration.state)) {
      return;
    }

    const transitioned = await this.lifecycleManager.transition(orchestration, normalized.lifecycleState);

    await this.dependencies.repositories.payoutExecutionLogs.create({
      provider: normalized.provider,
      environment: normalized.environment,
      providerTransactionId: normalized.providerTransactionId,
      operation: "webhook",
      previousStatus: providerStatusForLifecycle(orchestration.state),
      nextStatus: providerStatusForLifecycle(transitioned.state),
      responsePayload: normalized.rawEvent,
      message: `Webhook advanced payout orchestration ${orchestration.state} -> ${transitioned.state}`
    });
  }

  private async persistProviderResult(
    orchestration: PayoutOrchestrationRecord,
    input: StartPayoutInput,
    providerResponse: ProviderPayoutResponse
  ): Promise<PayoutOrchestrationRecord> {
    await this.dependencies.repositories.providerTransactions.persistIdempotent(
      this.providerTransactionInput(input, providerResponse)
    );

    orchestration = await this.dependencies.orchestrationStore.attachProviderTransaction({
      orchestrationId: orchestration.orchestrationId,
      provider: providerResponse.provider,
      providerTransactionId: providerResponse.providerTransactionId
    });

    const nextState = lifecycleStateFromProviderStatus(providerResponse.status);
    orchestration = await this.transitionAndAudit(orchestration, nextState, input, {
      providerResponse
    });

    return orchestration;
  }

  private providerTransactionInput(
    input: StartPayoutInput,
    providerResponse: ProviderPayoutResponse
  ): PersistProviderTransactionInput {
    return {
      provider: providerResponse.provider,
      environment: providerResponse.environment,
      idempotencyKey: input.request.idempotencyKey,
      providerTransactionId: providerResponse.providerTransactionId,
      providerReference: providerResponse.providerReference,
      status: providerResponse.status,
      amountValue: input.request.amount.value,
      amountCurrency: input.request.amount.currency,
      recipient: input.request.recipient,
      metadata: input.request.metadata,
      rawResponse: providerResponse.rawResponse,
      failureCode: providerResponse.failureCode,
      failureMessage: providerResponse.failureMessage,
      statusSource: "provider_response"
    };
  }

  private async transitionAndAudit(
    orchestration: PayoutOrchestrationRecord,
    nextState: PayoutLifecycleState,
    input: StartPayoutInput,
    context: {
      failureCode?: string;
      failureMessage?: string;
      providerResponse?: ProviderPayoutResponse;
    } = {}
  ): Promise<PayoutOrchestrationRecord> {
    const previousState = orchestration.state;
    const transitioned = await this.lifecycleManager.transition(orchestration, nextState, context);

    await this.dependencies.repositories.payoutExecutionLogs.create({
      provider: transitioned.provider ?? input.provider ?? input.config.defaultProvider,
      environment: input.config.environment,
      idempotencyKey: input.request.idempotencyKey,
      providerTransactionId: transitioned.providerTransactionId,
      operation: operationForState(nextState),
      previousStatus: providerStatusForLifecycle(previousState),
      nextStatus: providerStatusForLifecycle(nextState),
      requestPayload: input.request,
      responsePayload: context.providerResponse?.rawResponse,
      errorCode: context.failureCode,
      errorMessage: context.failureMessage,
      message: `Payout orchestration transitioned ${previousState} -> ${nextState}`
    });

    return transitioned;
  }
}

function operationForState(state: PayoutLifecycleState) {
  switch (state) {
    case "CREATED":
      return "orchestration_created";
    case "VALIDATED":
      return "orchestration_validated";
    case "QUEUED":
      return "orchestration_queued";
    case "EXECUTING":
      return "orchestration_executing";
    case "PROVIDER_PENDING":
      return "provider_pending";
    case "PROVIDER_PROCESSING":
      return "provider_processing";
    case "SUCCESS":
      return "orchestration_success";
    case "FAILED":
      return "orchestration_failed";
    default:
      return assertNever(state);
  }
}

function providerStatusForLifecycle(state: PayoutLifecycleState): ProviderPayoutStatus | undefined {
  switch (state) {
    case "CREATED":
    case "VALIDATED":
    case "QUEUED":
    case "EXECUTING":
      return undefined;
    case "PROVIDER_PENDING":
      return "pending";
    case "PROVIDER_PROCESSING":
      return "processing";
    case "SUCCESS":
      return "succeeded";
    case "FAILED":
      return "failed";
    default:
      return assertNever(state);
  }
}

function assertNever(value: never): never {
  throw new Error(`Unhandled payout lifecycle state: ${value}`);
}
