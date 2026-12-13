import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().optional(),
  APP_URL: z.string().url().default("http://localhost:3000"),
  SESSION_SECRET: z.string().min(32),
  ENCRYPTION_KEY: z.string().min(32),
  /** Directory for generated files (exports). Must be shared by the web server and the worker. */
  STORAGE_DIR: z.string().min(1).default("./storage"),
  /**
   * How many reverse proxies sit in front of the app. The client address is read that many entries from
   * the right of X-Forwarded-For, so a value the client typed itself is never trusted. 0 ignores the header.
   */
  TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(1),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error", "silent"]).default("info"),
});

export type AppConfig = z.infer<typeof schema>;
let cached: AppConfig | undefined;

/** Validated environment. Throws once, at first use, with the names (never the values) of bad variables. */
export function config(): AppConfig {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const names = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Invalid environment configuration: ${names}`);
  }
  if (parsed.data.NODE_ENV === "production" && /dev-only|change-me/.test(parsed.data.SESSION_SECRET + parsed.data.ENCRYPTION_KEY)) {
    throw new Error("Refusing to start in production with development secrets.");
  }
  cached = parsed.data;
  return cached;
}

export const AUTH = {
  sessionCookie: "rf_session",
  sessionTtlMs: 30 * 24 * 3600_000,
  sessionIdleRefreshMs: 5 * 60_000,
  accessTokenTtlSec: 15 * 60,
  refreshTokenTtlMs: 60 * 24 * 3600_000,
  emailVerifyTtlMs: 48 * 3600_000,
  passwordResetTtlMs: 60 * 60_000,
  twoFactorChallengeTtlSec: 5 * 60,
  loginMaxAttempts: 5,
  twoFactorMaxAttempts: 10,
  loginWindowSec: 15 * 60,
} as const;
