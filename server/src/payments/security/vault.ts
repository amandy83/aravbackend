import type { ProviderCredentialVault, SecretMaterial } from "./types";

export interface InMemorySecretEntry extends SecretMaterial {}

export class InMemoryProviderCredentialVault implements ProviderCredentialVault {
  private readonly secrets = new Map<string, SecretMaterial>();

  async load(name: string, provider?: SecretMaterial["provider"]): Promise<SecretMaterial> {
    const key = vaultKey(name, provider);
    const secret = this.secrets.get(key);

    if (!secret) {
      throw new Error(`Missing secret: ${name}`);
    }

    return secret;
  }

  async save(secret: SecretMaterial): Promise<void> {
    this.secrets.set(vaultKey(secret.name, secret.provider), {
      ...secret,
      createdAt: secret.createdAt ?? new Date()
    });
  }

  async rotate(name: string, nextValue: string, provider?: SecretMaterial["provider"]): Promise<SecretMaterial> {
    const current = await this.load(name, provider);
    const rotated: SecretMaterial = {
      ...current,
      value: nextValue,
      version: incrementVersion(current.version),
      createdAt: new Date()
    };

    this.secrets.set(vaultKey(name, provider), rotated);
    return rotated;
  }
}

function vaultKey(name: string, provider?: SecretMaterial["provider"]): string {
  return `${provider ?? "global"}:${name}`;
}

function incrementVersion(version: string): string {
  const parsed = Number(version);
  if (!Number.isFinite(parsed)) {
    return "1";
  }
  return String(parsed + 1);
}
