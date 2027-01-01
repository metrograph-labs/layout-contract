import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checkInput } from "./input-check.ts";
import type { LayoutInput } from "./input.ts";
import { objectiveProblems, OBJECTIVE_SCHEMA, type Objective, rankByObjective } from "./objective.ts";
import { type OrbitBox, orbitIntrusion, withOrbitCost, withOrbits } from "./orbit.ts";
import { drawingOf, STRUCTURE_MEASURES } from "./structure.ts";
import { medianGap, structureMeasures } from "./drawing-measures.ts";
import { turnBox } from "./turn.ts";

const SEED = 760;
const box = (id: string, x: number, y: number, orbit?: number, w = 10, h = 10): OrbitBox => ({ id, x, y, w, h, ...(orbit === undefined ? {} : { orbit }) });
const line = (source: string, target: string, ...points: readonly (readonly [number, number])[]) => ({ source, target, points: points.map(([x, y]) => ({ x, y })) });

describe("orbitIntrusion", () => {
  it("gives the share of the ring that a neighbour covers", () => {
    // The ring of `a` is 30 by 30 without 10 by 10. The box `b` starts at x = 15, so 5 by 10 of it is in the ring.
    expect(orbitIntrusion([box("a", 0, 0, 10), box("b", 15, 0)], [])).toEqual({ boxes: 50 / 800, lines: 0 });
    expect(orbitIntrusion([box("a", 0, 0, 10), box("b", 20, 0)], [])).toEqual({ boxes: 0, lines: 0 });
  });

  it("gives the share of the line length in the orbit of another box, and lets a line enter the orbits of its own boxes", () => {
    const boxes = [box("a", 0, 0), box("b", 90, 0), box("c", 45, 20, 10)];
    // The orbit of `c` goes from x = 35 to 65 and from y = 10 to 40.
    expect(orbitIntrusion(boxes, [line("a", "b", [0, 15], [100, 15])])!.lines).toBeCloseTo(0.3, 12);
    expect(orbitIntrusion(boxes, [line("a", "b", [0, 10], [100, 10])])!.lines).toBe(0);
    expect(orbitIntrusion(boxes, [line("a", "c", [0, 15], [100, 15])])!.lines).toBe(0);
  });

  it("counts a stretch in two orbits one time", () => {
    const boxes = [box("a", 0, 0), box("b", 190, 0), box("c", 40, 20, 20), box("d", 60, 20, 20)];
    expect(orbitIntrusion(boxes, [line("a", "b", [0, 15], [200, 15])])!.lines).toBeCloseTo((90 - 20) / 200, 12);
  });

  it("has no value without an orbit above 0", () => {
    expect(orbitIntrusion([box("a", 0, 0), box("b", 1, 0, 0)], [])).toBeUndefined();
    expect(structureMeasures({ boxes: [box("a", 0, 0)], edges: [] })).toEqual({});
  });

  it("does not fall when the orbit of each box grows to the same line, and agrees with a count of points", async () => {
    const place = fc.tuple(fc.integer({ min: 0, max: 4 }), fc.integer({ min: 0, max: 4 }));
    await fc.assert(
      fc.property(fc.uniqueArray(place, { minLength: 2, maxLength: 6, selector: ([x, y]) => `${x}:${y}` }), fc.integer({ min: 1, max: 15 }), fc.integer({ min: 1, max: 99 }), (cells, orbit, y) => {
        const boxes = cells.map(([cx, cy], i) => box(`b${i}`, cx * 20, cy * 20, orbit));
        const drawn = line("b0", "b1", [-20, y + 0.5], [130, y + 0.5]);
        const { boxes: area, lines } = orbitIntrusion(boxes, [drawn])!;
        expect(area).toBeGreaterThanOrEqual(0);
        expect(area).toBeLessThanOrEqual(1);
        let inside = 0;
        for (let x = -19.5; x < 130; x++) if (boxes.slice(2).some((b) => x > b.x - orbit && x < b.x + b.w + orbit && y + 0.5 > b.y - orbit && y + 0.5 < b.y + b.h + orbit)) inside++;
        expect(lines).toBeCloseTo(inside / 150, 9);
        expect(orbitIntrusion(boxes.map((b) => ({ ...b, orbit: orbit + 1 })), [drawn])!.lines).toBeGreaterThanOrEqual(lines - 1e-12);
      }),
      { seed: SEED, numRuns: 200 },
    );
  });
});

describe("the orbit in an input", () => {
  const input: LayoutInput = { schema: "layout-input/1", id: "x", hash: "0123456789abcdef", boxes: [{ id: "a", x: 0, y: 0, w: 10, h: 10 }, { id: "b", x: 14, y: 0, w: 10, h: 10, orbit: { top: 1, right: 2, bottom: 3, left: 4 } }] };

  it("goes on each box that has none, and the hash of the old file goes away", () => {
    const next = withOrbits(input, 8);
    expect(next.boxes.map((b) => b.orbit)).toEqual([8, input.boxes[1]!.orbit]);
    expect(next.hash).toBeUndefined();
    expect(Object.keys(structureMeasures(drawingOf(next)))).toEqual(expect.arrayContaining(["structure.orbit.boxes", "structure.orbit.lines"]));
  });

  it("is checked as a margin is, and it turns with the box", () => {
    expect(checkInput(withOrbits(input, 8))).toEqual([]);
    expect(checkInput(withOrbits(input, -1))).toEqual(["box a: the orbit value -1 is not a finite number of 0 or more"]);
    expect(checkInput(withOrbits(input, { top: -1, right: 0, bottom: 0, left: 0 }))).toEqual(["box a orbit: the top value -1 is not a finite number of 0 or more"]);
    expect(turnBox(input.boxes[1]!).orbit).toEqual({ top: 4, right: 1, bottom: 2, left: 3 });
  });

  it("has the median gap as its scale", () => {
    expect(medianGap([box("a", 0, 0), box("b", 14, 0), box("c", 30, 0)])).toBe(4);
    expect(medianGap([box("a", 0, 0)])).toBe(0);
  });
});

describe("withOrbitCost", () => {
  const base: Objective = { schema: OBJECTIVE_SCHEMA, id: "angle", tiers: [{ terms: [{ measure: "structure.node.angle" }] }] };
  const inTheWay = { measures: { "structure.node.angle": 1, "structure.orbit.boxes": 0.2, "structure.orbit.lines": 0.2 } };
  const clear = { measures: { "structure.node.angle": 0.7, "structure.orbit.boxes": 0, "structure.orbit.lines": 0 } };
  const first = (objective: Objective): number => rankByObjective([inTheWay, clear], objective, STRUCTURE_MEASURES)[0]!.index;

  it("lets the other terms pay for an orbit, until the orbit weighs more", () => {
    expect(objectiveProblems(withOrbitCost(base), STRUCTURE_MEASURES)).toEqual([]);
    expect(withOrbitCost(base).id).toBe("angle+orbit");
    expect(first(base)).toBe(0);
    expect(first(withOrbitCost(base, 0.5))).toBe(0);
    expect(first(withOrbitCost(base, 1))).toBe(1);
  });
});
