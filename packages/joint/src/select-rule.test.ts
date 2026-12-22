import { readFileSync } from "node:fs";
import { checkSelectTable, SELECT_TABLE, type SelectNode } from "@mark1russell7/packing";
import { describe, expect, it } from "vitest";
import { jointCorpus, SET_V2 } from "./corpus.ts";
import { PACK_ENTRIES, runInput } from "./runner.ts";
import { HELD_OUT_SEEDS, learnSelectRule, learnSelectTable, pickOfTable, SELECT_OUTCOMES_SCHEMA, SELECT_RULE_MEMBERS, selectOutcome, selectValue, TRAIN_SEEDS, type SelectOutcome, type SelectOutcomes } from "./select-rule.ts";

const data = (name: string): unknown => JSON.parse(readFileSync(new URL(`../data/${name}`, import.meta.url), "utf8"));

/** This function gives one row with the scores of the two members: `rows` first, then `maxrects-bl`. */
const rowOf = (spec: string, seed: number, count: number, scores: readonly [number, number], features: Partial<SelectOutcome["features"]> = {}): SelectOutcome => ({
  input: `${spec}/s${seed}`,
  spec,
  seed,
  stress: false,
  features: { count, fixed: false, rect: true, spread: 0.2, ...features },
  routers: ["corners"],
  members: scores.map((score) => ({ miss: score === 0 ? 1 : 0, score })),
});

/** The rows of 20 specs with 10 to 200 boxes: `maxrects-bl` wins below 100 boxes, and `rows` wins from 100 boxes. */
const split = (seeds: readonly number[]): SelectOutcome[] => Array.from({ length: 20 }, (_, i) => seeds.map((seed) => rowOf(`spec${i}`, seed, 10 * (i + 1), i < 9 ? [0.5, 0.7] : [0.7, 0.5]))).flat();

/** This function gives the count of the tests on the longest path of a table. */
const depthOf = (node: SelectNode): number => ("leaf" in node ? 0 : 1 + Math.max(depthOf(node.yes), depthOf(node.no)));

describe("learnSelectTable", () => {
  it("finds the threshold of the box count that splits the winners", () => {
    const rows = split([1, 2, 3]);
    const table = learnSelectTable(rows);
    expect(table).toEqual({ feature: "count", below: 95, yes: { leaf: 0, pick: 1 }, no: { leaf: 1, pick: 0 } });
    expect(() => checkSelectTable(table, SELECT_RULE_MEMBERS.length)).not.toThrow();
    expect(selectValue(rows, (r) => pickOfTable(r, table)).score).toBeCloseTo(0.7, 12);
  });

  it("finds a split on a true or false feature", () => {
    const rows = Array.from({ length: 12 }, (_, i) => rowOf(`spec${i}`, 1, 50, i % 2 === 0 ? [0.6, 0.4] : [0.4, 0.6], { fixed: i % 2 === 0 }));
    expect(learnSelectTable(rows)).toEqual({ feature: "fixed", yes: { leaf: 0, pick: 0 }, no: { leaf: 1, pick: 1 } });
  });

  it("makes no threshold between two values that differ only by a rounding error", () => {
    const rows = Array.from({ length: 20 }, (_, i) => rowOf(`spec${i}`, 1, 50, i % 2 === 0 ? [0.6, 0.4] : [0.4, 0.6], { spread: i % 2 === 0 ? 0 : 5e-15 }));
    expect(learnSelectTable(rows)).toEqual({ leaf: 0, pick: 0 });
  });

  it("gives one leaf with the first member when the two members are equal", () => {
    expect(learnSelectTable(split([1]).map((r) => ({ ...r, members: [r.members[0]!, r.members[0]!] })))).toEqual({ leaf: 0, pick: 0 });
  });

  it("makes no leaf with fewer specs than minSpecs, and the seeds of a spec count one time", () => {
    // Only 2 specs, each with 3 seeds, are better with maxrects-bl.
    const rows = Array.from({ length: 20 }, (_, i) => [1, 2, 3].map((seed) => rowOf(`spec${i}`, seed, 10 * (i + 1), i < 2 ? [0.1, 0.9] : [0.7, 0.68]))).flat();
    expect(learnSelectTable(rows, { minSpecs: 2 })).toMatchObject({ feature: "count", below: 25 });
    const table = learnSelectTable(rows);
    if ("below" in table) expect(rows.filter((r) => r.features.count < table.below).length / 3).toBeGreaterThanOrEqual(5);
    expect(table).not.toMatchObject({ below: 25 });
  });

  it("makes no test for a gain below minGain, and no path longer than the depth", () => {
    const rows = split([1, 2]);
    expect(learnSelectTable(rows, { minGain: 0.5 })).toEqual({ leaf: 0, pick: 0 });
    // The winner changes at each 5 specs, so the best table needs more than one test.
    const bands = Array.from({ length: 20 }, (_, i) => rowOf(`spec${i}`, 1, 10 * (i + 1), Math.floor(i / 5) % 2 === 0 ? [0.8, 0.2] : [0.2, 0.8]));
    expect(depthOf(learnSelectTable(bands, { depth: 1 }))).toBe(1);
    const full = learnSelectTable(bands);
    expect(depthOf(full)).toBeLessThanOrEqual(3);
    expect(selectValue(bands, (r) => pickOfTable(r, full)).score).toBeCloseTo(0.8, 12);
    expect(learnSelectTable(bands, { depth: 0 })).toEqual({ leaf: 0, pick: 0 });
  });
});

