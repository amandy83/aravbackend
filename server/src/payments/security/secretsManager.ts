import type { SecretsManager, SecretMaterial, ProviderCredentialVault } from "./types";

export class VaultBackedSecretsManager implements SecretsManager {
  constructor(private readonly vault: ProviderCredentialVault) {}

  get(name: string, provider?: SecretMaterial["provider"]): Promise<SecretMaterial> {
    return this.vault.load(name, provider);
  }

  set(name: string, value: string, provider?: SecretMaterial["provider"]): Promise<SecretMaterial> {
    return this.vault.save({
      name,
      value,
      version: "1",
      provider,
      createdAt: new Date()
    }).then(() => this.vault.load(name, provider));
  }

  rotate(name: string, nextValue: string, provider?: SecretMaterial["provider"]): Promise<SecretMaterial> {
    return this.vault.rotate(name, nextValue, provider);
  }
}
