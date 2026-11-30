// The engine API over relative `api/…` URLs, so the bundle works under any path prefix. The token, when the
// operator saved one in Settings, goes in the Authorization header; the desktop app adds its own otherwise.
// Errors arrive as `{error: {code, message, details}}`; every id is encoded as one path segment (`enc`).
import type { Page } from "./types";

const TOKEN_KEY = "entelia.token";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code: string = "",
  ) {
    super(message);
  }
}

export function savedToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveToken(token: string): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Storage blocked: the token lasts for this page only.
  }
}

export function url(path: string): string {
  return path.startsWith("/") ? path.slice(1) : path;
}

export function authHeaders(): Record<string, string> {
  const token = savedToken();
  return token ? { authorization: `Bearer ${token}` } : {};
}

/** The error an engine body describes: `{error: {code, message}}`, or a plain string. */
export function errorOf(status: number, statusText: string, data: unknown): ApiError {
  if (data && typeof data === "object" && "error" in data) {
    const e = (data as { error: unknown }).error;
    if (e && typeof e === "object") {
      const { code, message } = e as { code?: unknown; message?: unknown };
      return new ApiError(status, String(message ?? code ?? status), String(code ?? ""));
    }
    return new ApiError(status, String(e));
  }
  return new ApiError(status, `${status} ${statusText}`);
}

async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const headers = authHeaders();
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(url(path), {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    ...(signal ? { signal } : {}),
  });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!res.ok) throw errorOf(res.status, res.statusText, data);
  return data as T;
}

/** A path with its query; undefined and empty values are left out. */
export function withQuery(path: string, query: Record<string, string | number | undefined | null>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>("GET", path, undefined, signal),
  post: <T>(path: string, body: unknown = {}) => request<T>("POST", path, body),
  put: <T>(path: string, body: unknown) => request<T>("PUT", path, body),
  del: <T>(path: string) => request<T>("DELETE", path),
  /** Every item of a paged list, following `next` up to `max` items. */
  async all<T>(path: string, signal?: AbortSignal, max = 5000): Promise<{ items: T[]; complete: boolean }> {
    const items: T[] = [];
    let next: string | number | null = null;
    do {
      const sep = path.includes("?") ? "&" : "?";
      const page: Page<T> = await request<Page<T>>("GET", next === null ? path : `${path}${sep}cursor=${encodeURIComponent(String(next))}`, undefined, signal);
      items.push(...page.items);
      next = page.items.length ? page.next : null;
    } while (next !== null && items.length < max);
    return { items, complete: next === null };
  },
  /** A file's bytes as text (workspace files). */
  async text(path: string): Promise<string> {
    const res = await fetch(url(path), { headers: authHeaders() });
    if (!res.ok) throw new ApiError(res.status, `${res.status} ${res.statusText}`);
    return res.text();
  },
};

export const enc = encodeURIComponent;
