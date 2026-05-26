import type { WisePaymentConfig } from "../../config/paymentConfig";

export interface WiseClient {
  get<TResponse>(path: string): Promise<TResponse>;
  post<TResponse>(path: string, body: unknown): Promise<TResponse>;
}

interface WiseApiErrorPayload {
  error?: string;
  message?: string;
  errors?: unknown;
}

export class WiseClientError extends Error {
  constructor(
    message: string,
    public readonly statusCode?: number,
    public readonly code?: string,
    public readonly payload?: unknown
  ) {
    super(message);
    this.name = "WiseClientError";
  }
}

export function createWiseClient(config: WisePaymentConfig): WiseClient {
  return {
    async get<TResponse>(path: string): Promise<TResponse> {
      return send<TResponse>("GET", path);
    },
    async post<TResponse>(path: string, body: unknown): Promise<TResponse> {
      return send<TResponse>("POST", path, body);
    }
  };

  async function send<TResponse>(method: "GET" | "POST", path: string, body?: unknown): Promise<TResponse> {
    const response = await fetchWithTimeout(`${config.baseUrl}${path}`, config.requestTimeoutMs, {
      method,
      headers: {
        Authorization: `Bearer ${config.apiToken}`,
        "Content-Type": "application/json"
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });

    if (!response.ok) {
      throw await toWiseClientError(response, "Wise request failed");
    }

    return (await response.json()) as TResponse;
  }
}

async function fetchWithTimeout(url: string, timeoutMs: number, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeout);
  }
}

async function toWiseClientError(response: Response, fallbackMessage: string): Promise<WiseClientError> {
  const payload = await readErrorPayload(response);
  const code = payload && typeof payload === "object" ? (payload as WiseApiErrorPayload).error : undefined;
  const payloadMessage = payload && typeof payload === "object" ? (payload as WiseApiErrorPayload).message : undefined;
  const message = payloadMessage ?? `${fallbackMessage} with HTTP ${response.status}`;

  return new WiseClientError(message, response.status, code, payload);
}

async function readErrorPayload(response: Response): Promise<unknown> {
  const text = await response.text();

  if (!text) {
    return undefined;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}
