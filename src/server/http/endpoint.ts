import { z, ZodError, type ZodType } from "zod";
import { rateLimit } from "../cache";
import { AUTH, config } from "../core/config";
import { AppError, err } from "../core/errors";
import { logger } from "../core/logger";
import type { RequestMeta } from "../audit";
import { resolveBearer, resolveSessionToken, type AuthContext } from "../auth/service";
import { requirePermission } from "../permissions";
import type { PermissionKey } from "../permissions/catalog";

export interface EndpointResult {
  data: unknown;
  meta?: Record<string, unknown>;
  status?: number;
  setCookies?: string[];
  /** A file download instead of the JSON envelope. */
  file?: { data: Uint8Array; filename: string; contentType: string };
}
interface HandlerArgs<B, Q, A> {
  body: B;
  query: Q;
  params: Record<string, string>;
  auth: A;
  req: RequestMeta;
}
export interface EndpointDef<B = unknown, Q = unknown, Auth extends "public" | "required" = "public" | "required"> {
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  /** Path under /api/v1, with :params. */
  path: string;
  tag: string;
  summary: string;
  auth: Auth;
  /** Reject API keys: account-security endpoints need an interactive session. */
  sessionOnly?: boolean;
  permission?: PermissionKey;
  rateLimit?: { max: number; windowSec: number };
  body?: ZodType<B>;
  query?: ZodType<Q>;
  response?: ZodType;
  handler: (args: HandlerArgs<B, Q, Auth extends "required" ? AuthContext : AuthContext | null>) => Promise<EndpointResult>;
}
export function endpoint<B, Q, A extends "public" | "required">(def: EndpointDef<B, Q, A>): EndpointDef {
  return def as unknown as EndpointDef;
}

export function sessionCookie(token: string, expiresAt: Date) {
  const secure = config().APP_URL.startsWith("https://") ? "; Secure" : "";
  return `${AUTH.sessionCookie}=${token}; Path=/; HttpOnly; SameSite=Lax; Expires=${expiresAt.toUTCString()}${secure}`;
}
export function clearSessionCookie() {
  return `${AUTH.sessionCookie}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}
export function readCookie(header: string | null, name: string) {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) {
      try {
        return decodeURIComponent(v.join("="));
      } catch {
        return null; // a malformed cookie is no cookie
      }
    }
  }
  return null;
}

function json(status: number, body: unknown, headers: Headers) {
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(body), { status, headers });
}

function compile(path: string) {
  const names: string[] = [];
  const pattern = path.replace(/:[A-Za-z]+/g, (m) => {
    names.push(m.slice(1));
    return "([^/]+)";
  });
  return { regex: new RegExp(`^${pattern}/?$`), names };
}

/** State-changing requests authenticated by cookie must come from our own origin. */
function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if (origin) {
    const allowed = new Set([new URL(config().APP_URL).origin, new URL(request.url).origin]);
    const host = request.headers.get("host");
    if (host) allowed.add(`${new URL(request.url).protocol}//${host}`);
    if (!allowed.has(origin)) throw new AppError("csrf_failed", "Cross-site request blocked.");
    return;
  }
  if (site === "same-origin" || site === "none") return;
  throw new AppError("csrf_failed", "Cross-site request blocked.");
}

