import type { PayPalPaymentConfig } from "../../config/paymentConfig";

export interface PayPalClient {
  get<TResponse>(path: string): Promise<TResponse>;
  post<TResponse>(path: string, body: unknown): Promise<TResponse>;
}

interface PayPalApiErrorPayload {
  name?: string;
  message?: string;
  debug_id?: string;
  details?: unknown;
}

export class PayPalClientError extends Error {
  constructor(
    message: string,
    public readonly statusCode?: number,
    public readonly code?: string,
    public readonly payload?: unknown
  ) {
    super(message);
    this.name = "PayPalClientError";
  }
}

export function createPayPalClient(config: PayPalPaymentConfig): PayPalClient {
  let cachedToken: { accessToken: string; expiresAt: number } | undefined;

  async function getAccessToken(): Promise<string> {
    if (cachedToken && cachedToken.expiresAt > Date.now() + 30_000) {
      return cachedToken.accessToken;
    }

    const credentials = Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64");
    const response = await fetchWithTimeout(`${config.baseUrl}/v1/oauth2/token`, config.requestTimeoutMs, {
      method: "POST",
      headers: {
        Authorization: `Basic ${credentials}`,
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: "grant_type=client_credentials"
    });

    if (!response.ok) {
      throw await toPayPalClientError(response, "PayPal OAuth failed");
    }

    const payload = (await response.json()) as { access_token: string; expires_in: number };
    cachedToken = {
      accessToken: payload.access_token,
      expiresAt: Date.now() + payload.expires_in * 1000
    };

    return cachedToken.accessToken;
  }

  return {
    async get<TResponse>(path: string): Promise<TResponse> {
      return send<TResponse>("GET", path);
    },
    async post<TResponse>(path: string, body: unknown): Promise<TResponse> {
      return send<TResponse>("POST", path, body);
    }
  };

  async function send<TResponse>(method: "GET" | "POST", path: string, body?: unknown): Promise<TResponse> {
    const accessToken = await getAccessToken();
    const response = await fetchWithTimeout(`${config.baseUrl}${path}`, config.requestTimeoutMs, {
      method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json"
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });

    if (!response.ok) {
      throw await toPayPalClientError(response, "PayPal request failed");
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

async function toPayPalClientError(response: Response, fallbackMessage: string): Promise<PayPalClientError> {
  const payload = await readErrorPayload(response);
  const code = payload && typeof payload === "object" ? (payload as PayPalApiErrorPayload).name : undefined;
  const payloadMessage = payload && typeof payload === "object" ? (payload as PayPalApiErrorPayload).message : undefined;
  const message = payloadMessage ?? `${fallbackMessage} with HTTP ${response.status}`;

  return new PayPalClientError(message, response.status, code, payload);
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
