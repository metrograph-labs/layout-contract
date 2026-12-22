import { describe, expect, it } from "vitest";
import { fitCostModel, inputTimes, parseLogLine, parseLogText, predictRow, type CostRow } from "./fit-cost.ts";
import { parseCostModel } from "./plan.ts";

const COUNTS = { plain: 10, lanes: 2, lanePasses: 5 };

describe("the lines of a shard log", () => {
  it("read a line of the bench with the prefix of the CI", () => {
    expect(parseLogLine("run (1)\tbench\t2026-12-01T00:00:00.0Z joint-v2/a.b/s1: 300 records, 4 skipped, 1234 ms")).toEqual({ input: "joint-v2/a.b/s1", records: 300, skipped: 4, ms: 1234 });
  });

  it("read the unit, the pairs and the lane passes of a line of the sweep", () => {
    expect(parseLogLine("joint-v2/a/s1#3: 20 records, 0 skipped, 99 ms, 40 pairs, 12 lane passes")).toEqual({ input: "joint-v2/a/s1", unit: "#3", records: 20, skipped: 0, ms: 99, pairs: 40, passes: 12 });
  });

  it("read a time with a decimal part, and give nothing for another line", () => {
    expect(parseLogLine("x/s1: 1 records, 0 skipped, 12.5 ms")?.ms).toBe(12.5);
    expect(parseLogLine("x/s1: 1 records, 0 skipped, 12 ms and more")).toBeUndefined();
    expect(parseLogLine("the shard is done")).toBeUndefined();
    expect(parseLogText("a\nx/s1: 1 records, 0 skipped, 12 ms\n\nx/s2: 1 records, 0 skipped, 13 ms").map((l) => l.input)).toEqual(["x/s1", "x/s2"]);
  });
});

describe("the times of the inputs of a run", () => {
  it("give a line of the bench the plain pairs, and the lane passes when it has the lane pairs", () => {
    const lines = parseLogText(["a/s1: 10 records, 0 skipped, 100 ms", "a/s2: 12 records, 0 skipped, 200 ms"].join("\n"));
    expect([...inputTimes(lines, COUNTS)]).toEqual([
      ["a/s1", { ms: 100, pairs: 10, passes: 0 }],
      ["a/s2", { ms: 200, pairs: 10, passes: 5 }],
    ]);
  });

  it("add the units of one input of the sweep", () => {
    const lines = parseLogText(["a/s1#1: 3 records, 0 skipped, 100 ms, 4 pairs, 1 lane passes", "a/s1#2: 3 records, 0 skipped, 50 ms, 6 pairs, 2 lane passes"].join("\n"));
    expect([...inputTimes(lines, COUNTS)]).toEqual([["a/s1", { ms: 150, pairs: 10, passes: 3 }]]);
  });

  it("refuse an input with two times, a count of records that does not fit, and a unit with no pairs", () => {
    const twice = parseLogText(["a/s1: 10 records, 0 skipped, 100 ms", "a/s1: 10 records, 0 skipped, 100 ms"].join("\n"));
    expect(() => inputTimes(twice, COUNTS)).toThrow(/two times/);
    expect(() => inputTimes(parseLogText("a/s1: 11 records, 0 skipped, 100 ms"), COUNTS)).toThrow(/has 11 records/);
    expect(() => inputTimes([{ input: "a/s1", unit: "#1", records: 1, skipped: 0, ms: 1 }], COUNTS)).toThrow(/no count of pairs/);
  });
});

const PAIR = [2, 0.4, 0.2];
const LANE = [1, 0.1, 0.05];

/** This function makes rows with the exact times of the model PAIR and LANE, times a margin that depends on the seed. */
function rows(passes: (k: number) => number): CostRow[] {
  const out: CostRow[] = [];
  for (let k = 0; k < 24; k++) {
    const boxes = 10 + 13 * k;
    const edges = 5 + 7 * ((k * 5) % 9);
    const spec = `joint-v2/spec${k % 6}`;
    const base = { id: `${spec}/s${k}`, boxes, edges, ms: 0, pairs: 10 + (k % 4), passes: passes(k) };
    out.push({ ...base, ms: predictRow(PAIR, LANE, { ...base }) * (1 + (k % 3) / 10) });
  }
  return out;
}

