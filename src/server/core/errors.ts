export type ErrorCode =
  | "validation_failed"
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "rate_limited"
  | "limit_exceeded"
  | "csrf_failed"
  | "account_suspended"
  | "two_factor_required"
  | "provider_unavailable"
  | "internal_error";

const STATUS: Record<ErrorCode, number> = {
  validation_failed: 422,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  limit_exceeded: 429,
  csrf_failed: 403,
  account_suspended: 403,
  two_factor_required: 401,
  provider_unavailable: 503,
  internal_error: 500,
};

/** An error that is safe to show to API clients. Anything else becomes a generic 500. */
export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
    readonly headers?: Record<string, string>,
  ) {
    super(message);
    this.status = STATUS[code];
  }
}

export const err = {
  validation: (details: Record<string, unknown>, message = "The request is invalid.") => new AppError("validation_failed", message, details),
  unauthenticated: (message = "Authentication is required.") => new AppError("unauthenticated", message),
  forbidden: (message = "You do not have permission to do this.") => new AppError("forbidden", message),
  notFound: (what = "Resource") => new AppError("not_found", `${what} was not found.`),
  conflict: (message: string) => new AppError("conflict", message),
  rateLimited: (retryAfterSec: number) => new AppError("rate_limited", "Too many requests. Please try again later.", { retryAfterSec }, { "Retry-After": String(retryAfterSec) }),
};
