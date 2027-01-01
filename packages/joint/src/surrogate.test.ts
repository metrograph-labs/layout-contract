import type { StrategyConfig, StrategySpace } from "@mark1russell7/layout-contract";
import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import type { SweepState } from "./night.ts";
import { stageGroup } from "./sensitivity.ts";
import type { JointEntry } from "./corpus.ts";
import { epochNameOf } from "./sweep-space.ts";
import {
  fitSurrogate,
  INPUT_FACTOR,
  KIND_FACTOR,
  manifestFeatures,
  SURROGATE_TREND_SCHEMA,
  surrogateFold,
  surrogateMarkdown,
  surrogateRefusal,
  surrogateTrendOptions,
  surrogateTrendRecord,
  type SurrogateOptions,
  type SurrogateVariant,
} from "./surrogate.ts";

/** A small space: the stage `a.x` with 3 options, `b.y` with 2 options, and the optional stage `c.z` with one option and an int param. */
const SPACE: StrategySpace = {
  schema: "strategy-space/1",
  engine: "toy",
  version: "1",
  stages: [
    { name: "a.x", options: [{ id: "p", params: [] }, { id: "q", params: [] }, { id: "r", params: [] }] },
    { name: "b.y", options: [{ id: "u", params: [] }, { id: "v", params: [] }] },
    { name: "c.z", optional: true, options: [{ id: "m", params: [{ name: "k", kind: "int", min: 1, max: 5, default: 3 }] }] },
  ],
};
const GROUPS = [stageGroup("a", "a.x"), stageGroup("b", "b.y"), stageGroup("c", "c.z")];
// The cells of the small space have 3 or 15 rows, so the tests cover a cell from 3 rows.
const OPTIONS: SurrogateOptions = { space: SPACE, groups: GROUPS, draws: 1024, minRows: 3 };
const INPUTS = ["alpha", "beta"].flatMap((kind) => [1, 2, 3].map((s) => `toy/${kind}.x/s${s}`));

/** This function gives a config of the small space. A value `k` of `undefined` is a config without the stage `c.z`. */
function toy(a: string, b: string, k: number | undefined): StrategyConfig {
  return { space: "toy", stages: { "a.x": { option: a, params: {} }, "b.y": { option: b, params: {} }, "c.z": k === undefined ? null : { option: "m", params: { k } } } };
}

/** This function gives a state of the 36 configs of the small space on 6 inputs, with the score `score` of each config and input. */
function state(score: (a: string, b: string, k: number | undefined, kind: string, input: number) => number): SweepState {
  const configs: SweepState["configs"] = {};
  const values: SweepState["values"] = {};
  let n = 0;
  for (const a of ["p", "q", "r"]) {
    for (const b of ["u", "v"]) {
      for (const k of [undefined, 1, 2, 3, 4, 5]) {
        const id = `toy-${n++}`;
        configs[id] = { config: toy(a, b, k), status: "screened", first: "2026-11-02" };
        values[id] = INPUTS.map((input, i) => score(a, b, k, input.split("/")[1]!.split(".")[0]!, i));
      }
    }
  }
  return { schema: "sweep-state/1", epoch: "e", corpus: "toy", inputs: INPUTS, configs, values, reference: INPUTS.map(() => null), summary: [], nights: [] };
}

const A: Record<string, number> = { p: 0.1, q: 0.3, r: 0.5 };
const additive = (a: string, b: string, k: number | undefined, kind: string): number => A[a]! + (b === "v" ? 0.1 : 0) + (k === undefined ? 0 : 0.05 + 0.02 * (k - 3)) + (kind === "beta" ? 0.2 : 0);