/** The address added by our outermost trusted proxy. Entries to its left were supplied by the client. */
export function clientIp(forwardedFor: string | null, hops = config().TRUSTED_PROXY_HOPS) {
  if (!forwardedFor || hops < 1) return null;
  const parts = forwardedFor.split(",").map((p) => p.trim()).filter(Boolean);
  return parts[Math.max(0, parts.length - hops)] || null;
}
function decode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new AppError("validation_failed", "The request address is not valid.");
  }
}
const MAX_BODY_BYTES = 100_000;
/** Reads the body but stops as soon as it is larger than allowed, instead of buffering all of it first. */
async function readBody(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) throw err.validation({ body: "Request body is too large." });
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw err.validation({ body: "Request body is too large." });
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function createApi(endpoints: EndpointDef[], basePath = "/api/v1") {
  const routes = endpoints.map((e) => ({ e, ...compile(e.path) }));

  return async function handle(request: Request): Promise<Response> {
    const requestId = crypto.randomUUID();
    const headers = new Headers({ "X-Request-Id": requestId });
    const url = new URL(request.url);
    const started = Date.now();
    const req: RequestMeta = { requestId, ip: clientIp(request.headers.get("x-forwarded-for")), userAgent: request.headers.get("user-agent") };
    try {
      const path = url.pathname.startsWith(basePath) ? url.pathname.slice(basePath.length) || "/" : url.pathname;
      const candidates = routes.filter((r) => r.regex.test(path));
      const route = candidates.find((r) => r.e.method === request.method);
      if (!route) {
        if (candidates.length) {
          headers.set("Allow", candidates.map((c) => c.e.method).join(", "));
          return json(405, { error: { code: "method_not_allowed", message: "Method not allowed.", requestId } }, headers);
        }
        throw err.notFound("Endpoint");
      }
      const def = route.e;
      const match = route.regex.exec(path)!;
      const params = Object.fromEntries(route.names.map((n, i) => [n, decode(match[i + 1])]));
      const mutating = def.method !== "GET";

      // Authentication: bearer (mobile, API keys) first, then the web session cookie.
      let auth: AuthContext | null = null;
      const authz = request.headers.get("authorization");
      const cookieToken = readCookie(request.headers.get("cookie"), AUTH.sessionCookie);
      if (authz?.toLowerCase().startsWith("bearer ")) auth = await resolveBearer(authz.slice(7).trim());
      else if (cookieToken) {
        if (mutating) assertSameOrigin(request);
        auth = await resolveSessionToken(cookieToken);
      } else if (mutating && request.headers.get("origin")) assertSameOrigin(request);

      if (def.auth === "required" && !auth) throw err.unauthenticated();
      if (def.sessionOnly && auth?.via === "api_key") throw err.forbidden("API keys cannot be used for this endpoint.");
      if (def.permission) {
        requirePermission(auth!.grants, def.permission);
        // An API key reaches a permission-protected endpoint only when that permission is one of its scopes.
        if (auth!.via === "api_key" && !auth!.scopes?.includes(def.permission)) throw err.forbidden("This API key does not have the scope for this endpoint.");
      }

      const rl = def.rateLimit ?? { max: mutating ? 60 : 240, windowSec: 60 };
      const who = auth ? `u:${auth.userId}` : `ip:${req.ip ?? "unknown"}`;
      const limit = await rateLimit(`${def.method}:${def.path}:${who}`, rl.max, rl.windowSec);
      headers.set("X-RateLimit-Limit", String(limit.limit));
      headers.set("X-RateLimit-Remaining", String(limit.remaining));
      headers.set("X-RateLimit-Reset", String(limit.resetSec));

      let body: unknown = undefined;
      if (def.body) {
        const raw = await readBody(request);
        let parsed: unknown;
        try {
          parsed = raw ? JSON.parse(raw) : {};
        } catch {
          throw err.validation({ body: "Body must be valid JSON." });
        }
        body = def.body.parse(parsed);
      }
      const query = def.query ? def.query.parse(Object.fromEntries(url.searchParams)) : undefined;

      const result = await def.handler({ body, query, params, auth: auth as AuthContext, req });
      for (const c of result.setCookies ?? []) headers.append("Set-Cookie", c);
      logger.info("api", { requestId, method: def.method, path: def.path, status: result.status ?? 200, ms: Date.now() - started, userId: auth?.userId });
      if (result.file) {
        headers.set("Content-Type", result.file.contentType);
        headers.set("Content-Disposition", `attachment; filename="${result.file.filename.replace(/[^A-Za-z0-9._-]/g, "_")}"`);
        headers.set("Content-Length", String(result.file.data.byteLength));
        headers.set("Cache-Control", "private, no-store");
        headers.set("X-Content-Type-Options", "nosniff");
        return new Response(result.file.data as BodyInit, { status: 200, headers });
      }
      return json(result.status ?? 200, { data: result.data, meta: { ...result.meta, requestId } }, headers);
    } catch (e) {
      if (e instanceof ZodError) {
        const details = Object.fromEntries(e.issues.map((i) => [i.path.join(".") || "_", i.message]));
        return json(422, { error: { code: "validation_failed", message: "The request is invalid.", details, requestId } }, headers);
      }
      if (e instanceof AppError) {
        for (const [k, v] of Object.entries(e.headers ?? {})) headers.set(k, v);
        if (e.status >= 500) logger.error("api error", { requestId, code: e.code, message: e.message });
        return json(e.status, { error: { code: e.code, message: e.message, details: e.details, requestId } }, headers);
      }
      // Unknown failure: log everything server-side, reveal nothing to the client.
      try {
        logger.error("api unhandled", { requestId, path: url.pathname, error: e });
      } catch {
        console.error("api unhandled", requestId, e);
      }
      return json(500, { error: { code: "internal_error", message: "Something went wrong. Please try again.", requestId } }, headers);
    }
  };
}

/** Builds an OpenAPI 3.1 document from the same definitions that serve requests, so docs cannot drift. */
export function buildOpenApi(endpoints: EndpointDef[]) {
  const paths: Record<string, Record<string, unknown>> = {};
  const schemaOf = (s?: ZodType) => (s ? z.toJSONSchema(s, { unrepresentable: "any", io: "input" }) : undefined);
  for (const e of endpoints) {
    const path = e.path.replace(/:([A-Za-z]+)/g, "{$1}");
    const pathParams = [...e.path.matchAll(/:([A-Za-z]+)/g)].map((m) => ({ name: m[1], in: "path", required: true, schema: { type: "string" } }));
    const q = schemaOf(e.query) as { properties?: Record<string, unknown>; required?: string[] } | undefined;
    const queryParams = Object.entries(q?.properties ?? {}).map(([name, schema]) => ({ name, in: "query", required: q?.required?.includes(name) ?? false, schema }));
    (paths[path] ??= {})[e.method.toLowerCase()] = {
      tags: [e.tag],
      summary: e.summary,
      security: e.auth === "required" ? [{ bearerAuth: [] }, { sessionCookie: [] }] : [],
      ...(e.permission ? { "x-permission": e.permission } : {}),
      parameters: [...pathParams, ...queryParams],
      ...(e.body ? { requestBody: { required: true, content: { "application/json": { schema: schemaOf(e.body) } } } } : {}),
      responses: {
        "200": { description: "Success", content: { "application/json": { schema: { type: "object", properties: { data: schemaOf(e.response) ?? {}, meta: { type: "object" } } } } } },
        default: { description: "Error", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: { title: "RankForge API", version: "1.0.0", description: "Versioned REST API shared by the web app and future mobile apps." },
    servers: [{ url: "/api/v1" }],
    paths,
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", description: "Mobile access token or API key (rfk_…)." },
        sessionCookie: { type: "apiKey", in: "cookie", name: AUTH.sessionCookie },
      },
      schemas: {
        Error: {
          type: "object",
          properties: { error: { type: "object", required: ["code", "message", "requestId"], properties: { code: { type: "string" }, message: { type: "string" }, details: { type: "object" }, requestId: { type: "string" } } } },
        },
      },
    },
  };
}
