/** Browser client for /api/v1. Unwraps the response envelope and throws ApiError on failure. */
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details: Record<string, string> = {}, readonly retryAfter?: number) {
    super(message);
  }
}

export async function api<T = unknown>(method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      credentials: "same-origin",
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "network_error", "Could not reach the server. Check your connection and try again.");
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json) {
    const e = json?.error;
    const retryAfter = Number(res.headers.get("Retry-After")) || undefined;
    throw new ApiError(res.status, e?.code ?? "internal_error", e?.message ?? "Something went wrong. Please try again.", e?.details ?? {}, retryAfter);
  }
  return json.data as T;
}

/** Same as `api` for list endpoints: also returns the paging block. */
export async function apiList<T = unknown>(path: string): Promise<{ rows: T[]; total: number }> {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, { credentials: "same-origin" });
  } catch {
    throw new ApiError(0, "network_error", "Could not reach the server. Check your connection and try again.");
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json) throw new ApiError(res.status, json?.error?.code ?? "internal_error", json?.error?.message ?? "Something went wrong. Please try again.", json?.error?.details ?? {});
  return { rows: json.data as T[], total: json.meta?.total ?? json.data.length };
}

export function errorMessage(e: unknown) {
  if (e instanceof ApiError && e.code === "rate_limited" && e.retryAfter) {
    const mins = Math.ceil(e.retryAfter / 60);
    return `Too many attempts. Try again in ${mins <= 1 ? "about a minute" : `${mins} minutes`}.`;
  }
  return e instanceof Error ? e.message : "Something went wrong. Please try again.";
}
