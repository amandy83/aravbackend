import type { ClassifiedWorkerError, WorkerErrorCategory } from "./types";

export class PaymentWorkerError extends Error {
  constructor(
    message: string,
    public readonly category: WorkerErrorCategory,
    public readonly code: string,
    public readonly cause?: unknown
  ) {
    super(message);
    this.name = "PaymentWorkerError";
  }
}

export function classifyWorkerError(error: unknown): ClassifiedWorkerError {
  if (error instanceof PaymentWorkerError) {
    return {
      category: error.category,
      code: error.code,
      message: error.message,
      cause: error.cause
    };
  }

  if (error instanceof DOMException && error.name === "AbortError") {
    return {
      category: "cancelled",
      code: "WORKER_ABORTED",
      message: "Worker execution was aborted",
      cause: error
    };
  }

  if (error instanceof Error && error.name === "TimeoutError") {
    return {
      category: "timeout",
      code: "WORKER_TIMEOUT",
      message: error.message,
      cause: error
    };
  }

  return {
    category: "unknown",
    code: "WORKER_UNKNOWN_ERROR",
    message: error instanceof Error ? error.message : "Unknown worker error",
    cause: error
  };
}
