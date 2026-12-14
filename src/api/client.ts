// Session token is held strictly in JS memory (never localStorage or sessionStorage)
let sessionToken: string | null = null;
let onUnauthorizedHandler: (() => void) | null = null;

export function setSessionToken(token: string | null): void { sessionToken = token; }
export function getSessionToken(): string | null { return sessionToken; }
export function setOnUnauthorized(handler: () => void): void { onUnauthorizedHandler = handler; }

export class ApiError extends Error {
  status: number;
  data: unknown;
  constructor(status: number, message: string, data?: unknown) {
    super(message); this.status = status; this.data = data;
  }
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  if (sessionToken) headers.set('Authorization', `Bearer ${sessionToken}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), 15000);
  const abortFromCaller = () => controller.abort();
  init.signal?.addEventListener('abort', abortFromCaller, { once: true });

  try {
    let resp: Response;
    try {
      resp = await fetch(path, { ...init, headers, signal: controller.signal });
      // Keep the timeout active while the response body is being received too.
      const text = await resp.text();
      let parsed: Record<string, unknown> = {};
      try { parsed = text ? JSON.parse(text) as Record<string, unknown> : {}; }
      catch { parsed = { error: text || `HTTP ${resp.status}` }; }

      if (!resp.ok) {
        if (resp.status === 401 && path.startsWith('/api/admin') && onUnauthorizedHandler) {
          sessionToken = null; onUnauthorizedHandler();
        }
        throw new ApiError(resp.status,
          typeof parsed.error === 'string' ? parsed.error : `Request failed with status ${resp.status}`, parsed);
      }
      return parsed as T;
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        throw new ApiError(408, `Request timed out after 15 seconds: ${path}. Check the server or database connection and retry.`);
      }
      throw err;
    }
  } finally {
    globalThis.clearTimeout(timeoutId);
    init.signal?.removeEventListener('abort', abortFromCaller);
  }
}
