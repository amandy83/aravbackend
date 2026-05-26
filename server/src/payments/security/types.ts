import type { GovernanceDecision } from "../governance";
import type { ObservabilitySeverity, PaymentObservabilityContext, TraceContext } from "../observability";
import type { PaymentProviderName } from "../providers";

export type SecuritySeverity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface SecretVersion {
  key: string;
  version: string;
  value: string;
  createdAt: Date;
  rotatedAt?: Date;
}

export interface SecretAccessAuditRecord {
  secretName: string;
  provider?: PaymentProviderName;
  version?: string;
  action: "read" | "validate" | "rotate" | "mask" | "sanitize";
  severity: SecuritySeverity;
  context: PaymentObservabilityContext;
  createdAt: Date;
}

export interface SecretAccessAuditLogger {
  log(record: SecretAccessAuditRecord): Promise<void> | void;
}

export interface SensitiveFieldFilter {
  filter(value: unknown): unknown;
}

export interface SecretMaterial {
  name: string;
  value: string;
  version: string;
  provider?: PaymentProviderName;
  createdAt: Date;
  expiresAt?: Date;
}

export interface ProviderCredentialVault {
  load(name: string, provider?: PaymentProviderName): Promise<SecretMaterial>;
  save(secret: SecretMaterial): Promise<void>;
  rotate(name: string, nextValue: string, provider?: PaymentProviderName): Promise<SecretMaterial>;
}

export interface SecretsManager {
  get(name: string, provider?: PaymentProviderName): Promise<SecretMaterial>;
  set(name: string, value: string, provider?: PaymentProviderName): Promise<SecretMaterial>;
  rotate(name: string, nextValue: string, provider?: PaymentProviderName): Promise<SecretMaterial>;
}

export interface EncryptionKeyMaterial {
  keyId: string;
  algorithm: "AES-256-GCM" | "CHACHA20-POLY1305";
  version: string;
  createdAt: Date;
  active: boolean;
}

export interface EncryptionKeyManager {
  current(): Promise<EncryptionKeyMaterial>;
  resolve(keyId: string): Promise<EncryptionKeyMaterial | undefined>;
  rotate(nextKeyId: string, algorithm: EncryptionKeyMaterial["algorithm"]): Promise<EncryptionKeyMaterial>;
}

export interface SignatureVerificationInput {
  payload: string | Buffer;
  signature: string;
  secret: string;
  algorithm: "HMAC-SHA256" | "RSA-SHA256" | "ECDSA-SHA256";
}

export interface SignatureVerificationResult {
  valid: boolean;
  algorithm: SignatureVerificationInput["algorithm"];
  evaluatedAt: Date;
}

export interface SecureToken {
  value: string;
  expiresAt?: Date;
  provider?: PaymentProviderName;
}

export interface SecureTokenStore {
  save(token: SecureToken): Promise<void>;
  get(provider?: PaymentProviderName): Promise<SecureToken | undefined>;
  revoke(provider?: PaymentProviderName): Promise<void>;
}

export interface SecureConfigLoadResult<T> {
  config: T;
  loadedAt: Date;
  validationErrors: string[];
}

export interface SecureConfigurationLoader<T> {
  load(env: NodeJS.ProcessEnv): SecureConfigLoadResult<T>;
}

export interface EnvironmentSecretRequirement {
  name: string;
  required: true;
  provider?: PaymentProviderName;
  minLength?: number;
}

export interface EnvironmentSecretValidationResult {
  valid: boolean;
  missing: string[];
  invalid: string[];
  severity: SecuritySeverity;
}

export interface WebhookSecretRotationContract {
  current(provider: PaymentProviderName): Promise<SecretMaterial>;
  rotate(provider: PaymentProviderName, nextValue: string): Promise<SecretMaterial>;
}

export interface SecureTraceSanitizer {
  sanitize(trace: TraceContext, redactKeys?: string[]): TraceContext;
}

export interface SensitivePayloadFilter {
  filter<T>(payload: T): T;
}

export interface SecurityAuditContext {
  provider?: PaymentProviderName;
  observability?: PaymentObservabilityContext;
  governance?: GovernanceDecision;
}

export interface SecurityAuditLogger {
  log(record: {
    action: string;
    severity: SecuritySeverity;
    context: SecurityAuditContext;
    createdAt: Date;
    details?: Record<string, unknown>;
  }): Promise<void> | void;
}
