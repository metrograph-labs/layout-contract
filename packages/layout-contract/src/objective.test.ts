import * as fc from "fast-check";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkRegistry, MEASURE_REGISTRY, measureEntry, type MeasureEntry, measureKey } from "./measure-registry.ts";
import { surveyEntries, type MeasureSurvey } from "./measure-survey.ts";
import { candidateOfRecord, OBJECTIVE_SCHEMA, objectiveProblems, rankByObjective, type Objective, type ObjectiveCandidate, type ObjectiveTier } from "./objective.ts";

const SEED = 660;
const entry = (id: string, direction: "lower" | "higher", min: number, max: number, half?: number): MeasureEntry =>
  measureEntry({ id, unit: "u", direction, min, max }, { source: "pkg", ...(half === undefined ? {} : { normalize: { kind: "scale" as const, half, reason: "test" } }) });
const REGISTRY: readonly MeasureEntry[] = [entry("fill", "higher", 0, 1), entry("gap", "lower", 0, Infinity), entry("length", "lower", 0, Infinity, 10), ...MEASURE_REGISTRY];
const objective = (...tiers: ObjectiveTier[]): Objective => ({ schema: OBJECTIVE_SCHEMA, id: "test", tiers });
const one = (measure: string, more: Partial<ObjectiveTier["terms"][number]> = {}, tolerance?: number): ObjectiveTier => ({ terms: [{ measure, ...more }], ...(tolerance === undefined ? {} : { tolerance }) });
const order = (c: readonly ObjectiveCandidate[], o: Objective): number[] => rankByObjective(c, o, REGISTRY).map((r) => r.index);
const c = (measures: Record<string, number>, hard = 0): ObjectiveCandidate => ({ measures, hard });

