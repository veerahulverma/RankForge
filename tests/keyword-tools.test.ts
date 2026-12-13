import { inflateRawSync } from "node:zlib";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, schema } from "../src/server/db/client";
import { handleApi } from "../src/server/http/api";
import { expireDue, runExport } from "../src/server/keywords/exports";
import { buildXlsx } from "../src/server/keywords/xlsx";
import { getFile } from "../src/server/storage";
import { decodeView, DEFAULT_VIEW, encodeView, isDefaultView, type IdeasView } from "../src/modules/keyword-research/view";
import { EMPTY_FILTERS } from "../src/modules/keyword-research/types";
import { call, ORIGIN, resetProviders, resetStoreBetweenTests, signUp } from "./helpers";

resetStoreBetweenTests();

let upstream = 0;
function stubUpstream(mode: "ok" | "down" = "ok") {
  upstream = 0;
  vi.stubGlobal("fetch", async (url: string | URL) => {
    upstream++;
    if (mode === "down") return new Response("no", { status: 500 });
    const q = new URL(String(url)).searchParams.get("q")!.trim();
    return new Response(JSON.stringify([q, [q, `${q} guide`, `best ${q}`, `${q} price`, `how to clean ${q}`, `=cmd(${q})`]]), { status: 200 });
  });
}
/** Other test files edit plans and settings; every test here starts from the starter values on the Free plan. */
async function resetPlanLimits() {
  await db().delete(schema.systemSettings).where(eq(schema.systemSettings.key, "billing.default_plan"));
  const [free] = await db().select().from(schema.plans).where(eq(schema.plans.slug, "free"));
  await db().update(schema.plans).set({ archivedAt: null }).where(eq(schema.plans.id, free.id));
  const defs = await db().select().from(schema.limitDefinitions);
  const values: Record<string, number> = { "keyword.searches": 10, "keyword.results_per_search": 100, "keyword.lists": 3, "keyword.list_keywords": 200, "keyword.saved_filters": 5, "keyword.exports": 5 };
  for (const d of defs.filter((x) => x.key in values)) {
    await db().update(schema.limitDefinitions).set({ enabled: true }).where(eq(schema.limitDefinitions.id, d.id));
    await db().insert(schema.planLimits).values({ planId: free.id, limitId: d.id, value: values[d.key] }).onConflictDoUpdate({ target: [schema.planLimits.planId, schema.planLimits.limitId], set: { value: values[d.key] } });
  }
}
beforeEach(async () => {
  await resetProviders();
  await resetPlanLimits();
  stubUpstream();
});
afterEach(() => vi.unstubAllGlobals());

