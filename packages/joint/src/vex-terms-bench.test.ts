import { readFileSync } from "node:fs";
import { type LayoutRecord, type MeasureSurvey, surveyEntries } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import { VEX_COST_RULE, vexCostMarkdown, vexCostRead } from "./vex-terms-bench.ts";

const registry = surveyEntries(JSON.parse(readFileSync(new URL("../../../docs/measure-survey.json", import.meta.url), "utf8")) as MeasureSurvey);
const record = (input: string, i: number): LayoutRecord => ({ input, strategy: `s${i}`, measures: { "joint.fill": 0.5 + i / 100, "route.crossings.pairs": i, "route.turn.mean": 2 }, hard: {} }) as unknown as LayoutRecord;
const records = [...Array.from({ length: 4 }, (_, i) => record("a/s1", i)), ...Array.from({ length: 8 }, (_, i) => record("b/s1", i)), { ...record("b/s1", 9), skipped: "no layout" }];

/** This function gives a clock where each read is `step` milliseconds after the read before it. */
function clock(step: number): () => number {
  let t = 0;
  return () => (t += step);
}

describe("vexCostRead", () => {
  it("gives the time of each record, and passes a read under the limit", () => {
    const read = vexCostRead(records, { registry, rounds: 6, targetMs: 0.02, warmMs: 0.02, now: clock(0.02) });
    expect(read.rows.map((r) => [r.input, r.records])).toEqual([["b/s1", 8], ["a/s1", 4]]);
    for (const r of read.rows) expect(r.vex).toBeCloseTo(r.aa, 12);
    expect(read.verdict.outcome).toBe("within");
    expect(vexCostMarkdown(read)).toContain("| `b/s1` | 8 |");
  });

  it("refuses a time over the limit", () => {
    const slow = VEX_COST_RULE.limit * 100;
    expect(vexCostRead(records, { registry, rounds: 6, targetMs: slow, warmMs: slow, now: clock(slow) }).verdict.outcome).toBe("beyond");
  });

  it("throws with no layout", () => {
    expect(() => vexCostRead([], { registry, rounds: 6 })).toThrow(/no record has a layout/);
  });
});
