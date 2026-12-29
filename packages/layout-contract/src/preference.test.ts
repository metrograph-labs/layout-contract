import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { measureEntry, type MeasureEntry } from "./measure-registry.ts";
import { OBJECTIVE_SCHEMA, rankByObjective, type Objective, type ObjectiveCandidate, type ObjectiveTerm } from "./objective.ts";
import { learnWeights, nextChoice, objectiveAgreement, type LayoutChoice } from "./preference.ts";
import { learnedTier } from "./learned-weights.ts";
import { mulberry32 } from "./random.ts";

const SEED = 690;
const entry = (id: string, direction: "lower" | "higher", max = 1): MeasureEntry => measureEntry({ id, unit: "u", direction, min: 0, max }, { source: "pkg" });
const REGISTRY = [entry("fill", "higher"), entry("ink", "lower"), entry("turns", "lower"), entry("gap", "lower", Infinity)];
const TERMS: readonly ObjectiveTerm[] = [{ measure: "fill" }, { measure: "ink" }, { measure: "turns" }];
const c = (fill: number, ink = 0, turns = 0): ObjectiveCandidate => ({ measures: { fill, ink, turns } });
const objectiveOf = (terms: readonly ObjectiveTerm[]): Objective => ({ schema: OBJECTIVE_SCHEMA, id: "t", tiers: [{ terms }] });
/** This function gives one choice where the term `i` is against the term `j`, and the person follows `i` with the probability `p`. */
function conflict(i: number, j: number, p: number, r: () => number): LayoutChoice {
  const good = (k: number): ObjectiveCandidate => c(k === 0 ? 1 : 0.5, k === 1 ? 0 : 0.5, k === 2 ? 0 : 0.5);
  return { a: good(i), b: good(j), picked: r() < p ? "a" : "b" };
}

describe("learnWeights", () => {
  it("gives equal weights without a choice, with the error of the prior", () => {
    const l = learnWeights([], TERMS, REGISTRY);
    for (const w of l.weights) {
      expect(w.weight).toBeCloseTo(1 / 3, 12);
      expect(w.se).toBeCloseTo(1, 9);
      expect(w.low).toBeLessThan(0.1);
      expect(w.high).toBeGreaterThan(0.7);
    }
    expect(l).toMatchObject({ used: 0, agreed: 0, against: 0, silent: 0 });
  });

  it("finds the weights of a person who follows them, and the error falls with more choices", () => {
    const real = [0.6, 0.3, 0.1];
    const fitOf = (n: number) => {
      const r = mulberry32(SEED);
      const choices = Array.from({ length: n }, (_, x) => {
        const [i, j] = ([[0, 1], [1, 2], [2, 0]] as const)[x % 3]!;
        return conflict(i, j, real[i]! / (real[i]! + real[j]!), r);
      });
      return learnWeights(choices, TERMS, REGISTRY, { priorSd: 3 });
    };
    const large = fitOf(3000);
    for (const [k, w] of large.weights.entries()) {
      expect(Math.abs(w.weight - real[k]!)).toBeLessThan(0.05);
      expect(w.told).toBe(2000);
    }
    expect(large.used).toBe(3000);
    const width = (l: ReturnType<typeof fitOf>): number => l.weights[2]!.high - l.weights[2]!.low;
    expect(width(large)).toBeLessThan(width(fitOf(30)));
  });

  it("counts the choices that no weights can explain, and the choices with no difference", () => {
    const l = learnWeights(
      [
        { a: c(0.9), b: c(0.4), picked: "a" },
        { a: c(0.9), b: c(0.4), picked: "b" },
        { a: c(0.9), b: c(0.9), picked: "b" },
        { a: c(0.9), b: c(0.4), picked: "tie" },
      ],
      TERMS,
      REGISTRY,
    );
    expect(l).toMatchObject({ used: 0, agreed: 1, against: 1, silent: 2 });
    for (const w of l.weights) expect(w.weight).toBeCloseTo(1 / 3, 12);
  });

  it("reads the distance to a target, and does not read a difference below the minimum effect", () => {
    const registry = [entry("fill", "higher"), { ...entry("gap", "lower", Infinity), minEffect: 5 }];
    const terms = [{ measure: "fill" }, { measure: "gap", target: 24 }];
    const at = (fill: number, gap: number): ObjectiveCandidate => ({ measures: { fill, gap } });
    const l = learnWeights([{ a: at(0.9, 0), b: at(0.4, 24), picked: "b" }], terms, registry);
    expect(l.used).toBe(1);
    expect(l.weights[1]!.weight).toBeGreaterThan(l.weights[0]!.weight);
    expect(learnWeights([{ a: at(0.9, 22), b: at(0.4, 24), picked: "b" }], terms, registry)).toMatchObject({ used: 0, against: 1 });
  });

  it("gives each choice the total weight 1, so three terms against one do not count three times", () => {
    const registry = [...REGISTRY, entry("bends", "lower")];
    const terms = [...TERMS, { measure: "bends" }];
    const many: LayoutChoice = { a: { measures: { fill: 0.4, ink: 0, turns: 0, bends: 0 } }, b: { measures: { fill: 0.9, ink: 1, turns: 1, bends: 1 } }, picked: "b" };
    const l = learnWeights([many], terms, registry);
    const pair = learnWeights([conflict(0, 1, 1, () => 0)], TERMS, REGISTRY);
    expect(l.weights[0]!.strength).toBeLessThanOrEqual(pair.weights[0]!.strength + 0.1);
  });

  it("does not change when the two sides of each choice change places", async () => {
    const share = fc.integer({ min: 0, max: 5 }).map((v) => v / 5);
    const layout = fc.tuple(share, share, share).map((v) => c(...v));
    const choice = fc.record({ a: layout, b: layout, picked: fc.constantFrom("a" as const, "b" as const, "tie" as const) });
    await fc.assert(
      fc.property(fc.array(choice, { maxLength: 15 }), (choices) => {
        const swapped = choices.map((x): LayoutChoice => ({ a: x.b, b: x.a, picked: x.picked === "a" ? "b" : x.picked === "b" ? "a" : "tie" }));
        const [one, two] = [learnWeights(choices, TERMS, REGISTRY), learnWeights(swapped, TERMS, REGISTRY)];
        expect(two.used + two.agreed + two.against + two.silent).toBe(choices.length);
        for (const [k, w] of one.weights.entries()) {
          expect(two.weights[k]!.weight).toBeCloseTo(w.weight, 9);
          expect(w.low).toBeLessThanOrEqual(w.weight);
          expect(w.high).toBeGreaterThanOrEqual(w.weight);
        }
        expect(one.weights.reduce((s, w) => s + w.weight, 0)).toBeCloseTo(1, 12);
      }),
      { seed: SEED, numRuns: 100 },
    );
  });

  it("gives a tier that ranks the layouts as the person does", () => {
    const r = mulberry32(3);
    const l = learnWeights(Array.from({ length: 40 }, () => conflict(1, 0, 0.95, r)), TERMS, REGISTRY);
    const objective: Objective = { schema: OBJECTIVE_SCHEMA, id: "yours", tiers: [learnedTier(l)] };
    expect(rankByObjective([c(1, 0.8), c(0.4, 0)], objective, REGISTRY)[0]!.index).toBe(1);
  });

  it("refuses a term that an objective cannot read", () => {
    expect(() => learnWeights([], [{ measure: "nope" }], REGISTRY)).toThrow(/learnWeights: .*not in the registry/);
  });
});