describe("rankByObjective", () => {
  it("follows the direction of each measure", () => {
    expect(order([c({ fill: 0.4 }), c({ fill: 0.9 })], objective(one("fill")))).toEqual([1, 0]);
    expect(order([c({ gap: 4 }), c({ gap: 9 })], objective(one("gap")))).toEqual([0, 1]);
  });

  it("puts a lower count of hard breaks before each tier", () => {
    expect(order([c({ fill: 1 }, 1), c({ fill: 0.1 }), c({ fill: 1 }, 2)], objective(one("fill")))).toEqual([1, 0, 2]);
  });

  it("asks the next tier only for the layouts in one band of the tolerance", () => {
    const list = [c({ fill: 0.88, gap: 5 }), c({ fill: 0.9, gap: 9 }), c({ fill: 0.5, gap: 0 })];
    expect(order(list, objective(one("fill", {}, 0.05), one("gap")))).toEqual([0, 1, 2]);
    expect(order(list, objective(one("fill"), one("gap")))).toEqual([1, 0, 2]);
  });

  it("ranks by the distance to a target, on the two sides of it", () => {
    const list = [c({ gap: 0 }), c({ gap: 30 }), c({ gap: 22 }), c({ gap: Infinity })];
    const ranks = rankByObjective(list, objective(one("gap", { target: 24 })), REGISTRY);
    expect(ranks.map((r) => r.index)).toEqual([2, 1, 0, 3]);
    expect(ranks[2]!.losses).toEqual([0.5]);
    expect(ranks[3]!.losses).toEqual([1]);
  });

  it("weighs the terms of one tier", () => {
    const list = [c({ fill: 0.9, length: 30 }), c({ fill: 0.5, length: 0 })];
    const at = (weight: number): number[] => order(list, objective({ terms: [{ measure: "fill", weight }, { measure: "length" }] }));
    expect(at(1)).toEqual([1, 0]);
    expect(at(9)).toEqual([0, 1]);
  });

  it("does not let a good term pay for the worst term with the combine worst", () => {
    const list = [c({ fill: 1, length: 30 }), c({ fill: 0.5, length: 10 })];
    const terms = [{ measure: "fill", weight: 2 }, { measure: "length", weight: 2 }];
    // The losses are 0 and 0.75 for the first layout, and 0.5 and 0.5 for the second layout.
    expect(order(list, objective({ terms }))).toEqual([0, 1]);
    expect(order(list, objective({ terms, combine: "mean" }))).toEqual([0, 1]);
    expect(order(list, objective({ terms, combine: "worst" }))).toEqual([1, 0]);
    const ranks = rankByObjective(list, objective({ terms, combine: "worst" }), REGISTRY);
    expect(ranks[0]!.losses[0]).toBeCloseTo(0.5, 12);
    expect(ranks[1]!.losses[0]).toBeCloseTo((0.75 + 0.00375) / 1.01, 12);
  });

  it("uses the mean only between layouts with equal worst terms, and the weight sets how much a term counts", () => {
    const list = [c({ fill: 0.5, length: 10 }), c({ fill: 0.5, length: 0 })];
    expect(order(list, objective({ terms: [{ measure: "fill" }, { measure: "length" }], combine: "worst" }))).toEqual([1, 0]);
    const far = [c({ fill: 0.4, length: 0 }), c({ fill: 0.8, length: 30 })];
    const at = (weight: number): number[] => order(far, objective({ terms: [{ measure: "fill", weight }, { measure: "length" }], combine: "worst" }));
    expect(at(1)).toEqual([0, 1]);
    expect(at(4)).toEqual([1, 0]);
  });

  it("gives a missing value the loss 1, and names its measure", () => {
    const ranks = rankByObjective([c({}), c({ fill: Number.NaN }), c({ fill: 0 }), c({ fill: 0.5 })], objective(one("fill"), one("fill")), REGISTRY);
    expect(ranks.map((r) => [r.index, r.rank, r.missing])).toEqual([
      [3, 1, []],
      [0, 2, ["fill"]],
      [1, 2, ["fill"]],
      [2, 2, []],
    ]);
  });

  it("does not read a measure from the prototype of the values", () => {
    const registry = [entry("toString", "lower", 0, 1)];
    expect(rankByObjective([c({})], objective(one("toString")), registry)[0]!.missing).toEqual(["toString"]);
  });

  it("gives equal candidates one rank, and the next rank counts them", () => {
    const ranks = rankByObjective([c({ fill: 0.5 }), c({ fill: 0.8 }), c({ fill: 0.8 }), { measures: {}, skipped: "too large" }], objective(one("fill")), REGISTRY);
    expect(ranks.map((r) => [r.index, r.rank])).toEqual([
      [1, 1],
      [2, 1],
      [0, 3],
      [3, undefined],
    ]);
  });

  it("accepts the float noise of a share, and refuses a value outside the range", () => {
    expect(order([c({ fill: 1 + 1e-9 }), c({ fill: -1e-9 })], objective(one("fill")))).toEqual([0, 1]);
    expect(() => order([c({ fill: 1.2 })], objective(one("fill")))).toThrow(RangeError);
  });

  it("gives an empty list for no candidates", () => {
    expect(rankByObjective([], objective(one("gap")), REGISTRY)).toEqual([]);
  });

  const value = fc.integer({ min: 0, max: 20 });
  const candidate = fc.record({ fill: value, gap: value, length: value, hard: fc.integer({ min: 0, max: 2 }) }).map((v) => c({ fill: v.fill / 20, gap: v.gap, length: v.length }, v.hard));
  const tier = fc.record({
    terms: fc.array(fc.record({ measure: fc.constantFrom("fill", "gap", "length"), weight: fc.integer({ min: 1, max: 5 }) }), { minLength: 1, maxLength: 3 }),
    tolerance: fc.constantFrom(0.001, 0.05, 0.3),
    combine: fc.constantFrom("mean" as const, "worst" as const),
  });
  const spec = fc.array(tier, { minLength: 1, maxLength: 3 }).map((tiers) => objective(...tiers));

  it("gives each candidate the same rank and the same losses after a change of the order of the list", async () => {
    await fc.assert(
      fc.property(fc.array(candidate, { maxLength: 12 }), spec, fc.iterator(fc.nat(), { minLength: Infinity }), (list, o, keys) => {
        const moved = list.map((x, i) => ({ x, i, k: keys.next().value as number })).sort((a, b) => a.k - b.k);
        const base = new Map(rankByObjective(list, o, REGISTRY).map((r) => [r.index, [r.rank, r.losses]]));
        for (const r of rankByObjective(moved.map((m) => m.x), o, REGISTRY)) expect([r.rank, r.losses]).toEqual(base.get(moved[r.index]!.i));
      }),
      { seed: SEED, numRuns: 300 },
    );
  });

  it("does not put a layout before a layout that is as good or better on each measure and strictly better on one", async () => {
    await fc.assert(
      fc.property(fc.array(candidate, { minLength: 1, maxLength: 8 }), spec, (list, o) => {
        const first = list[0]!;
        const better = c({ fill: Math.min(1, first.measures["fill"]! + 0.05), gap: Math.max(0, first.measures["gap"]! - 1), length: Math.max(0, first.measures["length"]! - 1) }, first.hard);
        const ranks = new Map(rankByObjective([...list, better], o, REGISTRY).map((r) => [r.index, r.rank!]));
        expect(ranks.get(list.length)!).toBeLessThanOrEqual(ranks.get(0)!);
      }),
      { seed: SEED, numRuns: 300 },
    );
  });
});

