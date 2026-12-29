import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checkSolvedProof, type LeaderRead, solvedProof, type SolvedRule } from "./index.ts";

const rule: SolvedRule = { within: 0.05, weeks: 4 };
const crossings = { id: "crossings", direction: "lower" } as const;
const fill = { id: "fill", direction: "higher" } as const;
/** This function gives one read a week of a leader, from the week `from` on. */
const weekly = (leader: string, from: number, count: number): LeaderRead[] =>
  Array.from({ length: count }, (_, i) => ({ leader, date: new Date(Date.UTC(2026, 0, 1 + 7 * (from + i))).toISOString().slice(0, 10) }));

describe("solvedProof by a bound", () => {
  it("gives the proof when the best result is within the distance of the bound, for each direction", () => {
    expect(solvedProof({ bound: { spec: crossings, best: 12.04, bound: 12 } }, rule)).toEqual({ kind: "bound", measure: "crossings", best: 12.04, bound: 12, within: 0.05 });
    expect(solvedProof({ bound: { spec: fill, best: 0.97, bound: 1 } }, rule)).toMatchObject({ kind: "bound", best: 0.97, bound: 1 });
    expect(solvedProof({ bound: { spec: crossings, best: 12.06, bound: 12 } }, rule)).toBeUndefined();
    expect(solvedProof({ bound: { spec: fill, best: 0.94, bound: 1 } }, rule)).toBeUndefined();
  });

  it("reads a distance as a share of the larger value", () => {
    const proof = solvedProof({ bound: { spec: crossings, best: 205, bound: 200 } }, { within: { rel: 0.03 }, weeks: 4 });
    expect(proof).toMatchObject({ kind: "bound", within: 6.1499999999999995 });
    expect(solvedProof({ bound: { spec: crossings, best: 210, bound: 200 } }, { within: { rel: 0.03 }, weeks: 4 })).toBeUndefined();
  });

  it("throws when the best result is better than the bound, because the bound is not proven", () => {
    expect(() => solvedProof({ bound: { spec: crossings, best: 11.98, bound: 12 } }, rule)).toThrow(/is better than its bound 12, so the bound is not proven/);
    expect(() => solvedProof({ bound: { spec: fill, best: 1.2, bound: 1 } }, rule)).toThrow(RangeError);
  });

  it("comes before the proof by weeks, and falls back to it", () => {
    const reads = weekly("rows", 0, 6);
    expect(solvedProof({ bound: { spec: crossings, best: 12, bound: 12 }, reads }, rule)?.kind).toBe("bound");
    expect(solvedProof({ bound: { spec: crossings, best: 20, bound: 12 }, reads }, rule)?.kind).toBe("weeks");
  });
});

describe("solvedProof by weeks", () => {
  it("counts the full weeks of the newest leader", () => {
    expect(solvedProof({ reads: weekly("rows", 0, 5) }, rule)).toEqual({ kind: "weeks", leader: "rows", weeks: 4, since: "2026-01-01", until: "2026-01-29" });
    expect(solvedProof({ reads: weekly("rows", 0, 4) }, rule)).toBeUndefined();
    expect(solvedProof({ reads: [] }, rule)).toBeUndefined();
    expect(solvedProof({}, rule)).toBeUndefined();
  });

  it("starts the count again after another leader, and at a day with two leaders", () => {
    expect(solvedProof({ reads: [...weekly("rows", 0, 5), ...weekly("bands", 5, 1)] }, rule)).toBeUndefined();
    expect(solvedProof({ reads: [...weekly("rows", 0, 3), ...weekly("bands", 3, 1), ...weekly("rows", 4, 5)] }, rule)).toMatchObject({ leader: "rows", weeks: 4, since: "2026-01-29" });
    expect(solvedProof({ reads: [...weekly("rows", 0, 8), ...weekly("bands", 4, 1)] }, rule)).toBeUndefined();
    expect(solvedProof({ reads: [...weekly("rows", 0, 8), ...weekly("bands", 7, 1)] }, rule)).toBeUndefined();
  });

  it("ends the count at a time with no read", () => {
    const hole = [...weekly("rows", 0, 3), ...weekly("rows", 6, 3)];
    expect(solvedProof({ reads: hole }, rule)).toBeUndefined();
    expect(solvedProof({ reads: hole }, { ...rule, maxGapDays: 28 })).toMatchObject({ weeks: 8 });
  });

  it("does not depend on the order of the reads, and its proof passes the check", async () => {
    const read = fc.record({ week: fc.integer({ min: 0, max: 12 }), leader: fc.constantFrom("rows", "bands") });
    await fc.assert(
      fc.property(fc.array(read, { maxLength: 14 }), fc.integer({ min: 1, max: 5 }), (rows, weeks) => {
        const reads = rows.flatMap((r) => weekly(r.leader, r.week, 1));
        const proof = solvedProof({ reads }, { within: 0, weeks });
        expect(solvedProof({ reads: [...reads].reverse() }, { within: 0, weeks })).toEqual(proof);
        if (proof === undefined) return;
        expect(checkSolvedProof(proof)).toEqual([]);
        if (proof.kind !== "weeks") throw new Error("The proof has no bound.");
        expect(proof.weeks).toBeGreaterThanOrEqual(weeks);
        for (const r of reads) if (r.date >= proof.since) expect(r.leader).toBe(proof.leader);
      }),
    );
  });

  it("throws a RangeError for a bad rule, a bad value and a bad date", () => {
    for (const bad of [{ ...rule, weeks: 0 }, { ...rule, weeks: 1.5 }, { ...rule, maxGapDays: 0 }, { ...rule, within: -1 }, { ...rule, within: { rel: NaN } }]) expect(() => solvedProof({}, bad)).toThrow(RangeError);
    expect(() => solvedProof({ bound: { spec: crossings, best: NaN, bound: 1 } }, rule)).toThrow(RangeError);
    for (const date of ["2026-1-1", "2026-02-30", "today", ""]) expect(() => solvedProof({ reads: [{ date, leader: "rows" }] }, rule)).toThrow(/has no date YYYY-MM-DD/);
  });
});

describe("checkSolvedProof", () => {
  const bound = { kind: "bound", measure: "crossings", best: 12.04, bound: 12, within: 0.05 };
  const weeks = { kind: "weeks", leader: "rows", weeks: 4, since: "2026-01-01", until: "2026-01-29" };

  it("accepts the two kinds after a trip through JSON", () => {
    for (const proof of [bound, weeks]) expect(checkSolvedProof(JSON.parse(JSON.stringify(proof)))).toEqual([]);
  });

  it("names each fault", () => {
    expect(checkSolvedProof(null)).toEqual(["solved is not an object"]);
    expect(checkSolvedProof({ kind: "guess" })).toEqual(['solved.kind is "guess". It must be "bound" or "weeks"']);
    expect(checkSolvedProof({ ...bound, best: 13 })).toEqual(["solved.best is not within solved.within of solved.bound"]);
    expect(checkSolvedProof({ ...bound, within: 0 })).toEqual(["solved.within is not above 0"]);
    expect(checkSolvedProof({ ...bound, bound: null, note: "x", measure: "" })).toEqual(["solved has the unknown field note", "solved.measure is not a text", "solved.bound is not a finite number"]);
    expect(checkSolvedProof({ ...weeks, weeks: 5 })).toEqual(["solved.weeks is not the count of full weeks from solved.since to solved.until"]);
    expect(checkSolvedProof({ ...weeks, weeks: 0, since: "x" })).toEqual(["solved.since is not a date YYYY-MM-DD", "solved.weeks is not a whole number of 1 or more"]);
  });
});
