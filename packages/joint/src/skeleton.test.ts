import { overlapOf, type LayoutInput, type LayoutRecord } from "@mark1russell7/layout-contract";
import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { analyze, laneRows, reportMarkdown, type AnalysisInput } from "./analysis.ts";
import { chosenOptions } from "./cover.ts";
import { isIterPack, isLanePack, laneNeed, laneParts } from "./lanes.ts";
import { PACK_ENTRIES, pairRuns, runInput } from "./runner.ts";
import { corridorObstacles, corridorUse, growOf, isSkeletonPack, leastMargin, SKETCH_CELLS, skeletonEntries, skeletonOf, type SketchBox, type SketchEdge, type Skeleton } from "./skeleton.ts";

/** A board of `columns` by `rows` boxes of 40 by 40, with 50 units from one box to the next. The id of a box is its column and its row. */
function board(columns: number, rows: number): SketchBox[] {
  const at = (i: number): { x: number; y: number } => ({ x: (i % columns) * 50, y: Math.floor(i / columns) * 50 });
  return Array.from({ length: columns * rows }, (_, i) => ({ id: `${i % columns}.${Math.floor(i / columns)}`, box: { ...at(i), w: 40, h: 40 } }));
}

/** This function gives `n` edges between two boxes. */
const times = (n: number, source: string, target: string): SketchEdge[] => Array.from({ length: n }, () => ({ source, target }));

/** This function gives the area of the overlap of each two rectangles of a skeleton. */
function overlapArea(s: Skeleton): number {
  let sum = 0;
  s.rects.forEach((a, i) => {
    for (const b of s.rects.slice(i + 1)) {
      const o = overlapOf(a, b);
      if (o.x > 1e-6 && o.y > 1e-6) sum += o.x * o.y;
    }
  });
  return sum;
}

describe("skeletonEntries", () => {
  it("gives 6 skeleton pairs with ids that parse as lane pairs, and not as iteration pairs", () => {
    const entries = skeletonEntries();
    expect(entries.map((e) => e.id)).toHaveLength(6);
    expect(entries[0]!.id).toBe("lanes-skeleton.rows.corners");
    for (const e of entries) {
      expect(isLanePack(e.id)).toBe(true);
      expect(isSkeletonPack(e.id)).toBe(true);
      expect(isIterPack(e.id)).toBe(false);
      expect(laneParts(e.id)).toEqual({ variant: "lanes-skeleton", pack: e.pack, router: e.router });
    }
    expect(["rows", "lanes-sides.rows.corners", "lanes-iter1.rows.corners"].some(isSkeletonPack)).toBe(false);
  });
});