describe("objectiveProblems", () => {
  const faults = (o: unknown): string[] => objectiveProblems(o as Objective, REGISTRY);

  it("accepts a good objective, also after a trip through JSON", () => {
    const o = objective(one("fill", {}, 0.02), { terms: [{ measure: "gap", target: 24 }, { measure: "length", weight: 2 }] });
    expect(faults(JSON.parse(JSON.stringify(o)))).toEqual([]);
  });

  it("names each fault", () => {
    expect(faults({ schema: "x", id: "", tiers: [] })).toEqual([`the schema is not ${OBJECTIVE_SCHEMA}`, "the id is empty", "the objective has no tiers"]);
    const text = (t: ObjectiveTier): string => faults(objective(t)).join("\n");
    expect(text({ terms: [] })).toContain("no terms");
    expect(text(one("nope"))).toContain("not in the registry");
    const planned = [measureEntry({ id: "later", unit: "u", direction: "lower", min: 0, max: 1 }, { source: "pkg", planned: "no code" })];
    expect(objectiveProblems(objective(one("later")), planned).join("\n")).toContain("is planned");
    expect(text({ ...one("fill"), combine: "best" as never })).toContain("the combine is not one of mean, worst");
    expect(text(one("joint.ms"))).toContain("time of the machine");
    expect(text(one("fill", {}, 0))).toContain("tolerance");
    expect(text(one("fill", { weight: 0 }))).toContain("weight");
    expect(text(one("gap", { half: 2 }))).toContain("no target");
    expect(text(one("gap", { target: 2, half: -1 }))).toContain("half that is not above 0");
    expect(text(one("gap", { target: 0 }))).toContain("needs a half");
    expect(text(one("gap", { target: Number.NaN }))).toContain("not a finite number");
    expect(text(one("fill", { target: 2 }))).toContain("outside its range");
    expect(() => rankByObjective([], objective(one("nope")), REGISTRY)).toThrow(/not in the registry/);
  });
});

