
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 } as const;
type Level = Exclude<keyof typeof LEVELS, "silent">;

const SENSITIVE = /pass(word)?|secret|token|authorization|cookie|api[-_]?key|credential|otp|code$/i;

/** Recursively replaces values of sensitive-looking keys. Used by the logger and the audit log. */
export function redact(value: unknown, depth = 0): unknown {
  if (value == null || depth > 6) return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (value instanceof Error) return { name: value.name, message: value.message, stack: value.stack };
  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SENSITIVE.test(k) ? "[redacted]" : redact(v, depth + 1)]));
  }
  return value;
}

function write(level: Level, msg: string, fields?: Record<string, unknown>) {
  // Read directly from the environment: logging must keep working when configuration is invalid.
  const min = (process.env.LOG_LEVEL ?? "info") as keyof typeof LEVELS;
  if (LEVELS[level] < (LEVELS[min] ?? LEVELS.info)) return;
  const line = JSON.stringify({ time: new Date().toISOString(), level, msg, ...(redact(fields ?? {}) as object) });
  (level === "error" ? console.error : console.log)(line);
}

export const logger = {
  debug: (msg: string, f?: Record<string, unknown>) => write("debug", msg, f),
  info: (msg: string, f?: Record<string, unknown>) => write("info", msg, f),
  warn: (msg: string, f?: Record<string, unknown>) => write("warn", msg, f),
  error: (msg: string, f?: Record<string, unknown>) => write("error", msg, f),
};