describe("skeletonOf", () => {
  // 8 by 2 boxes: 390 by 90 units. The largest box permits 4 columns and 1 row.
  const row = board(8, 2);

  it("routes on the lines of the grid, and a line with enough routes becomes a corridor", () => {
    const s = skeletonOf(row, times(3, "0.0", "2.0"));
    expect([s.columns, s.rows]).toEqual([4, 1]);
    // The two cells share the line 1 along y, so the shortest sketch is that one piece.
    expect(s.pieces).toEqual([{ along: "y", line: 1, at: 0, load: 3 }]);
    expect(s.corridors).toBe(1);
    // 3 lanes need 18 units, and the line is at a quarter of 390 units.
    expect(s.rects).toEqual([{ x: 97.5 - laneNeed(3) / 2, y: 0, w: laneNeed(3), h: 90 }]);
  });

  it("gives no corridor for one route, for an edge inside one cell, for an unknown box and for gaps with the space", () => {
    expect(skeletonOf(row, times(1, "0.0", "2.0")).rects).toEqual([]);
    expect(skeletonOf(row, times(5, "0.0", "1.0")).pieces).toEqual([]);
    expect(skeletonOf(row, times(5, "0.0", "no")).pieces).toEqual([]);
    const wide = skeletonOf(row, times(3, "0.0", "4.0"), { side: laneNeed(3) / 2 });
    expect(wide.pieces.some((p) => p.load === 3)).toBe(true);
    expect(wide.rects).toEqual([]);
    expect(skeletonOf([], [])).toEqual({ columns: 0, rows: 0, pieces: [], corridors: 0, rects: [] });
  });

  it("takes the gap and the margins of the two sides from the width", () => {
    expect(skeletonOf(row, times(3, "0.0", "4.0"), { side: 5 }).rects[0]!.w).toBe(laneNeed(3) - 10);
  });

  it("moves the lines after a corridor only in a direction where the container grows", () => {
    // The column 3 has a line on each side of the column 2, and each line gets 2 routes or more.
    const edges = [...times(3, "0.0", "2.0"), ...times(3, "4.0", "6.0")];
    const xs = (grow: boolean): number[] => skeletonOf(row, edges, { grow: { x: grow, y: false } }).rects.map((r) => r.x);
    const w = laneNeed(3);
    expect(xs(false)).toEqual([97.5 - w / 2, 292.5 - w / 2]);
    expect(xs(true)).toEqual([97.5, 292.5 + w]);
    expect(growOf(undefined)).toEqual({ x: true, y: true });
    expect(growOf({ fixed: "size", w: 1, h: 1 })).toEqual({ x: false, y: false });
    expect(growOf({ fixed: "width", w: 1 })).toEqual({ x: false, y: true });
    expect(growOf({ fixed: "height", h: 1 })).toEqual({ x: true, y: false });
  });

  it("shares pieces: a second bundle takes the corridors of the first bundle", () => {
    // Each piece has the same length. Without the lower cost of a used piece, the second bundle adds 5 corridors.
    const first = times(4, "0.0", "11.11");
    const alone = skeletonOf(board(12, 12), first);
    const both = skeletonOf(board(12, 12), [...first, ...times(4, "1.1", "11.8")]);
    expect([both.columns, both.rows]).toEqual([6, 6]);
    expect(alone.corridors).toBe(10);
    expect(both.corridors).toBe(10);
    expect(Math.max(...both.pieces.map((p) => p.load))).toBe(8);
  });

  it("holds its rules on 60 random boards", () => {
    const draw = random(48);
    const pick = (n: number): number => draw.int(0, n - 1);
    for (let k = 0; k < 60; k++) {
      const [columns, rows] = [1 + pick(16), 1 + pick(16)];
      const boxes = board(columns, rows);
      const edges = Array.from({ length: pick(60) }, () => ({ source: boxes[pick(boxes.length)]!.id, target: boxes[pick(boxes.length)]!.id }));
      const options = { side: pick(3) * 5, grow: { x: pick(2) === 1, y: pick(2) === 1 } };
      const s = skeletonOf(boxes, edges, options);
      expect(s).toEqual(skeletonOf(boxes, edges, options));
      expect(Math.max(s.columns, s.rows)).toBeLessThanOrEqual(SKETCH_CELLS);
      expect(overlapArea(s)).toBe(0);
      expect(s.rects.length).toBeGreaterThanOrEqual(s.corridors);
      for (const r of s.rects) expect(Math.min(r.w, r.h), `board ${k}`).toBeGreaterThan(0);
      // Each route is a connected way, so the sum of the loads is at least the count of the edges between two cells.
      const size = (n: number): number => n * 50 - 10;
      const cell = (id: string): string => {
        const [x, y] = id.split(".").map(Number) as [number, number];
        return [Math.floor(((x * 50 + 20) / size(columns)) * s.columns), Math.floor(((y * 50 + 20) / size(rows)) * s.rows)].join(".");
      };
      const far = edges.filter((e) => cell(e.source) !== cell(e.target)).length;
      expect(s.pieces.reduce((n, p) => n + p.load, 0)).toBeGreaterThanOrEqual(far);
    }
  });
});

describe("corridorUse", () => {
  const s: Skeleton = { columns: 2, rows: 1, pieces: [], corridors: 1, rects: [{ x: 10, y: 0, w: 10, h: 100 }, { x: 10, y: 100, w: 10, h: 10 }] };

  it("gives the part of the route length in the corridors, and counts an overlap one time", () => {
    const down = { points: [{ x: 15, y: 0 }, { x: 15, y: 110 }] };
    const outside = { points: [{ x: 50, y: 0 }, { x: 50, y: 110 }] };
    expect(corridorUse(s, [down])).toBeCloseTo(1, 12);
    expect(corridorUse(s, [down, outside])).toBeCloseTo(0.5, 12);
    // The two rectangles grow by 5 units and overlap there. Without the join, the route would count more than its length.
    expect(corridorUse(s, [{ points: [{ x: 22, y: -100 }, { x: 22, y: 100 }] }], 5)).toBeCloseTo(105 / 200, 12);
    expect(corridorUse(s, [{ points: [{ x: 22, y: 0 }, { x: 22, y: 100 }] }])).toBe(0);
    expect(corridorUse(s, [])).toBe(0);
  });
});

describe("leastMargin", () => {
  it("gives the least margin of all sides", () => {
    expect(leastMargin([{ id: "a", w: 1, h: 1, margin: 10 }, { id: "b", w: 1, h: 1, margin: { top: 9, right: 4, bottom: 9, left: 9 } }])).toBe(4);
    expect(leastMargin([{ id: "a", w: 1, h: 1, margin: 10 }, { id: "b", w: 1, h: 1 }])).toBe(0);
    expect(leastMargin([])).toBe(0);
  });
});

/** 24 equal boxes that touch, in a container of a fixed width, with 12 edges from the first row to the last row. */
const wall: LayoutInput = {
  schema: "layout-input/1",
  id: "test/wall/s1",
  seed: 1,
  container: { fixed: "width", w: 260 },
  boxes: Array.from({ length: 24 }, (_, i) => ({ id: `b${i}`, w: 40, h: 40 })),
  edges: Array.from({ length: 12 }, (_, i) => ({ id: `e${i}`, source: `b${i % 6}`, target: `b${18 + ((i * 5) % 6)}` })),
};

