import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { inputGraph, measureRouteFaults, type Graph, type Result } from "@mark1russell7/highways";
import { countLinksThroughShapes, type LayoutBox, type LayoutInput, type LayoutRecord } from "@mark1russell7/layout-contract";
import { throughCounts, type AnalysisInput } from "./analysis.ts";
import { jointInput, SET_V3, shapeSpecs } from "./corpus.ts";
import { jointRegistry } from "./families.ts";
import { jointMeasures, placementFacts, shapeArea } from "./joint-measures.ts";
import { passThroughOf, THROUGH } from "./pass-through.ts";
import { packedInput, packEntry, packInputOf, routerEntryOf, routerOf, runInput } from "./runner.ts";

const disc = (id: string, x: number, y: number, r: number): LayoutBox => ({ id, x, y, w: 2 * r, h: 2 * r, shape: { kind: "circle", cx: r, cy: r, r } });

const graphOf = (input: LayoutInput): Graph => inputGraph(input as unknown as Parameters<typeof inputGraph>[0]);
/** The routes through a box by the router engine, and by the contract on the true shapes. */
const counts = (input: LayoutInput, result: Result): { engine: number; contract: number } => {
  const ends = new Map(input.edges!.map((e) => [e.id, e]));
  return { engine: measureRouteFaults(graphOf(input), result).through, contract: countLinksThroughShapes(input.boxes, result.routes.map((r) => ({ source: ends.get(r.edge)!.source, target: ends.get(r.edge)!.target, points: r.points }))) };
};

describe("route.through on a board with circles", () => {
  /** Three circles in a row, with a link from the first to the last. */
  const row = { id: "row", boxes: [disc("a", 0, 0, 10), disc("m", 40, 0, 10), disc("b", 80, 0, 10)], edges: [{ id: "e", source: "a", target: "b" }] } as unknown as LayoutInput;
  const through = (points: readonly (readonly [number, number])[]): { engine: number; contract: number } => counts(row, { routes: [{ edge: "e", points: points.map(([x, y]) => ({ x, y })) }] } as unknown as Result);

  it("counts a route through the circle, and not a route through a corner of its box only", () => {
    expect(through([[10, 10], [90, 10]])).toEqual({ engine: 1, contract: 1 });
    expect(through([[10, 10], [30, 1.5], [70, 1.5], [90, 10]])).toEqual({ engine: 1, contract: 1 });
    // The route cuts the corner of the box of m at (41, 1), outside of the circle.
    expect(through([[10, 10], [36, 6], [44, -2], [90, 10]])).toEqual({ engine: 0, contract: 0 });
  });

  it("is the count of the contract by the true shape on each circle board of joint-v3 (rule version 2)", () => {
    const registry = jointRegistry(SET_V3);
    let below = 0;
    for (const spec of shapeSpecs().filter((s) => s.generator === "circle-scattered" && s.params["containerShape"] === "rect"))
      for (const seed of [1, 2]) {
        const { input } = jointInput(spec, seed, SET_V3, registry);
        const output = packEntry({ id: "hole-degree", strategy: "hole-degree", options: {} }, packInputOf(input), seed);
        const packed = packedInput(input, output, "hole-degree").input;
        const flat = { ...packed, boxes: packed.boxes.map(({ shape: _shape, ...b }) => b) } as LayoutInput;
        for (const router of ["straight", "corners", "perimeter"]) {
          const result = routerOf(routerEntryOf(router)).route(graphOf(packed));
          const { engine, contract } = counts(packed, result);
          expect(engine, `${input.id} ${router}`).toBe(contract);
          if (engine < counts(flat, result).engine) below += 1;
        }
      }
    // Without the shapes, some boards have a higher count. Thus the equal counts are not the counts by the box.
    expect(below).toBeGreaterThan(0);
  });
});

describe("the area of the joint measures", () => {
  it("is the area of the circle, so joint.fill of one circle is a quarter of pi", () => {
    expect(jointMeasures(placementFacts([disc("a", 0, 0, 10)], []), [], 0)["joint.fill"]).toBeCloseTo(Math.PI / 4, 12);
  });

  it("keeps the product w by h of each rectangle, to the bit", async () => {
    const side = fc.double({ min: 0.001, max: 1e6, noNaN: true });
    await fc.assert(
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
    expect(passThroughOf(rec({ "route.no-pass-through": 7 }, { [THROUGH]: 2 }, ["circle"]))).toEqual({ faults: 2, byBox: 7 });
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
    for (const r of records) expect(rows.find((x) => x.router === r.strategy.split("+")[1])!.breaks).toBe(r.measures[THROUGH]);
    // A record with only the count by the box gives no row.
    const old = records.map((r) => ({ ...r, measures: Object.fromEntries(Object.entries(r.measures).filter(([k]) => k !== THROUGH)) }));
    expect(throughCounts(old, inputs)).toEqual([]);
  });
});
