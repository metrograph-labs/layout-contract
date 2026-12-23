import type { LayoutInput } from "@mark1russell7/layout-contract";
import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import file from "../data/placer-weights.json" with { type: "json" };
import { CO_BASES, coMiss, PLACER_MODELS } from "./co-arms.ts";
import { jointCorpus } from "./corpus.ts";
import { placerSamples, routedScore } from "./placer-train.ts";
import { crossSearch, CROSSING_COST, familyFolds, fitRouteProxy, type ObjectiveScore, PLACER_SCHEMA, PLACER_TERMS, placerEnergy, type PlacerSample, routeCost, searchPlacerObjective, weightsFor } from "./placer-weights.ts";

const IDS = PLACER_TERMS.map((t) => t.id);
const corpus = jointCorpus("joint-v2", { seeds: [1] });
const inputOf = (family: string): LayoutInput => ({ schema: "layout-input/1", id: `${family}/1`, family, container: { fixed: "none" }, boxes: [] });

/** Drawn samples with a cost of 2 for each `wire` and 0.5 for each `crossings`, a pay for `stress`, a level for each input and a small noise. */
function planted(): PlacerSample[] {
  const draw = random(7);
  return Array.from({ length: 12 }, (_, f) =>
    Array.from({ length: 15 }, () => {
      const features = IDS.map(() => draw.next());
      const of = (id: string): number => features[IDS.indexOf(id)]!;
      return { input: `f${f}/1`, family: `f${f}`, features, cost: 100 * f + 2 * of("wire") + 0.5 * of("crossings") - 0.3 * of("stress") + 0.01 * draw.next() };
    }),
  ).flat();
}

describe("fitRouteProxy", () => {
  const proxy = fitRouteProxy(planted());

  it("finds the weights of the cost, and gives no weight below 0", () => {
    expect(proxy.model.all["wire"]).toBeCloseTo(2, 1);
    expect(proxy.model.all["crossings"]).toBeCloseTo(0.5, 1);
    expect(proxy.model.all["stress"]).toBe(0);
    for (const w of [proxy.model.all, ...proxy.model.folds.map((f) => f.weights)]) for (const v of Object.values(w)) expect(v).toBeGreaterThanOrEqual(0);
  });

  it("explains more of the cost of new families than the term wire alone", () => {
    expect(proxy).toMatchObject({ samples: 180, inputs: 12 });
    expect(proxy.heldOut.r2).toBeGreaterThan(proxy.wireAlone.r2);
    expect(proxy.heldOut.r2).toBeGreaterThan(0.95);
    expect(proxy.heldOut.rank).toBeGreaterThan(proxy.wireAlone.rank);
  });

  it("does not read the families of a fold for the weights of the fold", () => {
    const samples = planted();
    const fold = proxy.model.folds[0]!;
    const changed = samples.map((s) => (fold.families.includes(s.family) ? { ...s, cost: -50 * s.features[0]! } : s));
    const again = fitRouteProxy(changed, { lambdas: [proxy.lambda] });
    expect(again.model.folds[0]).toEqual(fold);
    expect(again.model.all).not.toEqual(proxy.model.all);
  });
});

describe("the folds and the weights", () => {
  it("put each family into one fold, in the same way for each order of the list", () => {
    const names = Array.from({ length: 11 }, (_, i) => `f${i}`);
    const folds = familyFolds([...names, "f1"], 5);
    expect(folds.flat().sort()).toEqual([...names].sort());
    expect(folds.map((f) => f.length).sort()).toEqual([2, 2, 2, 2, 3]);
    expect(familyFolds([...names].reverse(), 5)).toEqual(folds);
    expect(() => familyFolds(["a", "b"], 3)).toThrow(RangeError);
  });

  it("give a family of the training the weights that did not see it", () => {
    const model = { folds: [{ families: ["a"], weights: { wire: 1 } }, { families: ["b"], weights: { wire: 2 } }], all: { wire: 3 } };
    expect(["a", "b", "c"].map((f) => weightsFor(model, f)["wire"])).toEqual([1, 2, 3]);
  });

  it("make an energy of the terms with a weight, and refuse a name that is not a term", () => {
    expect(placerEnergy({ wire: 0.3, stress: 0 }).map((t) => [t.term.id, t.weight])).toEqual([["wire", 0.3], ["overlap", 10]]);
    expect(() => placerEnergy({ wired: 1 })).toThrow(/wired/);
  });
});

