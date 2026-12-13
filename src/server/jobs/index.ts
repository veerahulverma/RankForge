import { Queue, Worker, type Job } from "bullmq";
import { eq } from "drizzle-orm";
import { config } from "../core/config";
import { logger } from "../core/logger";
import { db, schema } from "../db/client";

export type JobHandler = (payload: Record<string, unknown>, job: { id: string; attempt: number }) => Promise<void>;
const handlers = new Map<string, JobHandler>();

/** Modules register handlers by name; adding a job type never touches the queue code. */
export function registerJob(name: string, handler: JobHandler) {
  handlers.set(name, handler);
}

const QUEUE = "rankforge";
const g = globalThis as unknown as { __rfQueue?: Queue };

function connection() {
  const url = new URL(config().REDIS_URL ?? "redis://localhost:6379/0");
  return { host: url.hostname, port: Number(url.port || 6379), db: Number(url.pathname.slice(1) || 0), password: url.password || undefined, maxRetriesPerRequest: null };
}
function prefix() {
  return `bull:${connection().db}`;
}
function queue() {
  if (!g.__rfQueue) g.__rfQueue = new Queue(QUEUE, { connection: connection(), prefix: prefix() });
  return g.__rfQueue;
}

/**
 * Enqueues a job and mirrors it in `background_jobs` so admins can see status and failures.
 * Without Redis (tests, single-node dev) the job runs inline, still recorded in the table.
 */
export async function enqueue(name: string, payload: Record<string, unknown> = {}, opts: { createdBy?: string; delayMs?: number; attempts?: number } = {}) {
  const [row] = await db().insert(schema.backgroundJobs).values({ name, payload, createdBy: opts.createdBy }).returning({ id: schema.backgroundJobs.id });
  if (!config().REDIS_URL) {
    await run(row.id, name, payload, 1);
    return row.id;
  }
  const job = await queue().add(name, { rowId: row.id, payload }, { delay: opts.delayMs, attempts: opts.attempts ?? 3, backoff: { type: "exponential", delay: 1000 }, removeOnComplete: 1000, removeOnFail: 5000 });
  await db().update(schema.backgroundJobs).set({ queueJobId: job.id }).where(eq(schema.backgroundJobs.id, row.id));
  return row.id;
}

async function run(rowId: string, name: string, payload: Record<string, unknown>, attempt: number) {
  const handler = handlers.get(name);
  await db().update(schema.backgroundJobs).set({ status: "active", attempts: attempt, startedAt: new Date() }).where(eq(schema.backgroundJobs.id, rowId));
  try {
    if (!handler) throw new Error(`No handler registered for job "${name}"`);
    await handler(payload, { id: rowId, attempt });
    await db().update(schema.backgroundJobs).set({ status: "completed", finishedAt: new Date(), error: null }).where(eq(schema.backgroundJobs.id, rowId));
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await db().update(schema.backgroundJobs).set({ status: "failed", finishedAt: new Date(), error: message.slice(0, 2000) }).where(eq(schema.backgroundJobs.id, rowId));
    logger.error("job failed", { job: name, rowId, attempt, error: message });
    throw e;
  }
}

export function startWorker(concurrency = 5) {
  const worker = new Worker(
    QUEUE,
    async (job: Job<{ rowId?: string; payload?: Record<string, unknown> }>) => {
      // Scheduled jobs are created by the queue itself, so they get their row here.
      const rowId = job.data.rowId ?? (await db().insert(schema.backgroundJobs).values({ name: job.name, payload: {}, queueJobId: job.id }).returning({ id: schema.backgroundJobs.id }))[0].id;
      return run(rowId, job.name, job.data.payload ?? {}, job.attemptsMade + 1);
    },
    { connection: connection(), prefix: prefix(), concurrency },
  );
  worker.on("ready", () => logger.info("worker ready", { queue: QUEUE }));
  // Housekeeping (expired sessions, tokens and export files) once an hour.
  queue().upsertJobScheduler("maintenance.cleanup", { every: 3_600_000 }, { name: "maintenance.cleanup", data: {}, opts: { removeOnComplete: 50, removeOnFail: 50 } }).catch((e) => logger.error("could not schedule cleanup", { error: String(e) }));
  return worker;
}
export async function closeQueue() {
  await g.__rfQueue?.close();
  g.__rfQueue = undefined;
}
