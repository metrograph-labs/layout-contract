import { candidateOfRecord, JOINT_MEASURES, MEASURE_REGISTRY, OBJECTIVE_SCHEMA, rankByObjective, type LayoutInput } from "@mark1russell7/layout-contract";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { PACK_ENTRIES, pairRuns } from "./runner.ts";
import { changeInput, pairStability, STABILITY_CHANGES, STABILITY_RESIZE, stabilityMeasures, type StabilityOutput } from "./pair-stability.ts";

const SEED = 661;
const input: LayoutInput = {
  schema: "layout-input/1",
  id: "test/five/s3",
  seed: 3,
  hash: "0123456789abcdef",
  container: { fixed: "width", w: 90 },
  gap: 4,
  boxes: ["a", "b", "c", "d", "e"].map((id, i) => ({ id, w: 20 + 4 * i, h: 10 + 3 * i })),
  edges: [
    { id: "e0", source: "a", target: "b" },
    { id: "e1", source: "b", target: "c" },
    { id: "e2", source: "a", target: "e" },
  ],
};
const entry = (id: string) => PACK_ENTRIES.find((p) => p.id === id)!;

describe("changeInput", () => {
  it("changes one box, and names the base and the change", () => {
    for (const change of STABILITY_CHANGES) {
      const next = changeInput(input, change)!;
      expect(next).toMatchObject({ id: `${input.id}~${change}`, base: input.id, change });
      expect(next.hash).toBeUndefined();
      expect(changeInput(input, change)).toEqual(next);
    }
    const added = changeInput(input, "add")!;
    expect(added.boxes.slice(0, 5)).toEqual(input.boxes);
    expect(added.edges).toHaveLength(4);
    expect(added.edges![3]!.target).toBe(added.boxes[5]!.id);
    const sized = changeInput(input, "resize")!.boxes.filter((b, i) => b.w !== input.boxes[i]!.w);
    expect(sized).toHaveLength(1);
    expect(sized[0]!.w).toBe(input.boxes.find((b) => b.id === sized[0]!.id)!.w * STABILITY_RESIZE);
  });

  it("removes the edges and the pair gaps of the removed box", () => {
    for (let seed = 0; seed < 12; seed++) {
      const next = changeInput({ ...input, pairGaps: [{ a: "a", b: "b", gap: 9 }, { a: "c", b: "d", gap: 7 }] }, "remove", seed)!;
      const ids = new Set(next.boxes.map((b) => b.id));
      expect(ids.size).toBe(4);
      for (const e of next.edges!) expect(ids.has(e.source) && ids.has(e.target)).toBe(true);
      for (const g of next.pairGaps!) expect(ids.has(g.a) && ids.has(g.b)).toBe(true);
    }
  });

  it("gives no variant for an input without a free box", () => {
    expect(changeInput({ ...input, boxes: input.boxes.map((b) => ({ ...b, locked: true, x: 0, y: 0 })) }, "resize")).toBeUndefined();
    expect(changeInput({ ...input, boxes: input.boxes.slice(0, 1), edges: [] }, "remove")).toBeUndefined();
  });

  it("does not use the id of a box of the input for the new box", () => {
    const next = changeInput({ ...input, boxes: [...input.boxes, { id: "stability-box", w: 9, h: 9 }] }, "add")!;
    expect(new Set(next.boxes.map((b) => b.id)).size).toBe(7);
  });
});

