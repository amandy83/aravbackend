import type { PaymentProviderName } from "../providers";
import type { SecureToken, SecureTokenStore } from "./types";

export class SecureTokenManager {
  constructor(private readonly store: SecureTokenStore) {}

  save(token: SecureToken): Promise<void> {
    return this.store.save(token);
  }

  get(provider?: PaymentProviderName): Promise<SecureToken | undefined> {
    return this.store.get(provider);
  }

  revoke(provider?: PaymentProviderName): Promise<void> {
    return this.store.revoke(provider);
  }

  isExpired(token: SecureToken, at: Date = new Date()): boolean {
    return Boolean(token.expiresAt && token.expiresAt.getTime() <= at.getTime());
  }
}