describe("fitSurrogate", () => {
  it("finds an additive score, and covers each cell", () => {
    const r = fitSurrogate(state(additive), OPTIONS);
    expect(r.rows).toBe(36 * 6);
    expect(r.configs).toBe(36);
    expect(r.r2).toBeGreaterThan(0.99);
    expect(r.rmse).toBeLessThan(0.01);
    expect(r.lambda).toBe(0.01);
    expect(r.cells).toMatchObject({ total: 24, withRows: 24, eligible: 24, covered: 24, empty: 0, share: 1, floorRatio: 1.25, minRows: 3, minFloor: 0.01 });
    expect(r.cells.medianRatio).toBeLessThan(1);
    expect(r.cells.skill.median).toBeGreaterThan(0);
    expect(r.cells.skill.q10).toBeLessThanOrEqual(r.cells.skill.median);
    expect(r.cells.skill.median).toBeLessThanOrEqual(r.cells.skill.q90);
    expect(r.cellErrors).toHaveLength(24);
    expect(Object.keys(r.cellErrors[0]!.levels)).toEqual(["a", "b", "c", KIND_FACTOR]);
    expect(surrogateMarkdown(r)).toContain("Space coverage: 24 of the 24 cells with rows (100.0%)");
  });

  it("gives an R² near 0 or below on pure noise, with each RMSE near its floor", () => {
    const draw = random(11);
    const r = fitSurrogate(state(() => draw.next()), OPTIONS);
    expect(r.r2).toBeLessThan(0.1);
    // No model predicts noise better than the mean of the cell, so the ratio stays near 1.
    expect(r.cells.medianRatio).toBeGreaterThan(0.9);
    expect(r.cells.medianRatio).toBeLessThan(1.5);
    // A fit that knows only the mean of each cell has a skill near 0 or below.
    expect(r.cells.skill.median).toBeLessThan(0.2);
  });

  it("gives each cell the RMSE of its rows around their mean as its floor", () => {
    const draw = random(12);
    const s = state(() => draw.next());
    const r = fitSurrogate(s, OPTIONS);
    for (const e of r.cellErrors) {
      expect(e.floor).toBeGreaterThanOrEqual(0);
      expect(e.ratio).toBeCloseTo(e.rmse / Math.max(e.floor, 0.01), 12);
      expect(e.covered).toBe(e.rows >= 3 && e.ratio <= 1.25);
      expect(e.skill).toBeCloseTo(1 - e.ratio ** 2, 12);
    }
  });

  it("covers no cell with fewer rows than minRows", () => {
    const r = fitSurrogate(state(additive), { ...OPTIONS, minRows: 20 });
    expect(r.cells.eligible).toBe(0);
    expect(r.cells.covered).toBe(0);
    expect(r.cells.share).toBe(0);
    expect(r.cells.medianRatio).toBeNaN();
    expect(r.cells.skill).toEqual({ q10: Number.NaN, median: Number.NaN, q90: Number.NaN });
  });

  it("refuses a floorRatio or a minFloor of 0", () => {
    expect(() => fitSurrogate(state(additive), { ...OPTIONS, floorRatio: 0 })).toThrow(RangeError);
    expect(() => fitSurrogate(state(additive), { ...OPTIONS, minFloor: 0 })).toThrow(RangeError);
  });

  it("refuses a minRows that is not a count, and a lambda that is not finite", () => {
    for (const minRows of [Number.NaN, 0, 2.5]) expect(() => fitSurrogate(state(additive), { ...OPTIONS, minRows })).toThrow(/minRows is an integer/);
    expect(() => fitSurrogate(state(additive), { ...OPTIONS, lambdas: [1, Infinity] })).toThrow(/lambdas is a list of finite numbers/);
  });

  it("refuses the features of the manifest of another corpus", () => {
    const manifest = { inputs: [{ id: "other/alpha.x/s1", hash: "h", cell: { size: "small" } as unknown as JointEntry["cell"] }] };
    expect(() => fitSurrogate(state(additive), { ...OPTIONS, ...surrogateTrendOptions("blocks", manifest) })).toThrow(/has no input toy\/alpha\.x\/s1/);
  });

  it("prints a dash for a measure with no cells", () => {
    const text = surrogateMarkdown(fitSurrogate(state(additive), { ...OPTIONS, minRows: 20 }));
    expect(text).not.toContain("NaN");
    expect(text).toContain("The median ratio of RMSE to floor is -.");
  });

  it("counts the cells with no rows, and does not cover them", () => {
    const s = state(additive);
    for (const [id, entry] of Object.entries(s.configs)) if (entry.config.stages["a.x"]?.option === "r") s.values[id] = INPUTS.map(() => null);
    const r = fitSurrogate(s, OPTIONS);
    expect(r.cells.total).toBe(24);
    expect(r.cells.empty).toBe(8);
    expect(r.cells.covered).toBeLessThanOrEqual(16);
  });

  it("keeps all rows of one config in one fold, from a seeded hash of the config id", () => {
    const s = state(additive);
    const r = fitSurrogate(s, { ...OPTIONS, seed: 5 });
    expect(Object.keys(r.foldOf).sort()).toEqual(Object.keys(s.values).sort());
    for (const [id, fold] of Object.entries(r.foldOf)) {
      expect(fold).toBe(surrogateFold(id, 5, 5));
      expect(Number.isInteger(fold) && fold >= 0 && fold < 5).toBe(true);
    }
    expect(new Set(Object.values(r.foldOf)).size).toBe(5);
    const other = fitSurrogate(s, { ...OPTIONS, seed: 6 });
    expect(other.foldOf).not.toEqual(r.foldOf);
  });

  it("keeps all rows of one input in one fold with the option foldBy input", () => {
    const s = state(additive);
    const r = fitSurrogate(s, { ...OPTIONS, seed: 5, foldBy: "input" });
    expect(r.foldBy).toBe("input");
    expect(fitSurrogate(s, OPTIONS).foldBy).toBe("config");
    expect(Object.keys(r.foldOf).sort()).toEqual([...INPUTS].sort());
    for (const [id, fold] of Object.entries(r.foldOf)) expect(fold).toBe(surrogateFold(id, 5, 5));
    expect(surrogateMarkdown(r)).toContain("5 folds by input");
    expect(() => fitSurrogate(s, { ...OPTIONS, foldBy: "row" as never })).toThrow(RangeError);
  });

  it("tells when the chosen λ is at an edge of the list", () => {
    const s = state(additive);
    const edge = fitSurrogate(s, { ...OPTIONS, lambdas: [1e-6, 1e6] });
    expect(edge.lambdaAtEdge).toBe(true);
    expect(surrogateMarkdown(edge)).toContain("λ is at an edge of the list");
    const one = fitSurrogate(s, { ...OPTIONS, lambdas: [1] });
    expect(one.lambdaAtEdge).toBe(false);
  });

  it("gives an in-sample skill of each cell that is at least the held-out skill", () => {
    const size = (input: string): string => (input.endsWith("/s1") ? "small" : "big");
    const s = state((a, b, k, kind, i) => additive(a, b, k, kind) + (size(INPUTS[i]!) === "big" ? 0.3 : 0));
    const r = fitSurrogate(s, { ...OPTIONS, features: (input) => ({ size: size(input) }), foldBy: "input" });
    expect(r.cells.inSampleSkill.median).toBeGreaterThan(0.9);
    expect(r.cells.inSampleSkill.median).toBeGreaterThanOrEqual(r.cells.skill.median);
    expect(surrogateMarkdown(r)).toContain("in-sample skill");
  });

  it("gives the same result for the same seed", () => {
    const draw = random(3);
    const s = state((a, b, k, kind) => additive(a, b, k, kind) + 0.05 * draw.next());
    expect(fitSurrogate(s, { ...OPTIONS, seed: 9 })).toEqual(fitSurrogate(s, { ...OPTIONS, seed: 9 }));
  });

  it("refuses an empty state and bad options with a RangeError", () => {
    const s = state(additive);
    for (const id of Object.keys(s.values)) s.values[id] = INPUTS.map(() => null);
    expect(() => fitSurrogate(s, OPTIONS)).toThrow(RangeError);
    expect(() => fitSurrogate({ ...s, configs: {}, values: {} }, OPTIONS)).toThrow(RangeError);
    expect(() => fitSurrogate(state(additive), { ...OPTIONS, folds: 1 })).toThrow(RangeError);
    expect(() => fitSurrogate(state(additive), { ...OPTIONS, lambdas: [] })).toThrow(RangeError);
    expect(() => fitSurrogate(state(additive), { ...OPTIONS, groups: [{ name: "free", of: () => "x" }] })).toThrow(RangeError);
  });

  it("has no input features by default", () => {
    const r = fitSurrogate(state(additive), OPTIONS);
    expect(r.inputFeatures).toEqual([]);
    expect(r.featurePairs).toBe(false);
    expect(surrogateMarkdown(r)).toContain("The fit has no input features.");
  });

  it("finds the spread inside a cell from an input feature, and keeps the cells of the groups and the kind", () => {
    // The seed 1 of each kind is small, and the others are big. A big input adds 0.3 to each score.
    const size = (input: string): string => (input.endsWith("/s1") ? "small" : "big");
    const s = state((a, b, k, kind, i) => additive(a, b, k, kind) + (size(INPUTS[i]!) === "big" ? 0.3 : 0));
    const features = (input: string): Record<string, string> => ({ size: size(input), constant: "one" });
    const without = fitSurrogate(s, OPTIONS);
    const withFeatures = fitSurrogate(s, { ...OPTIONS, features });
    expect(without.cells.skill.median).toBeLessThan(0.2);
    expect(withFeatures.cells.skill.median).toBeGreaterThan(0.9);
    // The dimension with one value gives no block.
    expect(withFeatures.inputFeatures).toEqual(["size"]);
    expect(withFeatures.cells.total).toBe(without.cells.total);
    expect(withFeatures.cells.withRows).toBe(without.cells.withRows);
    expect(Object.keys(withFeatures.cellErrors[0]!.levels)).toEqual(["a", "b", "c", KIND_FACTOR]);
    expect(withFeatures.sobol.factors.map((x) => x.name)).toEqual(["a", "b", "c", INPUT_FACTOR]);
    expect(surrogateMarkdown(withFeatures)).toContain("The fit has 1 input features: size. It has no products of them with the groups.");
  });

  it("finds an effect of a feature that changes with a group only with the option featurePairs", () => {
    const size = (input: string): string => (input.endsWith("/s1") ? "small" : "big");
    // A big input adds 0.4 to the scores of the option p of a.x, and takes 0.4 from the others.
    const s = state((a, b, k, kind, i) => additive(a, b, k, kind) + (size(INPUTS[i]!) === "big" ? (a === "p" ? 0.4 : -0.4) : 0));
    const features = (input: string): Record<string, string> => ({ size: size(input) });
    const main = fitSurrogate(s, { ...OPTIONS, features });
    const paired = fitSurrogate(s, { ...OPTIONS, features, featurePairs: true });
    expect(paired.featurePairs).toBe(true);
    expect(paired.features).toBeGreaterThan(main.features);
    expect(paired.cells.skill.median).toBeGreaterThan(0.9);
    expect(paired.cells.skill.median).toBeGreaterThan(main.cells.skill.median);
  });

  it("finds an effect of a feature that changes with the board kind only with the option featureKindPairs", () => {
    const size = (input: string): string => (input.endsWith("/s1") ? "small" : "big");
    // A big input adds 0.4 to the scores of the kind alpha, and takes 0.4 from the kind beta.
    const s = state((a, b, k, kind, i) => additive(a, b, k, kind) + (size(INPUTS[i]!) === "big" ? (kind === "alpha" ? 0.4 : -0.4) : 0));
    const features = (input: string): Record<string, string> => ({ size: size(input) });
    const main = fitSurrogate(s, { ...OPTIONS, features });
    const paired = fitSurrogate(s, { ...OPTIONS, features, featureKindPairs: true });
    expect(main.featureKindPairs).toBe(false);
    expect(paired.featureKindPairs).toBe(true);
    expect(paired.features).toBeGreaterThan(main.features);
    expect(paired.cells.skill.median).toBeGreaterThan(0.9);
    expect(paired.cells.skill.median).toBeGreaterThan(main.cells.skill.median);
    expect(surrogateMarkdown(paired)).toContain("It also has their products with the board kind.");
  });

  it("gives the fit of before with the default productPenalties", () => {
    const size = (input: string): string => (input.endsWith("/s1") ? "small" : "big");
    const draw = random(4);
    const s = state((a, b, k, kind, i) => additive(a, b, k, kind) + (size(INPUTS[i]!) === "big" ? (kind === "alpha" ? 0.4 : -0.4) : 0) + 0.05 * draw.next());
    const features = (input: string): Record<string, string> => ({ size: size(input) });
    const before = fitSurrogate(s, { ...OPTIONS, features, featureKindPairs: true, foldBy: "input" });
    const one = fitSurrogate(s, { ...OPTIONS, features, featureKindPairs: true, foldBy: "input", productPenalties: [1] });
    expect(one).toEqual(before);
    expect(before.productPenalty).toBe(1);
    expect(before.productPenaltyAtEdge).toBe(false);
    expect(before.productPenalties).toEqual([{ productPenalty: 1, lambda: before.lambda, r2: before.r2, rmse: before.rmse }]);
    expect(surrogateMarkdown(before)).not.toContain("The penalty on the products");
  });

  it("pulls the products toward 0 with a larger productPenalty, and gives the fit without the products at a very large one", () => {
    const size = (input: string): string => (input.endsWith("/s1") ? "small" : "big");
    const s = state((a, b, k, kind, i) => additive(a, b, k, kind) + (size(INPUTS[i]!) === "big" ? (kind === "alpha" ? 0.4 : -0.4) : 0));
    const features = (input: string): Record<string, string> => ({ size: size(input) });
    const opts = { ...OPTIONS, features, lambdas: [0.1] };
    const main = fitSurrogate(s, opts);
    const paired = fitSurrogate(s, { ...opts, featureKindPairs: true });
    const middle = fitSurrogate(s, { ...opts, featureKindPairs: true, productPenalties: [100] });
    const large = fitSurrogate(s, { ...opts, featureKindPairs: true, productPenalties: [1e9] });
    // A larger penalty gives smaller products, so the fit loses more of the effect that changes with the kind.
    expect(paired.rmse).toBeLessThan(middle.rmse);
    expect(middle.rmse).toBeLessThan(large.rmse);
    // At a very large penalty, the products are near 0, and the fit is the fit without them.
    expect(large.rmse).toBeCloseTo(main.rmse, 6);
    expect(large.cells.skill.median).toBeCloseTo(main.cells.skill.median, 4);
    expect(large.productPenalty).toBe(1e9);
    expect(surrogateMarkdown(large)).toContain("The penalty on the products is 1000000000 times λ.");
  });

  it("chooses productPenalty on the folds with λ, and tells when it is at an edge", () => {
    const size = (input: string): string => (input.endsWith("/s1") ? "small" : "big");
    const s = state((a, b, k, kind, i) => additive(a, b, k, kind) + (size(INPUTS[i]!) === "big" ? (kind === "alpha" ? 0.4 : -0.4) : 0));
    const features = (input: string): Record<string, string> => ({ size: size(input) });
    const r = fitSurrogate(s, { ...OPTIONS, features, featureKindPairs: true, productPenalties: [1, 10, 100, 1000] });
    expect(r.productPenalties.map((x) => x.productPenalty)).toEqual([1, 10, 100, 1000]);
    // The score has a strong product of the kind with the feature, so the smallest penalty on the products gives the smallest error.
    expect(r.productPenalty).toBe(1);
    expect(r.productPenaltyAtEdge).toBe(true);
    const chosen = r.productPenalties.find((x) => x.productPenalty === r.productPenalty)!;
    expect(chosen).toEqual({ productPenalty: 1, lambda: r.lambda, r2: r.r2, rmse: r.rmse });
    for (const x of r.productPenalties) expect(x.rmse).toBeGreaterThanOrEqual(r.rmse);
    // Without product columns, the fit uses only the first candidate.
    const none = fitSurrogate(s, { ...OPTIONS, features, productPenalties: [10, 100] });
    expect(none.productPenalty).toBe(10);
    expect(none.productPenalties).toHaveLength(1);
    expect(none.productPenaltyAtEdge).toBe(false);
    expect(none.rmse).toBeCloseTo(fitSurrogate(s, { ...OPTIONS, features }).rmse, 12);
    expect(() => fitSurrogate(s, { ...OPTIONS, productPenalties: [] })).toThrow(RangeError);
    expect(() => fitSurrogate(s, { ...OPTIONS, productPenalties: [0] })).toThrow(RangeError);
  });

  it("gives the features of an input from the cells of a manifest", () => {
    const of = manifestFeatures({ inputs: [{ id: "x/s1", hash: "h", cell: { containerSize: "fixed", count: "10", spacing: "gap" } as unknown as JointEntry["cell"] }] });
    expect(of("x/s1")).toEqual({ containerSize: "fixed", count: "10", spacing: "gap" });
    expect(of("y/s1")).toBeUndefined();
  });

  it("gives a Sobol index near 1 to the one group that the score reads, and near 0 to the others", () => {
    const r = fitSurrogate(
      state((a) => A[a]!),
      { ...OPTIONS, draws: 2048 },
    );
    const by = Object.fromEntries(r.sobol.factors.map((x) => [x.name, x]));
    expect(Object.keys(by)).toEqual(["a", "b", "c", KIND_FACTOR]);
    expect(r.sobol.draws).toBe(2048);
    expect(by["a"]!.first).toBeGreaterThan(0.9);
    expect(by["a"]!.total).toBeGreaterThan(0.9);
    for (const name of ["b", "c", KIND_FACTOR]) {
      expect(Math.abs(by[name]!.first)).toBeLessThan(0.05);
      expect(by[name]!.total).toBeLessThan(0.05);
    }
  });
});

