// Session token is held strictly in JS memory (never localStorage or sessionStorage)
let sessionToken: string | null = null;
let onUnauthorizedHandler: (() => void) | null = null;
const inFlightGets = new Map<string, Promise<unknown>>();

export function setSessionToken(token: string | null): void { sessionToken = token; }
export function getSessionToken(): string | null { return sessionToken; }
export function setOnUnauthorized(handler: () => void): void { onUnauthorizedHandler = handler; }

export class ApiError extends Error {
  status: number;
  data: unknown;
  retryable: boolean;
  constructor(status: number, message: string, data?: unknown, retryable = false) {
    super(message); this.name = 'ApiError'; this.status = status; this.data = data; this.retryable = retryable;
  }
}

async function requestOnce<T>(path: string, init: RequestInit, headers: Headers): Promise<T> {
  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort('request_timeout'), 12000);
  const abortFromCaller = () => controller.abort(init.signal?.reason);
  if (init.signal?.aborted) abortFromCaller();
  else init.signal?.addEventListener('abort', abortFromCaller, { once: true });
  try {
    const resp = await fetch(path, { ...init, headers, signal: controller.signal });
    const text = await resp.text();
    let parsed: Record<string, unknown> = {};
    try {
      const value: unknown = text ? JSON.parse(text) : {};
      parsed = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : { data: value };
    } catch { parsed = { error: text.slice(0, 500) || `HTTP ${resp.status}` }; }
    if (!resp.ok) {
      if (resp.status === 401 && path.startsWith('/api/admin') && onUnauthorizedHandler) {
        sessionToken = null;
        onUnauthorizedHandler();
      }
      const message = typeof parsed.error === 'string' ? parsed.error : `Request failed with status ${resp.status}`;
      throw new ApiError(resp.status, message, parsed, resp.status === 408 || resp.status === 429 || resp.status >= 500);
    }
    return parsed as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (controller.signal.aborted) {
      const callerCancelled = init.signal?.aborted;
      throw new ApiError(callerCancelled ? 499 : 408, callerCancelled ? 'Request cancelled.' : 'The server took too long to respond. Please retry.', undefined, !callerCancelled);
    }
    throw new ApiError(0, err instanceof Error ? err.message : 'Network connection failed.', undefined, true);
  } finally {
    globalThis.clearTimeout(timeoutId);
    init.signal?.removeEventListener('abort', abortFromCaller);
  }
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method || 'GET').toUpperCase();
  const headers = new Headers(init.headers || {});
  if (sessionToken) headers.set('Authorization', `Bearer ${sessionToken}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const canCoalesce = method === 'GET' && !init.signal;
  const key = canCoalesce ? `${sessionToken || 'public'}:${path}` : '';
  if (canCoalesce) {
    const existing = inFlightGets.get(key);
    if (existing) return existing as Promise<T>;
  }
  const run = async (): Promise<T> => {
    let attempt = 0;
    while (true) {
      try { return await requestOnce<T>(path, init, headers); }
      catch (error) {
        const retryable = error instanceof ApiError && error.retryable;
        if (method !== 'GET' || !retryable || attempt >= 1 || init.signal?.aborted) throw error;
        attempt += 1;
        await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
      }
    }
  };
  const promise = run();
  if (canCoalesce) {
    inFlightGets.set(key, promise);
    void promise.finally(() => { if (inFlightGets.get(key) === promise) inFlightGets.delete(key); }).catch(() => undefined);
  }
  return promise;
}
