import { type LayoutBox, type LayoutInput, type Port, SIDES } from "@mark1russell7/layout-contract";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CO_TERMS, DEMAND_LEAST, DEMAND_TERM, PORTS_TERM, WIRE_TERM } from "./co-terms.ts";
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

  it("give the way between the ports, with the way around the own box", () => {
    const ports = (side: Port["side"], along: number): Partial<LayoutBox> => ({ ports: [{ id: "p", side: side!, along }] });
    const two = (a: Partial<LayoutBox>): LayoutInput => {
      const input = inputOf([box("a", 0, 0, a), box("b", 40, 0)], []);
      return { ...input, edges: [{ id: "e", source: "a", target: "b", sourcePort: "p" }] };
    };
    // The center of `b` is (45, 5). The unit is 10.
    expect(read(PORTS_TERM, two(ports("right", 0.5)))).toBe(3.5);
    // From (0, 5) the route goes 45 along x, and 5 up and 5 down to pass its own box.
    expect(read(PORTS_TERM, two(ports("left", 0.5)))).toBe(5.5);
    // From (5, 0) the goal is below the open side. The corner at the right end is on the way, so nothing is extra.
    expect(read(PORTS_TERM, two(ports("top", 0.5)))).toBe(4.5);
    // A port with a point has the side of its point. A port with only a side is in the middle of the side.
    expect(read(PORTS_TERM, two({ ports: [{ id: "p", x: 0, y: 5 }] }))).toBe(5.5);
    expect(read(PORTS_TERM, two({ ports: [{ id: "p", side: "right" }] }))).toBe(3.5);
    // A port that the router places, and an edge without a port, give the value of `wire`.
    expect(read(PORTS_TERM, two({ ports: [{ id: "p" }] }))).toBe(read(WIRE_TERM, two({})));
  });

  it("give the demand of the edges over other edges and over other boxes", () => {
    // One edge alone has no demand on another part.
    expect(read(DEMAND_TERM, inputOf([box("a", 0, 0), box("b", 30, 40)], [["a", "b"]]))).toBe(0);
    // The edge goes along x from (5, 5) to (65, 5), so its area is 60 by 2.5. The box `c` covers 10 by 2.5 of it.
    const thin = DEMAND_LEAST * 10;
    const density = (60 + thin) / (60 * thin);
    const across = inputOf([box("a", 0, 0), box("b", 60, 0), box("c", 30, 0)], [["a", "b"]]);
    expect(read(DEMAND_TERM, across)).toBeCloseTo((10 * thin * density) / 10, 12);
    expect(read(DEMAND_TERM, inputOf([box("a", 0, 0), box("b", 60, 0), box("c", 30, 20)], [["a", "b"]]))).toBe(0);
    // Two edges between the same boxes share the whole area, so the overlap of the pair is the area times the square of the density.
    expect(read(DEMAND_TERM, inputOf([box("a", 0, 0), box("b", 60, 0)], [["a", "b"], ["a", "b"]]))).toBeCloseTo((60 * thin * density ** 2) / 2, 12);
  });

  it("change by the same number in the part of the moved boxes and in the full read", () => {
    const at = fc.record({ x: fc.integer({ min: 0, max: 90 }), y: fc.integer({ min: 0, max: 90 }) });
    fc.assert(
      fc.property(fc.array(at, { minLength: 3, maxLength: 8 }), fc.array(fc.tuple(fc.nat(7), fc.nat(7)), { maxLength: 12 }), fc.array(fc.tuple(fc.nat(7), at), { minLength: 1, maxLength: 3 }), (corners, pairs, tries) => {
        const n = corners.length;
        const drawn = inputOf(corners.map((c, i) => box(`b${i}`, c.x, c.y, { w: 8 + i, ports: [{ id: "p", side: SIDES[i % 4]!, along: (i % 3) / 2 }] })), pairs.map(([a, b]) => [`b${a % n}`, `b${b % n}`] as const));
        const problem = energyProblem({ ...drawn, edges: drawn.edges!.map((e) => ({ ...e, sourcePort: "p", targetPort: "p" })) }, { w: 100, h: 100 });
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