/** Reads the files of a ZIP archive through its central directory. */
function unzip(buf: Buffer) {
  const out: Record<string, string> = {};
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let p = buf.readUInt32LE(end + 16);
  for (let i = 0; i < buf.readUInt16LE(end + 10); i++) {
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    const dataStart = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    out[name] = inflateRawSync(buf.subarray(dataStart, dataStart + size)).toString("utf8");
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return out;
}
async function download(cookie: string, id: string) {
  const res = await handleApi(new Request(`${ORIGIN}/api/v1/keywords/exports/${id}/download`, { headers: { cookie: `rf_session=${cookie}`, "x-forwarded-for": "10.0.0.1" } }));
  return { status: res.status, headers: res.headers, body: Buffer.from(await res.arrayBuffer()) };
}
async function setPlanLimit(userId: string, key: string, value: number | null) {
  const [def] = await db().select().from(schema.limitDefinitions).where(eq(schema.limitDefinitions.key, key));
  await db().insert(schema.userLimitOverrides).values({ userId, limitId: def.id, value }).onConflictDoUpdate({ target: [schema.userLimitOverrides.userId, schema.userLimitOverrides.limitId], set: { value } });
}
const usageOf = async (cookie: string, key: string) => (await call("GET", "/me/usage", { cookie })).data.find((l: any) => l.key === key);
const newList = (cookie: string, name: string) => call("POST", "/keywords/lists", { cookie, body: { name } });

describe("shareable view links", () => {
  it("adds nothing to the URL for the default view", () => {
    expect(encodeView(DEFAULT_VIEW).toString()).toBe("");
    expect(isDefaultView(decodeView(new URLSearchParams("q=shoes&country=US")))).toBe(true);
  });
  it("round-trips every filter, the idea type and a multi-column sort", () => {
    const view: IdeasView = {
      category: "questions",
      filters: { ...EMPTY_FILTERS, include: ["best", "a, b"], includeMode: "all", exclude: ["free"], excludeMode: "all", volumeMin: 100, volumeMax: 5000, kdMin: 0, kdMax: 30, cpcMin: 0.5, cpcMax: 9.75, wordsMin: 3, wordsMax: 6, intents: ["commercial", "transactional"], serpFeatures: ["video"], questionsOnly: true, branded: "non_branded", group: "how", excludedGroups: ["cheap", "near"] },
      sort: [{ id: "difficulty", desc: false }, { id: "volume", desc: true }],
    };
    const params = encodeView(view, new URLSearchParams("q=trail shoes&country=IN"));
    expect(params.get("q")).toBe("trail shoes");
    expect(decodeView(new URLSearchParams(params.toString()))).toEqual(view);
  });
  it("ignores invalid values instead of failing, keeping the valid ones", () => {
    const v = decodeView(new URLSearchParams("type=nonsense&sort=hack:desc&vmin=abc&kdmax=40&intent=commercial|evil&branded=x&questions=1"));
    expect(v.category).toBe("all");
    expect(v.sort).toEqual(DEFAULT_VIEW.sort);
    expect(v.filters).toMatchObject({ kdMax: 40, questionsOnly: true, branded: "any", intents: [] });
    expect(v.filters.volumeMin).toBeUndefined();
  });
});

describe("keyword lists", () => {
  it("creates, renames, lists and deletes a list", async () => {
    const u = await signUp();
    const created = await newList(u.cookie, "Spring campaign");
    expect(created.status).toBe(201);
    expect(created.data).toMatchObject({ name: "Spring campaign", keywords: 0 });
    expect((await newList(u.cookie, "spring CAMPAIGN")).status).toBe(409);
    expect((await call("PATCH", `/keywords/lists/${created.data.id}`, { cookie: u.cookie, body: { name: "Summer", description: "Q3" } })).data).toMatchObject({ name: "Summer", description: "Q3" });
    expect((await call("GET", "/keywords/lists", { cookie: u.cookie })).data.map((l: any) => l.name)).toEqual(["Summer"]);
    expect((await call("DELETE", `/keywords/lists/${created.data.id}`, { cookie: u.cookie })).status).toBe(200);
    expect((await call("GET", "/keywords/lists", { cookie: u.cookie })).data).toEqual([]);
  });

  it("stores metrics looked up by the server, with source and date, and ignores numbers a client sends", async () => {
    const u = await signUp();
    await call("GET", "/keywords/ideas/dataset?q=trail%20shoes&country=us", { cookie: u.cookie });
    const list = (await newList(u.cookie, "Shoes")).data;
    const add = await call("POST", `/keywords/lists/${list.id}/items`, { cookie: u.cookie, body: { seed: "trail shoes", country: "US", keywords: ["best trail shoes", "trail shoes price", "Best Trail Shoes"], metrics: { volume: 999999 } } });
    expect(add.data).toEqual({ added: 2, alreadyInList: 0, total: 2 });
    const got = await call("GET", `/keywords/lists/${list.id}`, { cookie: u.cookie });
    expect(got.meta.total).toBe(2);
    const item = got.data.items.find((i: any) => i.keyword === "best trail shoes");
    expect(item.metrics).toMatchObject({ volume: null, difficulty: null, intent: "commercial", seed: "trail shoes", source: { providerId: "live-suggest", isMock: false } });
    expect(item.metrics.fetchedAt).toMatch(/^\d{4}-/);
    expect(JSON.stringify(got.data)).not.toContain("999999");
  });

  it("does not count adding from a search already run as a new search", async () => {
    const u = await signUp();
    await call("GET", "/keywords/ideas/dataset?q=trail%20shoes&country=us", { cookie: u.cookie });
    const before = (await usageOf(u.cookie, "keyword.searches")).used;
    const list = (await newList(u.cookie, "Shoes")).data;
    await call("POST", `/keywords/lists/${list.id}/items`, { cookie: u.cookie, body: { seed: "trail shoes", country: "US", keywords: ["best trail shoes"] } });
    expect((await usageOf(u.cookie, "keyword.searches")).used).toBe(before);
  });

  it("keeps keywords typed by hand without numbers, skips duplicates, and supports search, notes, tags and removal", async () => {
    const u = await signUp();
    const list = (await newList(u.cookie, "Manual")).data;
    const items = `/keywords/lists/${list.id}/items`;
    expect((await call("POST", items, { cookie: u.cookie, body: { keywords: ["Red  Shoes", "blue shoes"] } })).data).toMatchObject({ added: 2 });
    expect((await call("POST", items, { cookie: u.cookie, body: { keywords: ["red shoes", "green shoes"] } })).data).toEqual({ added: 1, alreadyInList: 1, total: 3 });
    expect(upstream).toBe(0);
    const found = await call("GET", `/keywords/lists/${list.id}?search=red`, { cookie: u.cookie });
    expect(found.data.items.map((i: any) => i.keyword)).toEqual(["red shoes"]);
    expect(found.data.items[0].metrics).toEqual({});
    expect(found.data.list.keywords).toBe(3);
    const id = found.data.items[0].id;
    expect((await call("PATCH", `${items}/${id}`, { cookie: u.cookie, body: { notes: "landing page", tags: ["Priority"] } })).data).toMatchObject({ notes: "landing page", tags: ["priority"] });
    expect((await call("POST", `${items}/remove`, { cookie: u.cookie, body: { ids: [id] } })).data).toEqual({ removed: 1 });
    expect((await call("GET", `/keywords/lists/${list.id}`, { cookie: u.cookie })).meta.total).toBe(2);
  });

  it("escapes % and _ in the list search", async () => {
    const u = await signUp();
    const list = (await newList(u.cookie, "Odd")).data;
    await call("POST", `/keywords/lists/${list.id}/items`, { cookie: u.cookie, body: { keywords: ["cotton shirt", "linen shirt"] } });
    expect((await call("GET", `/keywords/lists/${list.id}?search=%25`, { cookie: u.cookie })).data.items).toEqual([]);
    expect((await call("GET", `/keywords/lists/${list.id}?search=_`, { cookie: u.cookie })).data.items).toEqual([]);
    expect((await call("GET", `/keywords/lists/${list.id}?search=shirt`, { cookie: u.cookie })).data.items).toHaveLength(2);
  });

  it("hides one user's lists from another", async () => {
    const a = await signUp();
    const b = await signUp();
    const list = (await newList(a.cookie, "Private")).data;
    await call("POST", `/keywords/lists/${list.id}/items`, { cookie: a.cookie, body: { keywords: ["secret plan"] } });
    const item = (await call("GET", `/keywords/lists/${list.id}`, { cookie: a.cookie })).data.items[0];
    expect((await call("GET", `/keywords/lists/${list.id}`, { cookie: b.cookie })).status).toBe(404);
    expect((await call("PATCH", `/keywords/lists/${list.id}`, { cookie: b.cookie, body: { name: "x" } })).status).toBe(404);
    expect((await call("DELETE", `/keywords/lists/${list.id}`, { cookie: b.cookie })).status).toBe(404);
    expect((await call("POST", `/keywords/lists/${list.id}/items`, { cookie: b.cookie, body: { keywords: ["x"] } })).status).toBe(404);
    expect((await call("POST", `/keywords/lists/${list.id}/items/remove`, { cookie: b.cookie, body: { ids: [item.id] } })).status).toBe(404);
    expect((await call("POST", "/keywords/exports", { cookie: b.cookie, body: { format: "csv", source: { type: "list", listId: list.id } } })).status).toBe(404);
    expect((await call("GET", "/keywords/lists", { cookie: b.cookie })).data).toEqual([]);
    expect((await call("GET", "/keywords/lists")).status).toBe(401);
  });

  it("enforces the plan's number of lists and keywords per list on the server", async () => {
    const u = await signUp();
    expect((await usageOf(u.cookie, "keyword.lists")).limit).toBe(3);
    for (const n of ["a", "b", "c"]) expect((await newList(u.cookie, n)).status).toBe(201);
    const refused = await newList(u.cookie, "d");
    expect(refused.status).toBe(429);
    expect(refused.error).toMatchObject({ code: "limit_exceeded", details: { limit: "keyword.lists", allowed: 3, used: 3 } });

    await setPlanLimit(u.userId, "keyword.list_keywords", 3);
    const list = (await call("GET", "/keywords/lists", { cookie: u.cookie })).data[0];
    const items = `/keywords/lists/${list.id}/items`;
    expect((await call("POST", items, { cookie: u.cookie, body: { keywords: ["one", "two"] } })).status).toBe(200);
    const over = await call("POST", items, { cookie: u.cookie, body: { keywords: ["two", "three", "four"] } });
    expect(over.status).toBe(429);
    expect((await call("GET", `/keywords/lists/${list.id}`, { cookie: u.cookie })).meta.total).toBe(2);
    // A keyword already in the list does not take a place.
    expect((await call("POST", items, { cookie: u.cookie, body: { keywords: ["two", "three"] } })).data).toMatchObject({ added: 1, total: 3 });

    await setPlanLimit(u.userId, "keyword.lists", null);
    expect((await newList(u.cookie, "d")).status).toBe(201);
  });

  it("holds the limits when requests arrive at the same time", async () => {
    const u = await signUp();
    const made = await Promise.all(Array.from({ length: 12 }, (_, i) => newList(u.cookie, `parallel ${i}`)));
    expect(made.filter((r) => r.status === 201)).toHaveLength(3);
    expect(made.filter((r) => r.status === 429)).toHaveLength(9);
    expect((await call("GET", "/keywords/lists", { cookie: u.cookie })).data).toHaveLength(3);

    await setPlanLimit(u.userId, "keyword.list_keywords", 5);
    const list = made.find((r) => r.status === 201)!.data;
    const adds = await Promise.all(Array.from({ length: 8 }, (_, i) => call("POST", `/keywords/lists/${list.id}/items`, { cookie: u.cookie, body: { keywords: [`kw ${i} a`, `kw ${i} b`] } })));
    expect(adds.filter((r) => r.status === 200)).toHaveLength(2);
    expect((await call("GET", `/keywords/lists/${list.id}`, { cookie: u.cookie })).meta.total).toBe(4);

    await setPlanLimit(u.userId, "keyword.saved_filters", 2);
    const view = { category: "all", filters: EMPTY_FILTERS, sort: [{ id: "keyword", desc: true }] };
    const saves = await Promise.all(Array.from({ length: 8 }, (_, i) => call("POST", "/keywords/saved-filters", { cookie: u.cookie, body: { name: `f ${i}`, view } })));
    expect(saves.filter((r) => r.status === 201)).toHaveLength(2);

    // Two requests for the same new name: one wins, the other is told why.
    await setPlanLimit(u.userId, "keyword.lists", null);
    const twins = await Promise.all([newList(u.cookie, "Twin"), newList(u.cookie, "twin")]);
    expect(twins.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it("validates input", async () => {
    const u = await signUp();
    expect((await newList(u.cookie, "  ")).status).toBe(422);
    const list = (await newList(u.cookie, "V")).data;
    expect((await call("POST", `/keywords/lists/${list.id}/items`, { cookie: u.cookie, body: { keywords: [] } })).status).toBe(422);
    expect((await call("POST", `/keywords/lists/${list.id}/items`, { cookie: u.cookie, body: { keywords: ["ok"], country: "ZZ" } })).status).toBe(422);
    expect((await call("GET", "/keywords/lists/not-a-uuid", { cookie: u.cookie })).status).toBe(422);
  });
});

describe("saved filters", () => {
  const view = { category: "questions", filters: { ...EMPTY_FILTERS, include: ["best"], wordsMin: 3 }, sort: [{ id: "keyword", desc: false }] };
  it("saves, lists and deletes a view, per user", async () => {
    const a = await signUp();
    const b = await signUp();
    const saved = await call("POST", "/keywords/saved-filters", { cookie: a.cookie, body: { name: "Question ideas", view } });
    expect(saved.status).toBe(201);
    expect(saved.data.view).toMatchObject({ category: "questions", filters: { include: ["best"], wordsMin: 3, branded: "any" }, sort: [{ id: "keyword", desc: false }] });
    expect((await call("POST", "/keywords/saved-filters", { cookie: a.cookie, body: { name: "question IDEAS", view } })).status).toBe(409);
    expect((await call("GET", "/keywords/saved-filters", { cookie: a.cookie })).data).toHaveLength(1);
    expect((await call("GET", "/keywords/saved-filters", { cookie: b.cookie })).data).toEqual([]);
    expect((await call("DELETE", `/keywords/saved-filters/${saved.data.id}`, { cookie: b.cookie })).status).toBe(404);
    expect((await call("DELETE", `/keywords/saved-filters/${saved.data.id}`, { cookie: a.cookie })).status).toBe(200);
    expect((await call("GET", "/keywords/saved-filters", { cookie: a.cookie })).data).toEqual([]);
  });
  it("rejects an invalid view and enforces the plan limit", async () => {
    const u = await signUp();
    expect((await call("POST", "/keywords/saved-filters", { cookie: u.cookie, body: { name: "Bad", view: { ...view, sort: [{ id: "password", desc: true }] } } })).status).toBe(422);
    expect((await call("POST", "/keywords/saved-filters", { cookie: u.cookie, body: { name: "Bad", view: { ...view, filters: { ...view.filters, intents: ["evil"] } } } })).status).toBe(422);
    await setPlanLimit(u.userId, "keyword.saved_filters", 1);
    expect((await call("POST", "/keywords/saved-filters", { cookie: u.cookie, body: { name: "One", view } })).status).toBe(201);
    expect((await call("POST", "/keywords/saved-filters", { cookie: u.cookie, body: { name: "Two", view } })).error?.code).toBe("limit_exceeded");
  });
});

describe("xlsx writer", () => {
  it("produces a valid package with text as text, numbers as numbers and empty cells for null", () => {
    const files = unzip(buildXlsx("Key/words", ["Keyword", "Volume"], [["=SUM(A1)", 1200], ["a <b> & \"c\"\u0001", null]]));
    expect(Object.keys(files).sort()).toEqual(["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml"]);
    const sheet = files["xl/worksheets/sheet1.xml"];
    expect(sheet).toContain('<c r="A2" t="inlineStr"><is><t xml:space="preserve">=SUM(A1)</t></is></c><c r="B2"><v>1200</v></c>');
    expect(sheet).toContain("a &lt;b&gt; &amp; &quot;c&quot;</t>");
    expect(sheet).not.toContain("<f>");
    expect(sheet).not.toContain('r="B3"');
    expect(files["xl/workbook.xml"]).toContain('name="Key words"');
  });
});

describe("exports", () => {
  const ideasSource = (extra: Record<string, unknown> = {}) => ({ type: "ideas", q: "trail shoes", country: "US", ...extra });
  async function start(cookie: string, format: string, source: Record<string, unknown>) {
    const r = await call("POST", "/keywords/exports", { cookie, body: { format, source } });
    if (r.status === 202) await runExport(r.data.id);
    return r;
  }

  it("builds a CSV in the background with the same rows as the filtered view, safe for spreadsheets", async () => {
    const u = await signUp();
    const dataset = (await call("GET", "/keywords/ideas/dataset?q=trail%20shoes&country=us", { cookie: u.cookie })).data as { keyword: string }[];
    const expected = dataset.map((r) => r.keyword).filter((k) => !k.includes("guide")).sort((a, b) => a.localeCompare(b));
    expect(expected.length).toBeGreaterThan(4);
    expect(expected.length).toBeLessThan(dataset.length);
    const queued = await call("POST", "/keywords/exports", { cookie: u.cookie, body: { format: "csv", source: ideasSource({ view: { category: "all", filters: { ...EMPTY_FILTERS, exclude: ["guide"] }, sort: [{ id: "keyword", desc: false }] } }) } });
    expect(queued.status).toBe(202);
    expect(queued.data).toMatchObject({ status: "queued", format: "csv", rowCount: null });
    expect((await download(u.cookie, queued.data.id)).status).toBe(409);
    await runExport(queued.data.id);
    const ready = (await call("GET", `/keywords/exports/${queued.data.id}`, { cookie: u.cookie })).data;
    expect(ready).toMatchObject({ status: "ready", rowCount: expected.length });
    expect(new Date(ready.expiresAt).getTime() - Date.now()).toBeGreaterThan(23 * 3_600_000);
    const file = await download(u.cookie, queued.data.id);
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toContain("text/csv");
    expect(file.headers.get("content-disposition")).toMatch(/^attachment; filename="trail-shoes-us-keywords-\d{4}-\d\d-\d\d\.csv"$/);
    const lines = file.body.toString("utf8").replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[0]).toBe("Keyword,Country,Intent (estimate),Volume,Global volume,Difficulty,CPC,Competition,Traffic potential,Trend change %,Words,Source,Sample data");
    // Same rows, same order as the filtered and sorted view; a keyword that starts like a formula is neutralised.
    expect(lines.slice(1).map((l) => l.split(",")[0])).toEqual(expected.map((k) => (k.startsWith("=") ? `'${k}` : k)));
    expect(lines.some((l) => l.startsWith("'=cmd(trail shoes)"))).toBe(true);
    // Unknown numbers are empty, never 0.
    expect(lines).toContain("best trail shoes,US,commercial,,,,,,,,3,Live search suggestions,no");
    expect(JSON.stringify(ready)).not.toMatch(/storage|suggestqueries/);
  });

  it("exports only the selected keywords as JSON, with where the data came from", async () => {
    const u = await signUp();
    const r = await start(u.cookie, "json", ideasSource({ keywords: ["best trail shoes", "trail shoes price", "not in results"] }));
    const body = JSON.parse((await download(u.cookie, r.data.id)).body.toString("utf8"));
    expect(body.meta).toMatchObject({ seed: "trail shoes", country: "US", sampleData: false, rows: 2 });
    expect(body.rows.map((x: any) => x.keyword).sort()).toEqual(["best trail shoes", "trail shoes price"]);
    expect(body.rows[0]).toMatchObject({ volume: null, difficulty: null });
  });

  it("exports a list as XLSX with notes and the stored source", async () => {
    const u = await signUp();
    await call("GET", "/keywords/ideas/dataset?q=trail%20shoes&country=us", { cookie: u.cookie });
    const list = (await newList(u.cookie, "Shoe ideas")).data;
    await call("POST", `/keywords/lists/${list.id}/items`, { cookie: u.cookie, body: { seed: "trail shoes", country: "US", keywords: ["best trail shoes"] } });
    const item = (await call("GET", `/keywords/lists/${list.id}`, { cookie: u.cookie })).data.items[0];
    await call("PATCH", `/keywords/lists/${list.id}/items/${item.id}`, { cookie: u.cookie, body: { notes: "=HYPERLINK(1)" } });
    const r = await start(u.cookie, "xlsx", { type: "list", listId: list.id });
    const file = await download(u.cookie, r.data.id);
    expect(file.headers.get("content-disposition")).toContain("shoe-ideas-keywords-");
    const sheet = unzip(file.body)["xl/worksheets/sheet1.xml"];
    expect(sheet).toContain(">best trail shoes</t>");
    expect(sheet).toContain(">=HYPERLINK(1)</t>");
    expect(sheet).toContain(">Live search suggestions</t>");
    expect(sheet).not.toContain("<f>");
  });

  it("labels sample data in the export", async () => {
    const u = await signUp();
    await db().update(schema.providers).set({ enabled: false }).where(eq(schema.providers.identifier, "live-suggest"));
    const r = await start(u.cookie, "json", ideasSource());
    const body = JSON.parse((await download(u.cookie, r.data.id)).body.toString("utf8"));
    expect(body.meta.sampleData).toBe(true);
    expect(body.rows.every((x: any) => x.sampleData === "yes")).toBe(true);
  });

  it("counts exports against the plan and gives the count back when an export fails", async () => {
    const u = await signUp();
    await setPlanLimit(u.userId, "keyword.exports", 2);
    await start(u.cookie, "csv", ideasSource());
    expect((await usageOf(u.cookie, "keyword.exports")).used).toBe(1);

    await db().update(schema.providers).set({ enabled: false }).where(eq(schema.providers.identifier, "mock"));
    stubUpstream("down");
    const failed = await call("POST", "/keywords/exports", { cookie: u.cookie, body: { format: "csv", source: { type: "ideas", q: "other seed", country: "US" } } });
    await expect(runExport(failed.data.id)).rejects.toThrow();
    const row = (await call("GET", `/keywords/exports/${failed.data.id}`, { cookie: u.cookie })).data;
    expect(row.status).toBe("failed");
    expect(row.error).toBeTruthy();
    expect(row.error).not.toMatch(/500|upstream|google/i);
    expect((await usageOf(u.cookie, "keyword.exports")).used).toBe(1);
    expect((await download(u.cookie, failed.data.id)).status).toBe(409);

    stubUpstream();
    await start(u.cookie, "csv", ideasSource());
    const refused = await call("POST", "/keywords/exports", { cookie: u.cookie, body: { format: "csv", source: ideasSource() } });
    expect(refused.status).toBe(429);
    expect(refused.error?.code).toBe("limit_exceeded");
  });

  it("keeps exports private, expires them and deletes the file", async () => {
    const a = await signUp();
    const b = await signUp();
    const r = await start(a.cookie, "csv", ideasSource());
    expect((await call("GET", `/keywords/exports/${r.data.id}`, { cookie: b.cookie })).status).toBe(404);
    expect((await download(b.cookie, r.data.id)).status).toBe(404);
    expect((await call("DELETE", `/keywords/exports/${r.data.id}`, { cookie: b.cookie })).status).toBe(404);
    expect((await call("GET", "/keywords/exports", { cookie: b.cookie })).data).toEqual([]);

    const key = `exports/${r.data.id}.csv`;
    expect(await getFile(key)).not.toBeNull();
    await db().update(schema.exportsTable).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.exportsTable.id, r.data.id));
    expect(await expireDue()).toBe(1);
    expect(await getFile(key)).toBeNull();
    expect((await call("GET", "/keywords/exports", { cookie: a.cookie })).data[0].status).toBe("expired");
    expect((await download(a.cookie, r.data.id)).status).toBe(404);

    const second = await start(a.cookie, "json", ideasSource());
    expect((await call("DELETE", `/keywords/exports/${second.data.id}`, { cookie: a.cookie })).status).toBe(200);
    expect(await getFile(`exports/${second.data.id}.json`)).toBeNull();
  });

  it("uses the retention setting and records the background job", async () => {
    const u = await signUp();
    await db().insert(schema.systemSettings).values({ key: "exports.retention_hours", value: 2 }).onConflictDoUpdate({ target: schema.systemSettings.key, set: { value: 2 } });
    const r = await start(u.cookie, "csv", ideasSource());
    const row = (await call("GET", `/keywords/exports/${r.data.id}`, { cookie: u.cookie })).data;
    const hours = (new Date(row.expiresAt).getTime() - new Date(row.completedAt).getTime()) / 3_600_000;
    expect(hours).toBeCloseTo(2, 3);
    await db().delete(schema.systemSettings).where(eq(schema.systemSettings.key, "exports.retention_hours"));
    const jobs = await db().select().from(schema.backgroundJobs).where(and(eq(schema.backgroundJobs.name, "keywords.export"), eq(schema.backgroundJobs.createdBy, u.userId)));
    expect(jobs).toHaveLength(1);
  });

  it("validates the request", async () => {
    const u = await signUp();
    const post = (body: unknown) => call("POST", "/keywords/exports", { cookie: u.cookie, body });
    expect((await post({ format: "pdf", source: ideasSource() })).status).toBe(422);
    expect((await post({ format: "csv", source: { type: "ideas", q: "x", country: "ZZ" } })).status).toBe(422);
    expect((await post({ format: "csv", source: { type: "list", listId: "nope" } })).status).toBe(422);
    expect((await post({ format: "csv", source: ideasSource({ view: { category: "all", filters: EMPTY_FILTERS, sort: [{ id: "secret", desc: true }] } }) })).status).toBe(422);
    expect((await call("POST", "/keywords/exports", { body: { format: "csv", source: ideasSource() } })).status).toBe(401);
    expect((await usageOf(u.cookie, "keyword.exports")).used).toBe(0);
  });
});
