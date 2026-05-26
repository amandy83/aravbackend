import { randomUUID } from "crypto";
import type { WorkerIdFactory } from "./types";

export class UuidWorkerIdFactory implements WorkerIdFactory {
  create(prefix = "payment-worker"): string {
    return `${prefix}-${randomUUID()}`;
  }
}
