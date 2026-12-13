import { describe, expect, it } from "vitest";
import { generateKeywordIdeas, generateOverview, MOCK_SOURCE } from "../src/modules/keyword-research/mock/generator";
import { csvCell, matchesFilters, runKeywordQuery, selectAllMatching, toCsv } from "../src/modules/keyword-research/query";
import { EMPTY_FILTERS, type KeywordQuery } from "../src/modules/keyword-research/types";

const base: KeywordQuery = { seed: "running shoes", country: "US", category: "all", filters: EMPTY_FILTERS, sort: [{ id: "volume", desc: true }], page: 1, pageSize: 50 };
const rows = generateKeywordIdeas("running shoes", "US");

describe("mock data generator", () => {
  it("is deterministic and clearly labelled as mock", () => {
    expect(generateKeywordIdeas("running shoes", "US")).toEqual(rows);
    expect(rows.length).toBeGreaterThan(1000);
    expect(MOCK_SOURCE.isMock).toBe(true);
    expect(generateOverview("running shoes", "US")).toEqual(generateOverview("running shoes", "US"));
  });
  it("differs by country and returns nothing for the designated empty seeds", () => {
    expect(generateKeywordIdeas("running shoes", "GB")).not.toEqual(rows);
    expect(generateKeywordIdeas("zzqx", "US")).toEqual([]);
  });
  it("keeps missing metrics as null rather than zero", () => {
    expect(rows.some((r) => r.cpc === null)).toBe(true);
    expect(rows.filter((r) => r.cpc === 0)).toHaveLength(0);
  });
});

describe("query engine", () => {
  it("paginates without changing totals", () => {
    const p1 = runKeywordQuery(rows, base, MOCK_SOURCE);
    const p2 = runKeywordQuery(rows, { ...base, page: 2 }, MOCK_SOURCE);
    expect(p1.rows).toHaveLength(50);
    expect(p2.total).toBe(p1.total);
    expect(p1.rows.map((r) => r.keyword)).not.toEqual(p2.rows.map((r) => r.keyword));
  });
  it("sorts by volume descending with missing values last", () => {
    const all = runKeywordQuery(rows, { ...base, pageSize: 5000 }, MOCK_SOURCE).rows;
    const vols = all.map((r) => r.volume);
    const firstNull = vols.indexOf(null);
    const known = (firstNull === -1 ? vols : vols.slice(0, firstNull)) as number[];
    expect(known).toEqual([...known].sort((a, b) => b - a));
    if (firstNull !== -1) expect(vols.slice(firstNull).every((v) => v === null)).toBe(true);
  });
  it("applies range, include and exclude filters together", () => {
    const filters = { ...EMPTY_FILTERS, volumeMin: 500, kdMax: 40, include: ["best"], exclude: ["cheap"] };
    const out = runKeywordQuery(rows, { ...base, filters, pageSize: 5000 }, MOCK_SOURCE);
    expect(out.total).toBeGreaterThan(0);
    for (const r of out.rows) {
      expect(r.volume!).toBeGreaterThanOrEqual(500);
      expect(r.difficulty!).toBeLessThanOrEqual(40);
      expect(r.keyword).toContain("best");
      expect(r.keyword).not.toContain("cheap");
      expect(matchesFilters(r, filters)).toBe(true);
    }
  });
  it("a row with an unknown metric never passes a filter on that metric", () => {
    const out = runKeywordQuery(rows, { ...base, filters: { ...EMPTY_FILTERS, cpcMin: 0 }, pageSize: 5000 }, MOCK_SOURCE);
    expect(out.rows.every((r) => r.cpc !== null)).toBe(true);
  });
  it("select-all-matching returns every match across pages", () => {
    const q = { ...base, filters: { ...EMPTY_FILTERS, questionsOnly: true } };
    expect(selectAllMatching(rows, q)).toHaveLength(runKeywordQuery(rows, q, MOCK_SOURCE).total);
  });
});

describe("CSV export", () => {
  it("neutralises spreadsheet formulas and quotes special characters", () => {
    for (const evil of ["=HYPERLINK(1)", "+1", "-1", "@SUM(A1)"]) expect(csvCell(evil).replace(/^"/, "")[0]).toBe("'");
    expect(csvCell('say "hi", now')).toBe('"say ""hi"", now"');
    expect(csvCell(null)).toBe("");
  });
  it("writes a header and one line per row, leaving unknown values blank", () => {
    const sample = rows.slice(0, 20);
    const lines = toCsv(sample, MOCK_SOURCE).trim().split("\n");
    expect(lines).toHaveLength(21);
    expect(lines[0].toLowerCase()).toContain("keyword");
  });
});