describe("an objective in an interaction state", () => {
  const states = measureEntry({ id: "cross", unit: "u", direction: "lower", min: 0, max: 1 }, { source: "pkg", states: ["highlight"] });
  const plain = measureEntry({ id: "fill", unit: "u", direction: "higher", min: 0, max: 1 }, { source: "pkg" });
  const reg = [states, plain];
  const terms = [{ measure: "cross" }, { measure: "fill" }];
  const list: ObjectiveCandidate[] = [{ measures: { cross: 0.1, "cross@highlight": 0.9, fill: 0.5 } }, { measures: { cross: 0.8, "cross@highlight": 0, fill: 0.5 } }];
  const best = (o: Partial<Objective>): number => rankByObjective(list, { schema: OBJECTIVE_SCHEMA, id: "t", tiers: [{ terms }], ...o }, reg)[0]!.index;

  it("reads the value of the state where the measure has one, and the value of the full view of each other measure", () => {
    expect(best({})).toBe(0);
    expect(best({ state: "highlight" })).toBe(1);
    expect(best({ tiers: [{ terms: [{ measure: "cross", state: "highlight" }] }] })).toBe(1);
  });

  it("names the key of a value that the layout does not have", () => {
    const [r] = rankByObjective([{ measures: { cross: 0.1, fill: 1 } }], { schema: OBJECTIVE_SCHEMA, id: "t", state: "highlight", tiers: [{ terms }] }, reg);
    expect(r!.missing).toEqual([measureKey("cross", "highlight")]);
    expect(r!.losses).toEqual([0.5]);
  });

  it("refuses a state that the measure does not have, and a state that no measure of the objective has", () => {
    const problems = (o: Partial<Objective>): string[] => objectiveProblems({ schema: OBJECTIVE_SCHEMA, id: "t", tiers: [{ terms }], ...o }, reg);
    expect(problems({ state: "highlight" })).toEqual([]);
    expect(problems({ tiers: [{ terms: [{ measure: "fill", state: "highlight" }] }] })).toEqual(['tiers[0]: the measure "fill" has no value in the state "highlight"']);
    expect(problems({ state: "highlight", tiers: [{ terms: [{ measure: "fill" }] }] })).toEqual(['no measure of the objective has a value in the state "highlight"']);
    expect(problems({ state: "focus" as "highlight" })).toEqual(["the state is not one of highlight"]);
    expect(checkRegistry([{ ...states, states: ["focus" as "highlight"] }])).toEqual(['measure "cross": the states are not distinct values of highlight']);
  });
});

describe("the inputs of the evaluator", () => {
  it("makes a candidate from a record, with the sum of its hard breaks", () => {
    expect(candidateOfRecord({ measures: { fill: 1 }, hard: { a: 2, b: 1 } })).toEqual({ measures: { fill: 1 }, hard: 3 });
    expect(candidateOfRecord({ measures: {}, hard: {}, skipped: "why" })).toEqual({ measures: {}, hard: 0, skipped: "why" });
  });

  it("reads the measures of each engine from the committed survey", () => {
    const survey = JSON.parse(readFileSync(new URL("../../../docs/measure-survey.json", import.meta.url), "utf8")) as MeasureSurvey;
    const registry = surveyEntries(survey, { "pack.aspectError": { normalize: { kind: "scale", half: Math.LN2, reason: "a factor of 2" } } });
    const of = (id: string): MeasureEntry | undefined => registry.find((e) => e.id === id);
    expect(of("pack.fill")).toMatchObject({ source: "@mark1russell7/packing", normalize: { kind: "range" }, max: 1 });
    expect(of("pack.aspectError")).toMatchObject({ normalize: { kind: "scale" }, max: Infinity });
    expect(of("route.crossings")).toMatchObject({ min: 0, max: Infinity, normalize: { kind: "none" } });
    expect(new Set(registry.map((e) => e.id)).size).toBe(registry.length);
    const o = objective({ terms: [{ measure: "route.crossings", weight: 2 }, { measure: "pack.fill" }] });
    expect(rankByObjective([c({ "route.crossings": 9, "pack.fill": 0.9 }), c({ "route.crossings": 2, "pack.fill": 0.6 })], o, registry).map((r) => r.index)).toEqual([1, 0]);
  });
});
