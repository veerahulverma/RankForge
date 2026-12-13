import { and, desc, eq, inArray, isNotNull, lt } from "drizzle-orm";
import { csvCell, selectAllMatching } from "@/modules/keyword-research/query";
import type { IdeasView } from "@/modules/keyword-research/view";
import { consume, refund, type Charge } from "../billing/usage";
import { AppError, err } from "../core/errors";
import { logger } from "../core/logger";
import { db, schema } from "../db/client";
import { enqueue } from "../jobs";
import { getSetting } from "../settings";
import { deleteFile, getFile, putFile } from "../storage";
import { allItems, type MetricSnapshot } from "./lists";
import { loadIdeas, parseCountry, parseSeed } from "./service";
import { buildXlsx, type Cell } from "./xlsx";

const E = schema.exportsTable;
export const EXPORT_FORMATS = ["csv", "xlsx", "json"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];
export type ExportSource =
  | { type: "ideas"; q: string; country?: string; view: IdeasView; keywords?: string[] }
  | { type: "list"; listId: string };

const MIME: Record<ExportFormat, string> = { csv: "text/csv; charset=utf-8", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", json: "application/json; charset=utf-8" };
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "keywords";

interface Table { columns: { key: string; label: string }[]; rows: Record<string, Cell>[]; meta: Record<string, unknown> }

async function ideasTable(userId: string, s: Extract<ExportSource, { type: "ideas" }>): Promise<Table> {
  const ideas = await loadIdeas(userId, { q: s.q, country: s.country, track: false, tool: "keyword_export" });
  let rows = selectAllMatching(ideas.data, { seed: ideas.seed, country: ideas.country, ...s.view });
  if (s.keywords) {
    const pick = new Set(s.keywords);
    rows = rows.filter((r) => pick.has(r.keyword));
  }
  const sample = ideas.source.isMock ? "yes" : "no";
  return {
    columns: [
      { key: "keyword", label: "Keyword" }, { key: "country", label: "Country" }, { key: "intent", label: "Intent (estimate)" }, { key: "volume", label: "Volume" },
      { key: "globalVolume", label: "Global volume" }, { key: "difficulty", label: "Difficulty" }, { key: "cpc", label: "CPC" }, { key: "competition", label: "Competition" },
      { key: "trafficPotential", label: "Traffic potential" }, { key: "trendChange", label: "Trend change %" }, { key: "words", label: "Words" }, { key: "source", label: "Source" }, { key: "sampleData", label: "Sample data" },
    ],
    // Numbers the source does not have stay empty; they are never written as 0.
    rows: rows.map((r) => ({ keyword: r.keyword, country: r.country, intent: r.intent, volume: r.volume, globalVolume: r.globalVolume, difficulty: r.difficulty, cpc: r.cpc, competition: r.competition, trafficPotential: r.trafficPotential, trendChange: r.trendChange, words: r.wordCount, source: ideas.source.providerName, sampleData: sample })),
    meta: { tool: "keyword_ideas", seed: ideas.seed, country: ideas.country, source: ideas.source.providerName, sampleData: ideas.source.isMock, fetchedAt: ideas.fetchedAt, view: s.view },
  };
}
async function listTable(userId: string, s: Extract<ExportSource, { type: "list" }>): Promise<Table> {
  const { list, items } = await allItems(userId, s.listId);
  return {
    columns: [
      { key: "keyword", label: "Keyword" }, { key: "country", label: "Country" }, { key: "intent", label: "Intent (estimate)" }, { key: "volume", label: "Volume" }, { key: "difficulty", label: "Difficulty" }, { key: "cpc", label: "CPC" },
      { key: "notes", label: "Notes" }, { key: "tags", label: "Tags" }, { key: "source", label: "Source" }, { key: "sampleData", label: "Sample data" }, { key: "metricsDate", label: "Metrics date" }, { key: "addedAt", label: "Added" },
    ],
    rows: items.map((i) => {
      const m = i.metrics as MetricSnapshot;
      return { keyword: i.keyword, country: i.country, intent: m.intent ?? null, volume: m.volume ?? null, difficulty: m.difficulty ?? null, cpc: m.cpc ?? null, notes: i.notes, tags: i.tags.join(", "), source: m.source?.providerName ?? null, sampleData: m.source ? (m.source.isMock ? "yes" : "no") : null, metricsDate: m.fetchedAt?.slice(0, 10) ?? null, addedAt: i.createdAt.toISOString().slice(0, 10) };
    }),
    meta: { tool: "keyword_list", list: list.name },
  };
}

export function renderExport(format: ExportFormat, table: Table, generatedAt: Date): Buffer {
  if (format === "json") return Buffer.from(JSON.stringify({ meta: { ...table.meta, rows: table.rows.length, generatedAt: generatedAt.toISOString() }, rows: table.rows }, null, 2), "utf8");
  const header = table.columns.map((c) => c.label);
  const matrix = table.rows.map((r) => table.columns.map((c) => r[c.key] ?? null));
  if (format === "xlsx") return buildXlsx("Keywords", header, matrix);
  // The byte-order mark makes spreadsheet programs read the file as UTF-8.
  return Buffer.from("﻿" + [header, ...matrix].map((line) => line.map(csvCell).join(",")).join("\r\n") + "\r\n", "utf8");
}

const PUBLIC = { id: E.id, format: E.format, scope: E.scope, filename: E.filename, status: E.status, rowCount: E.rowCount, error: E.error, expiresAt: E.expiresAt, createdAt: E.createdAt, completedAt: E.completedAt };

export async function createExport(userId: string, input: { format: ExportFormat; source: ExportSource }, emailVerified: boolean) {
  let base: string;
  if (input.source.type === "list") base = slugify((await allItems(userId, input.source.listId)).list.name);
  else {
    if (!emailVerified && (await getSetting("keywords.require_verified_email"))) throw err.forbidden("Confirm your email address to use keyword research.");
    base = `${slugify(parseSeed(input.source.q))}-${parseCountry(input.source.country).toLowerCase()}`;
  }
  const charge = await consume(userId, "keyword.exports", 1, { format: input.format, scope: input.source.type });
  const filename = `${base}-keywords-${new Date().toISOString().slice(0, 10)}.${input.format}`;
  let row: { id: string };
  try {
    [row] = await db().insert(E).values({ userId, tool: "keyword_research", format: input.format, scope: input.source.type, filename, params: { source: input.source, charge: { ...charge, periodStart: charge.periodStart?.toISOString() } } }).returning(PUBLIC);
    // One attempt: a failed export is refunded and reported, so a silent retry must not produce a free file.
    await enqueue("keywords.export", { exportId: row.id }, { createdBy: userId, attempts: 1 });
  } catch (e) {
    // Nothing will ever build this file, so the user gets the export back.
    await refund(userId, charge, "export_failed");
    await db().update(E).set({ status: "failed", error: "The export could not be created. Please try again.", completedAt: new Date() }).where(and(eq(E.userId, userId), eq(E.filename, filename), eq(E.status, "queued")));
    throw e;
  }
  const [fresh] = await db().select(PUBLIC).from(E).where(eq(E.id, row.id));
  return fresh;
}

/** The background job: builds the file, stores it and marks the export ready. */
export async function runExport(exportId: string) {
  const [row] = await db().update(E).set({ status: "processing" }).where(and(eq(E.id, exportId), eq(E.status, "queued"))).returning();
  if (!row) return; // already handled
  const params = row.params as { source: ExportSource; charge?: Omit<Charge, "periodStart"> & { periodStart?: string } };
  try {
    const table = params.source.type === "list" ? await listTable(row.userId, params.source) : await ideasTable(row.userId, params.source);
    const now = new Date();
    const storageKey = `exports/${row.id}.${row.format}`;
    await putFile(storageKey, renderExport(row.format as ExportFormat, table, now));
    const hours = await getSetting("exports.retention_hours");
    await db().update(E).set({ status: "ready", rowCount: table.rows.length, storageKey, completedAt: now, expiresAt: new Date(now.getTime() + hours * 3_600_000), error: null }).where(eq(E.id, row.id));
  } catch (e) {
    // Only messages written for users are stored; anything else is logged and replaced.
    const message = e instanceof AppError && e.status < 500 ? e.message : "The export could not be created. Please try again.";
    await db().update(E).set({ status: "failed", error: message, completedAt: new Date() }).where(eq(E.id, row.id));
    if (params.charge) await refund(row.userId, { ...params.charge, periodStart: params.charge.periodStart ? new Date(params.charge.periodStart) : undefined }, "export_failed");
    logger.error("export failed", { exportId, error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}

export async function listExports(userId: string) {
  await expireDue(userId);
  return db().select(PUBLIC).from(E).where(eq(E.userId, userId)).orderBy(desc(E.createdAt)).limit(50);
}
export async function getExport(userId: string, id: string) {
  await expireDue(userId);
  const [row] = await db().select(PUBLIC).from(E).where(and(eq(E.id, id), eq(E.userId, userId)));
  if (!row) throw err.notFound("Export");
  return row;
}
export async function downloadExport(userId: string, id: string) {
  await expireDue(userId);
  const [row] = await db().select().from(E).where(and(eq(E.id, id), eq(E.userId, userId)));
  if (!row) throw err.notFound("Export");
  if (row.status === "expired") throw new AppError("not_found", "This export has expired. Create it again to download it.");
  if (row.status !== "ready" || !row.storageKey) throw err.conflict("This export is not ready yet.");
  const data = await getFile(row.storageKey);
  if (!data) throw new AppError("not_found", "The export file is no longer available. Create it again to download it.");
  return { data, filename: row.filename, contentType: MIME[row.format as ExportFormat] };
}
export async function deleteExport(userId: string, id: string) {
  const [row] = await db().delete(E).where(and(eq(E.id, id), eq(E.userId, userId))).returning({ storageKey: E.storageKey });
  if (!row) throw err.notFound("Export");
  if (row.storageKey) await deleteFile(row.storageKey);
}

/** Marks exports past their expiry and deletes their files. Runs for one user on read, and for everyone from the cleanup job. */
/** Exports whose job never finished (the worker stopped mid-run) are closed and refunded instead of waiting forever. */
export async function failStuck(olderThanMs = 30 * 60_000) {
  const stuck = await db().update(E).set({ status: "failed", error: "The export could not be created. Please try again.", completedAt: new Date() }).where(and(inArray(E.status, ["queued", "processing"]), lt(E.createdAt, new Date(Date.now() - olderThanMs)))).returning({ id: E.id, userId: E.userId, params: E.params });
  for (const row of stuck) {
    const charge = (row.params as { charge?: Omit<Charge, "periodStart"> & { periodStart?: string } }).charge;
    if (charge) await refund(row.userId, { ...charge, periodStart: charge.periodStart ? new Date(charge.periodStart) : undefined }, "export_failed");
  }
  return stuck.length;
}
export async function expireDue(userId?: string) {
  const due = await db().update(E).set({ status: "expired" }).where(and(eq(E.status, "ready"), isNotNull(E.expiresAt), lt(E.expiresAt, new Date()), userId ? eq(E.userId, userId) : undefined)).returning({ id: E.id, storageKey: E.storageKey });
  for (const d of due) if (d.storageKey) await deleteFile(d.storageKey).catch(() => undefined);
  if (due.length) await db().update(E).set({ storageKey: null }).where(inArray(E.id, due.map((d) => d.id)));
  return due.length;
}