describe("runInput with skeleton pairs", () => {
  const packs = PACK_ENTRIES.filter((p) => p.id === "rows");
  const skeletons = skeletonEntries(["rows"], ["corners"]);
  const run = (input: LayoutInput): LayoutRecord[] => runInput(input, undefined, { packs, routers: ["corners"], skeletons });

  it("packs around the corridors, and gives the real routes against the base pair", () => {
    const [base, pair] = Array.from(pairRuns(wall, undefined, { packs, routers: ["corners"], skeletons }));
    const r = pair!.record;
    expect([base!.record.strategy, r.strategy]).toEqual(["rows+corners", "lanes-skeleton.rows.corners+corners"]);
    expect(r.skipped).toBeUndefined();
    expect(r.measures["skeleton.corridors"]).toBeGreaterThan(0);
    expect(r.measures["skeleton.use"]).toBeGreaterThan(0);
    expect(r.measures["skeleton.use"]).toBeLessThanOrEqual(1);
    expect((r.options as { skeleton: { base: string } }).skeleton.base).toBe("rows+corners");
    // The same skeleton from the base pack: no placed box of the second pack is on a corridor.
    const boxes = base!.packed!.input.boxes.map((b) => ({ id: b.id, box: { x: b.x!, y: b.y!, w: b.w, h: b.h } }));
    const s = skeletonOf(boxes, wall.edges!, { grow: growOf(wall.container) });
    expect(corridorObstacles(s)).toHaveLength(s.rects.length);
    expect(s.corridors).toBe(r.measures["skeleton.corridors"]);
    for (const b of pair!.packed!.input.boxes)
      for (const c of s.rects) {
        const o = overlapOf({ x: b.x!, y: b.y!, w: b.w, h: b.h }, c);
        expect(Math.min(o.x, o.y)).toBeLessThanOrEqual(1e-6);
      }
    // The packed input and the hard rules do not have the corridors.
    expect(pair!.packed!.input.obstacles ?? []).toEqual([]);
    expect(r.hard["pack.no-overlap"]).toBe(0);
    // The boxes between two corridors still touch, so the breaks can stay the same.
    expect(r.hard["route.no-pass-through"] ?? 0).toBeLessThanOrEqual(base!.record.hard["route.no-pass-through"] ?? 0);
  });

  it("has the time of 2 packs and 1 route, and gives the same output two times", () => {
    const [, r] = run(wall);
    expect(r!.ms - r!.measures["pack.ms"]!).toBeCloseTo(r!.measures["route.ms"]!, 6);
    expect(r!.deterministic).toBe(true);
    expect(run(wall)[1]!.outputHash).toBe(r!.outputHash);
  });

  it("gives the layout of the base pair when the sketch has no corridor", () => {
    const [base, r] = run({ ...wall, id: "test/quiet/s1", edges: wall.edges!.slice(0, 1) });
    expect(r!.measures["skeleton.corridors"]).toBe(0);
    expect(r!.outputHash).toBe(base!.outputHash);
  });

  it("skips with the reason of the base pack, and stops on an unknown pack entry", () => {
    expect(() => runInput(wall, undefined, { packs, routers: ["corners"], skeletons: skeletonEntries(["no"], ["corners"]) })).toThrow('no pack entry "no"');
    const off = runInput(wall, { containerSize: "no-such-size" }, { packs, routers: ["corners"], skeletons });
    expect(off.map((r) => r.skipped !== undefined)).toEqual([true, true]);
    expect(off[1]!.skipped).toBe(off[0]!.skipped);
  });

  it("does not change the default records", () => {
    const plain = runInput(wall, undefined, { packs, routers: ["corners"] });
    expect(plain).toHaveLength(1);
    expect(plain[0]!.outputHash).toBe(run(wall)[0]!.outputHash);
  });

  it("gives a row against the base pair and a table of the corridors", () => {
    const records = run(wall);
    const inputs: AnalysisInput[] = [{ id: wall.id, spec: "wall", seed: 1, kind: "wall", cell: {} }];
    const rows = laneRows(records, inputs);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.base).toBe("rows+corners");
    expect(rows[0]!.skeleton).toEqual({ corridors: records[1]!.measures["skeleton.corridors"], none: 0, use: records[1]!.measures["skeleton.use"] });
    const report = analyze(records, inputs, {});
    expect(reportMarkdown(report)).toContain("### The corridors of the skeleton pairs");
  });
});

describe("chosenOptions with joint pairs", () => {
  it("takes lane pairs and skeleton pairs, and adds their base pairs", () => {
    const o = chosenOptions(["lanes-skeleton.maxrects-cp.corners+corners", "lanes-sides.rows.corners+corners"]);
    expect(o.skeletons?.map((s) => s.id)).toEqual(["lanes-skeleton.maxrects-cp.corners"]);
    expect(o.lanes?.map((l) => l.id)).toEqual(["lanes-sides.rows.corners"]);
    expect(o.pairs).toEqual(["rows+portfolio", "rows+corners", "maxrects-cp+corners"]);
    expect(chosenOptions(["rows+corners"])).not.toHaveProperty("skeletons");
    expect(() => chosenOptions(["lanes-skeleton.no.corners+corners"])).toThrow("lanes-skeleton.no.corners+corners");
  });
});
