import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { LayoutBox, LayoutEdge, LayoutRecord } from "@mark1russell7/layout-contract";
import { throughCounts, type AnalysisInput } from "./analysis.ts";
import { jointInput, SET_V3, shapeSpecs } from "./corpus.ts";
import { jointRegistry } from "./families.ts";
import { jointMeasures, placementFacts, shapeArea } from "./joint-measures.ts";
import { passThroughOf, THROUGH_SHAPE } from "./pass-through.ts";
import { runInput } from "./runner.ts";

const disc = (id: string, x: number, y: number, r: number): LayoutBox => ({ id, x, y, w: 2 * r, h: 2 * r, shape: { kind: "circle", cx: r, cy: r, r } });
const square = (id: string, x: number, y: number, w: number): LayoutBox => ({ id, x, y, w, h: w });
const edge: LayoutEdge = { id: "e", source: "a", target: "b" };
/** Three circles in a row, with a link from the first to the last. */
const row: readonly LayoutBox[] = [disc("a", 0, 0, 10), disc("m", 40, 0, 10), disc("b", 80, 0, 10)];
const values = (boxes: readonly LayoutBox[], points: readonly (readonly [number, number])[]): Record<string, number> =>
  jointMeasures(placementFacts(boxes, [edge]), [{ edge: "e", points: points.map(([x, y]) => ({ x, y })) }], 1);

describe("route.through.shape", () => {
  it("counts a route through the circle, and not a route through a corner of its box only", () => {
    expect(values(row, [[10, 10], [90, 10]])[THROUGH_SHAPE]).toBe(1);
    // The route cuts the corner of the box of m at (41, 1), outside of the circle.
    expect(values(row, [[10, 10], [30, 1.5], [70, 1.5], [90, 10]])[THROUGH_SHAPE]).toBe(1);
    expect(values(row, [[10, 10], [36, 6], [44, -2], [90, 10]])[THROUGH_SHAPE]).toBe(0);
  });

  it("is lower for a route around the circle, and its partner joint.route.length is then higher", () => {
    const through = values(row, [[10, 10], [90, 10]]);
    const around = values(row, [[10, 10], [10, -5], [90, -5], [90, 10]]);
    expect(around[THROUGH_SHAPE]).toBe(0);
    expect(around["joint.route.length"]!).toBeGreaterThan(through["joint.route.length"]!);
  });

  it("is absent on a board with no circle, and on a board with no edge", () => {
    expect(values([square("a", 0, 0, 20), square("m", 40, 0, 20), square("b", 80, 0, 20)], [[10, 10], [90, 10]])).not.toHaveProperty([THROUGH_SHAPE]);
    expect(jointMeasures(placementFacts(row, []), [], 0)).not.toHaveProperty([THROUGH_SHAPE]);
  });
});

describe("the area of the joint measures", () => {
  it("is the area of the circle, so joint.fill of one circle is a quarter of pi", () => {
    expect(jointMeasures(placementFacts([disc("a", 0, 0, 10)], []), [], 0)["joint.fill"]).toBeCloseTo(Math.PI / 4, 12);
  });

  it("keeps the product w by h of each rectangle, to the bit", () => {
    const side = fc.double({ min: 0.001, max: 1e6, noNaN: true });
    fc.assert(
      fc.property(fc.array(fc.tuple(side, side, side, side), { minLength: 1, maxLength: 20 }), (list) => {
        const boxes = list.map(([x, y, w, h], i) => ({ id: `b${i}`, x, y, w, h }));
        expect(placementFacts(boxes, []).area).toBe(boxes.reduce((s, b) => s + b.w * b.h, 0));
      }),
    );
  });

  it("counts a shape with no exact area by its box", () => {
    expect(shapeArea({ id: "f", w: 4, h: 6, shape: { kind: "ellipse", cx: 2, cy: 3, rx: 2, ry: 3 } })).toBe(24);
  });
});

describe("passThroughOf", () => {
  const rec = (hard: Record<string, number>, measures: Record<string, number>, shapes?: LayoutRecord["shapes"]): Pick<LayoutRecord, "hard" | "measures" | "shapes"> => ({ hard, measures, ...(shapes === undefined ? {} : { shapes }) });

  it("takes the count of the router on a record of rectangles", () => {
    expect(passThroughOf(rec({ "route.no-pass-through": 3 }, {}))).toEqual({ faults: 3 });
    expect(passThroughOf(rec({}, {}))).toEqual({ faults: 0 });
  });

  it("takes the count of the true shape on a circle record, and gives no fault count without it", () => {
    expect(passThroughOf(rec({ "route.no-pass-through": 7 }, { [THROUGH_SHAPE]: 2 }, ["circle"]))).toEqual({ faults: 2, byBox: 7 });
    expect(passThroughOf(rec({ "route.no-pass-through": 7 }, {}, ["circle"]))).toEqual({ faults: undefined, byBox: 7 });
  });
});

describe("a circle input of joint-v3", () => {
  const registry = jointRegistry(SET_V3);
  const spec = shapeSpecs().find((s) => s.generator === "circle-scattered" && s.params["containerShape"] === "rect")!;
  const { input, entry } = jointInput(spec, 1, SET_V3, registry);
  const records = runInput(input, entry.cell, { packs: [{ id: "hole-degree", strategy: "hole-degree", options: {} }], routers: ["straight", "corners", "perimeter"], corpus: SET_V3 });

  it("has the count of the true shape on each routed record, at most the count by the box", () => {
    for (const r of records) {
      expect(r.skipped, r.strategy).toBeUndefined();
      const { faults, byBox } = passThroughOf(r);
      expect(faults, r.strategy).toBeTypeOf("number");
      expect(faults!, r.strategy).toBeLessThanOrEqual(byBox!);
    }
  });

  it("goes into the counts of the report by the true shape", () => {
    const inputs: AnalysisInput[] = [{ id: input.id, seed: 1, cell: entry.cell } as unknown as AnalysisInput];
    const rows = throughCounts(records, inputs);
    for (const r of records) expect(rows.find((x) => x.router === r.strategy.split("+")[1])!.breaks).toBe(r.measures[THROUGH_SHAPE]);
    // A record with only the count by the box gives no row.
    const old = records.map((r) => ({ ...r, measures: Object.fromEntries(Object.entries(r.measures).filter(([k]) => k !== THROUGH_SHAPE)) }));
    expect(throughCounts(old, inputs)).toEqual([]);
  });
});
