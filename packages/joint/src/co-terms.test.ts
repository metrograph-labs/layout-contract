import { type LayoutBox, type LayoutInput } from "@mark1russell7/layout-contract";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CO_TERMS, WIRE_TERM } from "./co-terms.ts";
import { type EnergyTerm, energyProblem, placesOf } from "./energy.ts";
import { placementFacts } from "./joint-measures.ts";

const SEED = 12;
const box = (id: string, x: number, y: number, more: Partial<LayoutBox> = {}): LayoutBox => ({ id, x, y, w: 10, h: 10, ...more });
const inputOf = (boxes: readonly LayoutBox[], pairs: readonly (readonly [string, string])[]): LayoutInput => ({
  schema: "layout-input/1",
  id: "t",
  container: { fixed: "none" },
  boxes,
  edges: pairs.map(([source, target], i) => ({ id: `e${i}`, source, target })),
});
const read = (term: EnergyTerm, input: LayoutInput): number => {
  const problem = energyProblem(input, { w: 100, h: 100 });
  return term.prepare(problem)(placesOf(problem));
};

describe("the terms of the routes", () => {
  it("give the estimate of a route along two axes", () => {
    // Two boxes of 10 by 10 give the unit 10. The centers are 30 and 40 apart, so the Manhattan distance is 70.
    expect(read(WIRE_TERM, inputOf([box("a", 0, 0), box("b", 30, 40)], [["a", "b"]]))).toBe(7);
    expect(read(WIRE_TERM, inputOf([box("a", 0, 0), box("b", 30, 40)], []))).toBe(0);
  });

  it("agree with the straight length of the joint measures", () => {
    const input = inputOf([box("a", 0, 0), box("b", 37, 4, { w: 22 }), box("c", 5, 61, { h: 31 })], [["a", "b"], ["b", "c"], ["a", "c"]]);
    const { straight } = placementFacts(input.boxes, input.edges!);
    const unit = energyProblem(input, { w: 1, h: 1 }).unit;
    expect(read(WIRE_TERM, input)).toBeCloseTo([...straight.values()].reduce((s, v) => s + v, 0) / 3 / unit, 12);
  });

  it("change by the same number in the part of the moved boxes and in the full read", () => {
    const at = fc.record({ x: fc.integer({ min: 0, max: 90 }), y: fc.integer({ min: 0, max: 90 }) });
    fc.assert(
      fc.property(fc.array(at, { minLength: 3, maxLength: 8 }), fc.array(fc.tuple(fc.nat(7), fc.nat(7)), { maxLength: 12 }), fc.array(fc.tuple(fc.nat(7), at), { minLength: 1, maxLength: 3 }), (corners, pairs, tries) => {
        const n = corners.length;
        const problem = energyProblem(inputOf(corners.map((c, i) => box(`b${i}`, c.x, c.y, { w: 8 + i })), pairs.map(([a, b]) => [`b${a % n}`, `b${b % n}`] as const)), { w: 100, h: 100 });
        const moved = [...new Set(tries.map(([i]) => i % n))];
        for (const term of CO_TERMS) {
          const places = placesOf(problem);
          const energy = term.prepare(problem);
          const [full, part] = [energy(places), energy(places, moved)];
          for (const [i, to] of tries) {
            places.x[i % n] = to.x;
            places.y[i % n] = to.y;
          }
          expect(energy(places, moved) - part, term.id).toBeCloseTo(energy(places) - full, 9);
        }
      }),
      { seed: SEED, numRuns: 200 },
    );
  });
});