describe("the fit of the cost model", () => {
  it("finds the pair term of times with no lane passes, and the margin of each spec", () => {
    const data = rows(() => 0);
    const { model, mode, inputs, specs } = fitCostModel({ rows: data, corpus: "joint-v2", run: 7, commit: "abc" });
    expect(mode).toBe("pair");
    expect(inputs).toBe(24);
    expect(specs).toBe(6);
    expect(model).toMatchObject({ corpus: "joint-v2", run: 7, commit: "abc", pairRun: 7, quantile: 0.9, pairs: 10, lanePasses: 0, lane: { base: 0, square: 0, cross: 0 } });
    // The times have a spread of 1, 1.1 and 1.2 around the model, so the pair term is the model of the spread 1.1 and the margins fill the rest.
    const spread = model.fit.base / PAIR[0]!;
    expect(spread).toBeGreaterThan(1);
    expect(spread).toBeLessThan(1.2);
    expect(model.default).toBeGreaterThan(0.9);
    expect(model.default).toBeLessThan(1.2);
    expect(Object.keys(model.specs)).toEqual(["joint-v2/spec0", "joint-v2/spec1", "joint-v2/spec2", "joint-v2/spec3", "joint-v2/spec4", "joint-v2/spec5"]);
    // The file of the model must be readable again.
    expect(parseCostModel(JSON.stringify(model))).toEqual(model);
  });

  it("finds both terms when the ratio of passes to pairs changes between the inputs", () => {
    const data = rows((k) => (k % 5) * 6);
    const { model, mode } = fitCostModel({ rows: data, corpus: "joint-v2", run: 3, commit: "abc" });
    expect(mode).toBe("all");
    expect(model.lanePasses).toBe(0);
    expect(model.lane.base).toBeGreaterThan(0);
    expect(model.fit.base).toBeGreaterThan(0);
  });

  it("holds the margin of a spec at the quantile of its ratios", () => {
    const data = rows(() => 0).map((r, k) => ({ ...r, ms: r.ms * (k % 2 === 0 ? 1 : 2) }));
    const { model } = fitCostModel({ rows: data, corpus: "joint-v2", run: 1, commit: "c", quantile: 0.5 });
    expect(model.quantile).toBe(0.5);
    for (const margin of Object.values(model.specs)) expect(margin).toBeGreaterThan(0);
  });

  it("fits the lane term alone from the old model when each input has the same ratio, and keeps the run of the pair term", () => {
    const before = parseCostModel(JSON.stringify({ ...fitCostModel({ rows: rows(() => 0), corpus: "joint-v2", run: 7, commit: "abc" }).model }));
    const data = rows(() => 20).map((r) => ({ ...r, pairs: 10 }));
    const result = fitCostModel({ rows: data, corpus: "joint-v2", run: 9, commit: "def", before });
    expect(result.mode).toBe("lane");
    expect(result.model.pairRun).toBe(7);
    expect(result.model.run).toBe(9);
    expect(result.model.fit).toEqual(before.fit);
    expect(result.r2.map((r) => r.name)).toEqual(["old", "new"]);
  });

  it("refuses a fit with no rows, with no old model for a lane term, and with lane passes for a pair term", () => {
    expect(() => fitCostModel({ rows: [], corpus: "c", run: 1, commit: "c" })).toThrow(/at least one row/);
    const same = rows(() => 20).map((r) => ({ ...r, pairs: 10 }));
    expect(() => fitCostModel({ rows: same, corpus: "c", run: 1, commit: "c" })).toThrow(/no old model/);
    expect(() => fitCostModel({ rows: rows((k) => k), corpus: "c", run: 1, commit: "c", terms: "pair" })).toThrow(/needs the lane term/);
    expect(() => fitCostModel({ rows: rows(() => 0), corpus: "c", run: 1, commit: "c", terms: "lane", before: parseCostModel(JSON.stringify(fitCostModel({ rows: rows(() => 0), corpus: "c", run: 1, commit: "c" }).model)) })).toThrow(/no lane passes/);
  });
});