describe("the search of the objective", () => {
  const inputs = Array.from({ length: 10 }, (_, i) => inputOf(`f${i}`));
  /** The best objective has the weight 1 for `wire` and 0.3 for `crossings`. The weight of `demand` changes the score by less than its error. */
  const score: ObjectiveScore = (w, input) => Math.abs((w["wire"] ?? 0) - 1) + Math.abs((w["crossings"] ?? 0) - 0.3) + (w["ports"] ?? 0) + (w["align"] ?? 0) + (w["stress"] ?? 0) - ((w["demand"] ?? 0) > 0 ? 0.001 * (Number(input.id.slice(1, 2)) - 4) : 0);

  it("keeps only the terms that make the score better", () => {
    const { weights, score: found } = searchPlacerObjective(inputs, score, { evaluations: 200 });
    expect(weights).toMatchObject({ ports: 0, align: 0, demand: 0, stress: 0 });
    expect(weights["wire"]).toBeGreaterThan(0);
    expect(weights["crossings"]).toBeGreaterThan(0);
    expect(found).toBeLessThan(score({ wire: 3 }, inputs[4]!));
  });

  it("does not score the held-out families before their fold ends, and scores each pair one time", () => {
    const seen: string[] = [];
    const { model, folds } = crossSearch(inputs, (w, i) => (seen.push(`${i.id} ${JSON.stringify(w)}`), score(w, i)), { evaluations: 12 });
    expect(new Set(seen).size).toBe(seen.length);
    expect(model.folds.flatMap((f) => f.families).sort()).toEqual(inputs.map((i) => i.family!).sort());
    for (const f of folds) expect(Object.keys(f.heldOut).sort()).toEqual([...f.families]);
  });
});

describe("the training on real routes", () => {
  const input = corpus.inputs.find((i) => coMiss(i, 12) === undefined)!;

  it("gives different placements with their terms and their cost", () => {
    const samples = placerSamples(input, "corners", 100);
    expect(samples.length).toBeGreaterThan(10);
    expect(new Set(samples.map((s) => s.cost)).size).toBeGreaterThan(3);
    for (const s of samples) {
      expect(s.features.length).toBe(IDS.length);
      expect(s.cost).toBeGreaterThan(0);
    }
    expect(placerSamples(input, "corners", 100)).toEqual(samples);
  });

  it("scores an objective by the routes of its layout", () => {
    const score = routedScore(CO_BASES[1]!, 300);
    expect(score({ wire: 1 }, input)).toBeLessThan(0);
    expect(score({ wire: 1 }, input)).toBe(score({ wire: 1 }, input));
  });

  it("counts the length in units and the crossings for each edge", () => {
    const boxes = ["a", "b", "c"].map((id) => ({ id, w: 10, h: 10 }));
    const small: LayoutInput = { ...inputOf("s"), boxes, edges: [{ id: "e0", source: "a", target: "b" }, { id: "e1", source: "b", target: "c" }] };
    expect(routeCost(small, { measures: { "joint.route.length": 30, "route.crossings.pairs": 4 } })).toBeCloseTo(3 + (CROSSING_COST * 4) / 2, 12);
    expect(routeCost({ ...small, edges: [] }, { measures: {} })).toBe(0);
  });
});

describe("data/placer-weights.json", () => {
  it("has weights for each input of the read that did not see its family", () => {
    expect(file.schema).toBe(PLACER_SCHEMA);
    const stress = new Set(corpus.manifest.inputs.filter((e) => e.stress === true).map((e) => e.id));
    const families = [...new Set(corpus.inputs.filter((i) => !stress.has(i.id) && coMiss(i, file.maxBoxes) === undefined).map((i) => i.family ?? i.id))].sort();
    for (const model of Object.values(PLACER_MODELS)) {
      expect(model.folds.flatMap((f) => f.families).sort()).toEqual(families);
      for (const w of [model.all, ...model.folds.map((f) => f.weights)]) expect(placerEnergy(w).length).toBeGreaterThan(1);
    }
    expect(file.proxy.heldOut.r2).toBeGreaterThan(file.proxy.wireAlone.r2);
  });
});
