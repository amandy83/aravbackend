import type { PaymentRepositories } from "../datastore";
import type { PaymentWebhookEvent, PaymentEnvironment, ProviderPayoutStatus } from "../providers";
import type { NormalizedEventDispatcher, NormalizedProviderEvent, PayoutLifecycleState, WebhookStatusUpdateInput } from "./types";

export class RepositoryBackedNormalizedEventDispatcher implements NormalizedEventDispatcher {
  constructor(private readonly repositories: PaymentRepositories) {}

  async dispatch(event: NormalizedProviderEvent): Promise<void> {
    await this.repositories.webhookEvents.persistDeduplicated({
      provider: event.provider,
      environment: event.environment,
      providerEventId: event.eventId,
      eventType: event.eventType,
      providerTransactionId: event.providerTransactionId,
      normalizedStatus: event.providerStatus,
      payload: event.rawEvent,
      headers: {},
      receivedAt: new Date()
    });

    await this.repositories.payoutExecutionLogs.create({
      provider: event.provider,
      environment: event.environment,
      providerTransactionId: event.providerTransactionId,
      operation: "webhook",
      nextStatus: event.providerStatus,
      responsePayload: event.rawEvent,
      message: `Webhook mapped to lifecycle state ${event.lifecycleState}`
    });
  }
}

export function normalizeWebhookEvent(input: WebhookStatusUpdateInput): NormalizedProviderEvent {
  return {
    provider: input.event.provider,
    environment: input.environment,
    eventId: input.event.eventId,
    eventType: input.event.eventType,
    providerTransactionId: input.event.providerTransactionId,
    providerStatus: input.event.status,
    lifecycleState: lifecycleStateFromProviderStatus(input.event.status),
    rawEvent: input.event.rawEvent
  };
}

export function lifecycleStateFromProviderStatus(status: ProviderPayoutStatus): PayoutLifecycleState {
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

function assertNever(value: never): never {
  throw new Error(`Unhandled provider status: ${value}`);
}