describe("objectiveAgreement", () => {
  it("counts the choices that an objective explains, with a Wilson interval", () => {
    const choices: LayoutChoice[] = [
      { a: c(0.9, 0.5), b: c(0.4, 0), picked: "a" },
      { a: c(0.4, 0), b: c(0.9, 0.5), picked: "b" },
      { a: c(0.9, 0.5), b: c(0.4, 0), picked: "b" },
      { a: c(0.9, 0.5), b: c(0.4, 0), picked: "tie" },
      { a: c(0.9), b: c(0.9), picked: "a" },
    ];
    const fill = objectiveAgreement(choices, objectiveOf([{ measure: "fill" }]), REGISTRY);
    expect(fill).toMatchObject({ agree: 2, disagree: 1, ties: 2 });
    expect(fill.share).toBeCloseTo(2 / 3, 12);
    expect(fill.low).toBeLessThan(2 / 3);
    expect(objectiveAgreement(choices, objectiveOf([{ measure: "ink" }]), REGISTRY)).toMatchObject({ agree: 1, disagree: 2 });
    expect(objectiveAgreement([], objectiveOf([{ measure: "ink" }]), REGISTRY)).toMatchObject({ share: undefined, low: 0, high: 1 });
  });
});

describe("nextChoice", () => {
  const list = [c(0.9, 0.5, 0.5), c(0.4, 0, 0.5), c(0.4, 0.5, 0), c(0.9, 0.5, 0.5), { measures: {}, skipped: "too large" }, { ...c(1, 0, 0), hard: 1 }];

  it("asks for two layouts that set two terms against each other", () => {
    const l = learnWeights([], TERMS, REGISTRY);
    for (let seed = 0; seed < 20; seed++) {
      const q = nextChoice(list, l, REGISTRY, { seed })!;
      const terms = q.terms.map((k) => [TERMS[k]!]);
      expect(rankByObjective([list[q.a]!, list[q.b]!], objectiveOf(terms[0]!), REGISTRY)[0]!.index).toBe(0);
      expect(rankByObjective([list[q.a]!, list[q.b]!], objectiveOf(terms[1]!), REGISTRY)[0]!.index).toBe(1);
      expect([q.a, q.b]).not.toContain(4);
      expect([q.a, q.b]).not.toContain(5);
      expect(nextChoice(list, l, REGISTRY, { seed })).toEqual(q);
    }
  });

  it("does not ask a question again, and stops when there is no question", () => {
    const l = learnWeights([], TERMS, REGISTRY);
    const asked = new Set<string>();
    const key = (a: number, b: number): string => [a, b].sort().join();
    let q = nextChoice(list, l, REGISTRY, { seed: 1, asked: (a, b) => asked.has(key(a, b)) });
    while (q !== undefined) {
      expect(asked.has(key(q.a, q.b))).toBe(false);
      asked.add(key(q.a, q.b));
      q = nextChoice(list, l, REGISTRY, { seed: asked.size, asked: (a, b) => asked.has(key(a, b)) });
    }
    expect(asked.size).toBe(5);
    expect(nextChoice([], l, REGISTRY, { seed: 1 })).toBeUndefined();
  });

  it("asks about the terms that the choices did not compare", () => {
    const r = mulberry32(5);
    const l = learnWeights(Array.from({ length: 200 }, () => conflict(0, 1, 0.5, r)), TERMS, REGISTRY);
    const third = Array.from({ length: 20 }, (_, seed) => nextChoice(list, l, REGISTRY, { seed })!.terms.includes(2)).filter(Boolean).length;
    expect(third).toBeGreaterThanOrEqual(18);
  });
});
