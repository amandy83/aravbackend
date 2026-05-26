import type { PaymentProviderName } from "../providers";
import type { SecretMaterial, WebhookSecretRotationContract } from "./types";
import type { ProviderCredentialVault } from "./types";

export class VaultWebhookSecretRotation implements WebhookSecretRotationContract {
  constructor(private readonly vault: ProviderCredentialVault) {}

  current(provider: PaymentProviderName): Promise<SecretMaterial> {
    return this.vault.load("WEBHOOK_SECRET", provider);
  }

  rotate(provider: PaymentProviderName, nextValue: string): Promise<SecretMaterial> {
    return this.vault.rotate("WEBHOOK_SECRET", nextValue, provider);
  }
}
