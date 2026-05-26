import type { SecurityAuditLogger } from "./types";
import { maskSensitiveObject } from "./masking";
import { redact } from "./pii";

export class SafeSecurityAuditLogger implements SecurityAuditLogger {
  constructor(private readonly sink: { log(message: string): void }) {}

  async log(record: Parameters<SecurityAuditLogger["log"]>[0]): Promise<void> {
    this.sink.log(
      JSON.stringify({
        ...record,
        context: maskSensitiveObject(redact(record.context))
      })
    );
  }
}