describe("surrogateRefusal", () => {
  it("reads an epoch of the bench space, and gives the reason for an epoch of the engine spaces", () => {
    const epochOf = (space: "bench" | "engines"): string => epochNameOf("joint-v2", { packing: "1.0.0", highways: "1.0.0" }, space);
    expect(surrogateRefusal({ epoch: epochOf("bench") })).toBeUndefined();
    expect(surrogateRefusal({ epoch: epochOf("engines") })).toMatch(/has constraints, so it has no Sobol design/);
    // The fit itself refuses the same epoch with the same reason.
    expect(() => fitSurrogate({ ...state(() => 0), epoch: epochOf("engines") })).toThrow(`fitSurrogate: ${surrogateRefusal({ epoch: epochOf("engines") })!}`);
  });
});

describe("surrogateTrendRecord", () => {
  /** A manifest of the inputs of the small space, with one dimension `size`. */
  const manifest = { inputs: INPUTS.map((id) => ({ id, hash: "h", cell: { size: id.endsWith("/s1") ? "small" : "big" } as unknown as JointEntry["cell"] })) };
  const META = { epoch: "e", night: "2026-11-02", variant: "blocks" as const };

  it("gives the feature blocks and folds by input, and the pairs only for the variant pairs", () => {
    const blocks = surrogateTrendOptions("blocks", manifest);
    const pairs = surrogateTrendOptions("pairs", manifest);
    expect(blocks).toMatchObject({ foldBy: "input", featurePairs: false });
    expect(pairs).toMatchObject({ foldBy: "input", featurePairs: true });
    expect(blocks.features?.("toy/alpha.x/s1")).toEqual({ size: "small" });
    expect(() => surrogateTrendOptions("kinds" as SurrogateVariant, manifest)).toThrow(RangeError);
  });

  it("keeps the skills, the guard lines and the penalty of the fit", () => {
    const r = fitSurrogate(state(additive), { ...OPTIONS, ...surrogateTrendOptions("blocks", manifest) });
    const record = surrogateTrendRecord(r, { ...META, run: "42" });
    expect(record).toEqual({
      schema: SURROGATE_TREND_SCHEMA,
      epoch: "e",
      night: "2026-11-02",
      variant: "blocks",
      run: "42",
      foldBy: "input",
      rows: r.rows,
      configs: r.configs,
      skill: r.cells.skill,
      inSampleSkill: r.cells.inSampleSkill,
      covered: r.cells.covered,
      share: r.cells.share,
      withRows: r.cells.withRows,
      total: r.cells.total,
      eligible: r.cells.eligible,
      lambda: r.lambda,
      lambdaAtEdge: r.lambdaAtEdge,
    });
    expect(record.schema).toBe("surrogate-trend/1");
    expect(JSON.parse(JSON.stringify(record))).toEqual(record);
  });

  it("gives null for a skill with no cells of minRows rows, and leaves out an empty run", () => {
    const r = fitSurrogate(state(additive), { ...OPTIONS, minRows: 1000 });
    expect(r.cells.eligible).toBe(0);
    const record = surrogateTrendRecord(r, { ...META, run: "" });
    expect(record.skill).toEqual({ q10: null, median: null, q90: null });
    expect(record.inSampleSkill).toEqual({ q10: null, median: null, q90: null });
    expect(record.foldBy).toBe("config");
    expect("run" in record).toBe(false);
  });
});