describe("stabilityMeasures", () => {
  const base: StabilityOutput = {
    boxes: [
      { id: "a", x: 0, y: 0, w: 10, h: 10 },
      { id: "b", x: 50, y: 0, w: 10, h: 10 },
    ],
    routes: [{ edge: "e", points: [{ x: 10, y: 5 }, { x: 50, y: 5 }] }],
  };

  it("gives the mean move in widths, and the share of the moves above the threshold", () => {
    const changed: StabilityOutput = {
      boxes: [
        { id: "a", x: 0, y: 0, w: 10, h: 10 },
        { id: "b", x: 80, y: 40, w: 10, h: 10 },
        { id: "new", x: 0, y: 80, w: 10, h: 10 },
      ],
      routes: [{ edge: "e", points: [{ x: 10, y: 5 }, { x: 80, y: 45 }] }],
    };
    // The moves are 0, 50 and 50 units, and the width is 100.
    const m = stabilityMeasures(base, changed, 100);
    expect(m["joint.stability.mean"]).toBeCloseTo(1 / 3, 12);
    expect(m["joint.stability.moved"]).toBeCloseTo(2 / 3, 12);
  });

  it("counts a reversed route as moved, though its points are the same", () => {
    const m = stabilityMeasures(base, { ...base, routes: [{ edge: "e", points: [...base.routes[0]!.points].reverse() }] }, 100);
    expect(m["joint.stability.mean"]).toBeCloseTo(0.4 / 3, 12);
  });

  it("does not count a move at the threshold, and gives 0 when nothing stays", () => {
    const moved = { boxes: [{ ...base.boxes[0]!, x: 1 }], routes: [] };
    expect(stabilityMeasures(base, moved, 100)).toEqual({ "joint.stability.mean": 0.01, "joint.stability.moved": 0 });
    expect(stabilityMeasures(base, { boxes: [], routes: [] }, 100)).toEqual({ "joint.stability.mean": 0, "joint.stability.moved": 0 });
    expect(() => stabilityMeasures(base, base, 0)).toThrow(RangeError);
  });

  it("is 0 for the same output, symmetric, and free of the scale of the board", async () => {
    const at = fc.record({ x: fc.integer({ min: 0, max: 300 }), y: fc.integer({ min: 0, max: 300 }) });
    const output = fc.array(fc.tuple(at, at, at), { minLength: 1, maxLength: 6 }).map((rows): StabilityOutput => ({
      boxes: rows.map(([p], i) => ({ id: `b${i}`, ...p, w: 10, h: 10 })),
      routes: rows.map(([, p, q], i) => ({ edge: `e${i}`, points: [p, q] })),
    }));
    const scaled = (o: StabilityOutput): StabilityOutput => ({
      boxes: o.boxes.map((b) => ({ ...b, x: b.x! * 4, y: b.y! * 4 })),
      routes: o.routes.map((r) => ({ edge: r.edge, points: r.points.map((p) => ({ x: p.x * 4, y: p.y * 4 })) })),
    });
    await fc.assert(
      fc.property(output, output, (a, b) => {
        const m = stabilityMeasures(a, b, 300);
        expect(stabilityMeasures(a, a, 300)["joint.stability.mean"]).toBe(0);
        expect(stabilityMeasures(b, a, 300)["joint.stability.mean"]).toBeCloseTo(m["joint.stability.mean"], 9);
        expect(stabilityMeasures(scaled(a), scaled(b), 1200)["joint.stability.mean"]).toBeCloseTo(m["joint.stability.mean"], 9);
        expect(m["joint.stability.moved"]).toBeLessThanOrEqual(1);
      }),
      { seed: SEED, numRuns: 100 },
    );
  });
});

describe("pairStability", () => {
  it("runs the two stages on the base and on each change", () => {
    const s = pairStability(input, undefined, entry("rows"), "corners");
    expect(Object.keys(s.byChange)).toEqual([...STABILITY_CHANGES]);
    expect(s.skipped).toEqual({});
    // The strategy rows keeps the input order, so a new last box moves no box that stays.
    expect(s.byChange.resize!["joint.stability.mean"]).toBeGreaterThan(0);
    expect(s.measures["joint.stability.mean"]).toBeCloseTo(STABILITY_CHANGES.reduce((x, c) => x + s.byChange[c]!["joint.stability.mean"], 0) / 3, 12);
    expect(pairStability(input, undefined, entry("rows"), "corners")).toEqual(s);
  });

  it("gives the reason of a change that has no value", () => {
    const one: LayoutInput = { ...input, boxes: input.boxes.slice(0, 1), edges: [] };
    const s = pairStability(one, undefined, entry("rows"), "straight", { changes: ["remove"] });
    expect(s.measures).toEqual({});
    expect(s.skipped.remove).toContain("no free box");
  });

  it("gives values that an objective can rank with the other measures", () => {
    const packs = [entry("rows"), entry("maxrects-bssf")];
    const candidates = packs.map((p) => {
      const record = [...pairRuns(input, undefined, { packs: [p], routers: ["corners"] })][0]!.record;
      const c = candidateOfRecord(record);
      return { ...c, measures: { ...c.measures, ...pairStability(input, undefined, p, "corners").measures } };
    });
    const objective = { schema: OBJECTIVE_SCHEMA, id: "stable", tiers: [{ terms: [{ measure: "joint.stability.mean" }] }] } as const;
    const ranks = rankByObjective(candidates, objective, MEASURE_REGISTRY);
    const [best, last] = ranks.map((r) => candidates[r.index]!.measures["joint.stability.mean"]!);
    expect(ranks.every((r) => r.missing.length === 0)).toBe(true);
    expect(best!).toBeLessThanOrEqual(last!);
  });

  it("computes each stability measure of the contract", () => {
    const ids = JOINT_MEASURES.map((m) => m.id).filter((id) => id.startsWith("joint.stability."));
    expect(Object.keys(stabilityMeasures({ boxes: [], routes: [] }, { boxes: [], routes: [] }, 1)).sort()).toEqual([...ids].sort());
  });
});
