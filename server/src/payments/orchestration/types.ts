import type { PaymentConfig } from "../config/paymentConfig";
import type { PaymentRepositories } from "../datastore";
import type {
  PaymentEnvironment,
  PaymentProvider,
  PaymentProviderName,
  PaymentWebhookEvent,
  PayoutRequest,
  ProviderPayoutResponse,
  ProviderPayoutStatus
} from "../providers";

export type PayoutLifecycleState =
  | "CREATED"
  | "VALIDATED"
  | "QUEUED"
  | "EXECUTING"
  | "PROVIDER_PENDING"
  | "PROVIDER_PROCESSING"
  | "SUCCESS"
  | "FAILED";

export type PayoutLifecycleTerminalState = "SUCCESS" | "FAILED";

export interface PayoutOrchestrationRecord {
  orchestrationId: string;
  idempotencyKey: string;
  environment: PaymentEnvironment;
  state: PayoutLifecycleState;
  request: PayoutRequest;
  provider?: PaymentProviderName;
  providerTransactionId?: string;
  failureCode?: string;
  failureMessage?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface StartPayoutInput {
  request: PayoutRequest;
  provider?: PaymentProviderName;
  config: PaymentConfig;
}

export interface PayoutOrchestrationResult {
  orchestration: PayoutOrchestrationRecord;
  providerResponse?: ProviderPayoutResponse;
}

export interface ProviderCapability {
  provider: PaymentProviderName;
  supportsPayouts: true;
  supportsWebhooks: boolean;
  supportsPolling: boolean;
  supportedCurrencies?: string[];
  requiredRecipientFields: Array<"providerAccountId" | "externalAccountId" | "email" | "wiseAccount">;
}

export interface ProviderCapabilityRegistry {
  get(provider: PaymentProviderName): ProviderCapability;
  list(): ProviderCapability[];
}

export interface ProviderRoutingContext {
  request: PayoutRequest;
  requestedProvider?: PaymentProviderName;
  config: PaymentConfig;
}

export interface ProviderRoutingStrategy {
  selectProvider(context: ProviderRoutingContext, registry: ProviderCapabilityRegistry): PaymentProviderName;
}

export interface ProviderExecutionAdapter {
  readonly provider: PaymentProviderName;
  execute(request: PayoutRequest): Promise<ProviderPayoutResponse>;
}

export interface ProviderExecutionAdapterRegistry {
  get(provider: PaymentProviderName): ProviderExecutionAdapter;
}

export interface PayoutOrchestrationStore {
  findByIdempotencyKey(
    environment: PaymentEnvironment,
    idempotencyKey: string
  ): Promise<PayoutOrchestrationRecord | undefined>;
  findByProviderTransactionId(
    environment: PaymentEnvironment,
    provider: PaymentProviderName,
    providerTransactionId: string
  ): Promise<PayoutOrchestrationRecord | undefined>;
  create(input: CreatePayoutOrchestrationInput): Promise<PayoutOrchestrationRecord>;
  transition(input: TransitionPayoutOrchestrationInput): Promise<PayoutOrchestrationRecord>;
  attachProviderTransaction(input: AttachProviderTransactionInput): Promise<PayoutOrchestrationRecord>;
}

export interface CreatePayoutOrchestrationInput {
  environment: PaymentEnvironment;
  idempotencyKey: string;
  request: PayoutRequest;
  initialState: "CREATED";
}

export interface TransitionPayoutOrchestrationInput {
  orchestrationId: string;
  from: PayoutLifecycleState;
  to: PayoutLifecycleState;
  failureCode?: string;
  failureMessage?: string;
}

export interface AttachProviderTransactionInput {
  orchestrationId: string;
  provider: PaymentProviderName;
  providerTransactionId?: string;
}

export interface PayoutOrchestratorDependencies {
  orchestrationStore: PayoutOrchestrationStore;
  repositories: PaymentRepositories;
  capabilityRegistry: ProviderCapabilityRegistry;
  routingStrategy: ProviderRoutingStrategy;
  providerAdapters: ProviderExecutionAdapterRegistry;
  lifecycleManager?: PayoutLifecycleManager;
  timeoutHooks?: PayoutTimeoutHooks;
  retryHooks?: PayoutRetryHooks;
  failoverHooks?: PayoutFailoverHooks;
  eventDispatcher?: NormalizedEventDispatcher;
}

export interface PayoutLifecycleManager {
  transition(
    orchestration: PayoutOrchestrationRecord,
    nextState: PayoutLifecycleState,
    context?: LifecycleTransitionContext
  ): Promise<PayoutOrchestrationRecord>;
}

export interface LifecycleTransitionContext {
  failureCode?: string;
  failureMessage?: string;
}

export interface PayoutTimeoutHooks {
  beforeProviderExecution?(orchestration: PayoutOrchestrationRecord): Promise<void>;
  afterProviderExecution?(orchestration: PayoutOrchestrationRecord): Promise<void>;
}

export interface PayoutRetryHooks {
  onRetryEligible?(orchestration: PayoutOrchestrationRecord, error: unknown): Promise<void>;
}

export interface PayoutFailoverHooks {
  onFailoverEligible?(orchestration: PayoutOrchestrationRecord, error: unknown): Promise<void>;
}

export interface NormalizedProviderEvent {
  provider: PaymentProviderName;
  environment: PaymentEnvironment;
  eventId: string;
  eventType: string;
  providerTransactionId?: string;
  providerStatus: ProviderPayoutStatus;
  lifecycleState: PayoutLifecycleState;
  rawEvent: unknown;
}

export interface NormalizedEventDispatcher {
  dispatch(event: NormalizedProviderEvent): Promise<void>;
}

export interface WebhookStatusUpdateInput {
  event: PaymentWebhookEvent;
  environment: PaymentEnvironment;
}

export interface PaymentProviderFactory {
  create(provider: PaymentProviderName): PaymentProvider;
}
