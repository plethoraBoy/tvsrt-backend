import { createUuid } from "@restaurant-pos/business-logic";
import { API_ROUTES, DEFAULT_API_BASE_URL } from "@restaurant-pos/configuration";

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresAt?: string;
}

export interface TokenStorage {
  getTokens(): TokenPair | null;
  setTokens(tokens: TokenPair): void;
  clear(): void;
}

export class MemoryTokenStorage implements TokenStorage {
  private tokens: TokenPair | null = null;
  getTokens(): TokenPair | null {
    return this.tokens;
  }
  setTokens(tokens: TokenPair): void {
    this.tokens = tokens;
  }
  clear(): void {
    this.tokens = null;
  }
}

export type ApiErrorCode = "API_ERROR" | "NETWORK_ERROR" | "TIMEOUT";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly payload: unknown,
    readonly code: ApiErrorCode = "API_ERROR"
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface ApiClientOptions {
  baseUrl?: string;
  storage: TokenStorage;
  fetchImpl?: typeof fetch;
  onUnauthorized?: () => void;
  idempotencyKeyFactory?: () => string;
}

type RequestOptions = Omit<RequestInit, "body"> & {
  body?: unknown;
  skipAuth?: boolean;
  retryOnUnauthorized?: boolean;
  /** Request timeout in milliseconds; 0 disables it. */
  timeoutMs?: number;
};

type RefreshOutcome = {
  tokens: TokenPair | null;
  /** Refresh was rejected for a real auth reason; the session must end. */
  invalid: boolean;
  /** Refresh could not complete; keep tokens and let the next request retry. */
  transient: boolean;
};

const DEFAULT_REQUEST_TIMEOUT_MS = 15000;

function errorMessage(payload: unknown): string | null {
  if (typeof payload === "string" && payload.trim()) return payload;
  if (typeof payload !== "object" || payload === null || !("message" in payload)) return null;
  const message = (payload as { message: unknown }).message;
  if (Array.isArray(message)) return String(message[0] ?? "") || null;
  return typeof message === "string" && message.trim() ? message : null;
}

function errorCode(payload: unknown): ApiErrorCode | null {
  if (typeof payload !== "object" || payload === null || !("code" in payload)) return null;
  const code = (payload as { code: unknown }).code;
  return code === "NETWORK_ERROR" || code === "TIMEOUT" || code === "API_ERROR" ? code : null;
}

export class ApiClient {
  private baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly idempotencyKeyFactory: () => string;
  private refreshPromise: Promise<RefreshOutcome> | null = null;

  constructor(private readonly options: ApiClientOptions) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_API_BASE_URL).replace(/\/$/, "");
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.idempotencyKeyFactory = options.idempotencyKeyFactory ?? createUuid;
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  /** Switch the backend at runtime (e.g. after LAN discovery on a new WiFi network). */
  setBaseUrl(baseUrl: string): void {
    this.baseUrl = baseUrl.replace(/\/$/, "");
  }

  async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    let response: Response;
    try {
      response = await this.rawRequest(path, options);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError("Network request failed", 0, error, "NETWORK_ERROR");
    }
    const payload = await this.parse(response);

    if (!response.ok) {
      if (response.status === 401 && options.retryOnUnauthorized !== false && !options.skipAuth) {
        const outcome = await this.refreshSession();
        if (outcome.tokens) return this.request<T>(path, { ...options, retryOnUnauthorized: false });
        if (outcome.invalid) this.options.onUnauthorized?.();
        // A transient refresh failure is not a logout: keep the session and
        // surface the original 401 as an API error so the UI can retry.
      }
      const message = errorMessage(payload) ?? `API request failed with status ${response.status}`;
      const code = errorCode(payload) ?? "API_ERROR";
      throw new ApiError(message, response.status, payload, code);
    }

    return payload as T;
  }

  get<T>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, { ...options, method: "GET" });
  }

  post<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, { ...options, method: "POST", body });
  }

  patch<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, { ...options, method: "PATCH", body });
  }

  delete<T>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, { ...options, method: "DELETE" });
  }

  async refresh(): Promise<TokenPair | null> {
    const outcome = await this.refreshSession();
    if (outcome.invalid) this.options.onUnauthorized?.();
    return outcome.tokens;
  }

  private async refreshSession(): Promise<RefreshOutcome> {
    if (this.refreshPromise) return this.refreshPromise;
    const current = this.options.storage.getTokens();
    if (!current?.refreshToken) {
      return { tokens: null, invalid: true, transient: false };
    }

    this.refreshPromise = (async () => {
      try {
        const response = await this.rawRequest(API_ROUTES.auth.refresh, {
          method: "POST",
          body: { refreshToken: current.refreshToken },
          skipAuth: true,
          retryOnUnauthorized: false,
        });
        const payload = await this.parse(response);
        if (!response.ok) throw new ApiError("Refresh failed", response.status, payload);
        const tokens = payload as TokenPair;
        this.options.storage.setTokens(tokens);
        return { tokens, invalid: false, transient: false };
      } catch (error) {
        // A transport failure or backend outage is not proof that the session
        // ended. Keep the tokens and let the next request retry.
        if (error instanceof ApiError && error.status === 401) {
          this.options.storage.clear();
          return { tokens: null, invalid: true, transient: false };
        }
        return { tokens: null, invalid: false, transient: true };
      } finally {
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }

  private async rawRequest(path: string, options: RequestOptions): Promise<Response> {
    const url = path.startsWith("http") ? path : `${this.baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
    const headers = new Headers(options.headers);
    const isForm = options.body instanceof FormData;
    if (!isForm && options.body !== undefined && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    if (!options.skipAuth) {
      const token = this.options.storage.getTokens()?.accessToken;
      if (token) headers.set("Authorization", `Bearer ${token}`);
    }
    const method = (options.method ?? "GET").toUpperCase();
    if (!["GET", "HEAD", "OPTIONS"].includes(method) && !headers.has("Idempotency-Key")) {
      headers.set("Idempotency-Key", this.idempotencyKeyFactory());
    }

    const timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    const controller = new AbortController();
    let timedOut = false;
    const timer = timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

    const externalSignal = options.signal;
    const abortFromCaller = () => controller.abort();
    if (externalSignal?.aborted) controller.abort();
    else externalSignal?.addEventListener("abort", abortFromCaller, { once: true });

    try {
      return await this.fetchImpl(url, {
        ...options,
        headers,
        method,
        signal: controller.signal,
        body: options.body === undefined ? undefined : isForm ? (options.body as FormData) : JSON.stringify(options.body)
      });
    } catch (error) {
      if (timedOut) throw new ApiError("Request timed out", 0, error, "TIMEOUT");
      if (externalSignal?.aborted) throw new ApiError("Request cancelled", 0, error, "NETWORK_ERROR");
      throw new ApiError("Network request failed", 0, error, "NETWORK_ERROR");
    } finally {
      if (timer) clearTimeout(timer);
      externalSignal?.removeEventListener("abort", abortFromCaller);
    }
  }

  private async parse(response: Response): Promise<unknown> {
    const text = await response.text();
    if (!text) return null;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return text;
    }
  }
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  return new ApiClient(options);
}