describe("learnSelectRule", () => {
  const outcomes = (rows: readonly SelectOutcome[]): SelectOutcomes => ({ schema: SELECT_OUTCOMES_SCHEMA, corpus: "test", versions: {}, rows });
  const rowsOnly: SelectNode = { leaf: 0, pick: 0 };

  it("gives the verdict from the held-out seeds only", () => {
    const train = split(TRAIN_SEEDS);
    const same = learnSelectRule(outcomes([...train, ...split(HELD_OUT_SEEDS)]), rowsOnly);
    expect(same.verdict).toBe("better");
    expect(same.heldOut.gain.mean).toBeCloseTo(0.09, 12);
    // On these held-out seeds, the winners change their places.
    const turned = split(HELD_OUT_SEEDS).map((r) => ({ ...r, members: r.members.toReversed() }));
    expect(learnSelectRule(outcomes([...train, ...turned]), rowsOnly).verdict).toBe("worse");
    // The two members are equal on the held-out seeds, so the rule gives no gain.
    const flat = split(HELD_OUT_SEEDS).map((r) => ({ ...r, members: [r.members[0]!, r.members[0]!] }));
    expect(learnSelectRule(outcomes([...train, ...flat]), rowsOnly).verdict).toBe("open");
  });

  it("is worse when it has more misses in the stress cell", () => {
    const stress = split(HELD_OUT_SEEDS).map((r) => ({ ...r, input: `stress/${r.input}`, stress: true, members: [{ miss: 0, score: 0.6 }, { miss: 1, score: 0 }] }));
    const rule = learnSelectRule(outcomes([...split(TRAIN_SEEDS), ...split(HELD_OUT_SEEDS), ...stress]), rowsOnly);
    expect(rule.heldOut.gain.lo).toBeGreaterThan(0);
    expect(rule.verdict).toBe("worse");
  });

  it("refuses outcomes with no held-out seed", () => {
    expect(() => learnSelectRule(outcomes(split(TRAIN_SEEDS)), rowsOnly)).toThrow(RangeError);
  });
});

describe("selectOutcome", () => {
  it("reads the two members and the features from the joint records of one input", () => {
    const { manifest, inputs } = jointCorpus(SET_V2, { seeds: [1] });
    const i = inputs.findIndex((x) => x.boxes.length === 10);
    const input = inputs[i]!;
    const routers = ["corners"];
    const packs = PACK_ENTRIES.filter((e) => SELECT_RULE_MEMBERS.includes(e.id));
    const records = runInput(input, manifest.inputs[i]!.cell as unknown as Readonly<Record<string, unknown>>, { packs, routers, repeat: 1, freeRoutes: true, corpus: SET_V2 });
    const about = { id: input.id, seed: 1, spec: "spec", kind: "", cell: {} };
    const row = selectOutcome(input, about, records, routers);
    expect(row).toMatchObject({ input: input.id, spec: "spec", seed: 1, stress: false, routers, features: { count: 10 } });
    expect(row.members).toHaveLength(2);
    // One member at least is on the floor of the input.
    expect(Math.min(...row.members.map((m) => m.miss))).toBe(0);
    for (const m of row.members) expect(m.miss === 1 ? m.score === 0 : m.score > 0 && m.score <= 1).toBe(true);
    // The row of the committed file comes from the same run.
    const file = data("select-outcomes.json") as SelectOutcomes;
    expect(file.rows.find((r) => r.input === input.id)?.features).toEqual(row.features);
    expect(selectOutcome(input, about, [], routers).members).toEqual([{ miss: 1, score: 0 }, { miss: 1, score: 0 }]);
  });
});

describe("the committed rule", () => {
  it("comes from the committed outcomes and the current table of packing", () => {
    const outcomes = data("select-outcomes.json") as SelectOutcomes;
    expect(new Set(outcomes.rows.map((r) => r.seed))).toEqual(new Set([...TRAIN_SEEDS, ...HELD_OUT_SEEDS]));
    const rule = learnSelectRule(outcomes, SELECT_TABLE);
    expect(data("select-rule.json")).toEqual(JSON.parse(JSON.stringify(rule)));
    expect(() => checkSelectTable(rule.table, SELECT_RULE_MEMBERS.length)).not.toThrow();
  });
});
