import { countOutside, grow, placedRect, rectInRegion, type LayoutInput, type Region } from "@mark1russell7/layout-contract";
import type { Result } from "@mark1russell7/highways";
import { describe, expect, it } from "vitest";
import { compactId, compactRun } from "./compact-run.ts";
import { compactLayout, compactMiss } from "./compact.ts";
import { jointCorpus, SET_V2 } from "./corpus.ts";
import { laneEntries } from "./lanes.ts";
import { refineLayout, refineMiss } from "./refine.ts";
import { pairRuns, type PairRun } from "./runner.ts";

/** Two boxes with 200 units between them, a third box below, and a route with a step between the first two. */
const FAR: LayoutInput = {
  schema: "layout-input/1",
  id: "far",
  gap: 10,
  boxes: [
    { id: "a", x: 0, y: 0, w: 40, h: 40 },
    { id: "b", x: 240, y: 0, w: 40, h: 40 },
    { id: "c", x: 0, y: 140, w: 40, h: 40 },
  ],
  edges: [
    { id: "ab", source: "a", target: "b" },
    { id: "ac", source: "a", target: "c" },
  ],
};

const FAR_ROUTES: Result = {
  routes: [
    { edge: "ab", points: [{ x: 40, y: 10 }, { x: 140, y: 10 }, { x: 140, y: 30 }, { x: 240, y: 30 }] },
    { edge: "ac", points: [{ x: 20, y: 40 }, { x: 20, y: 140 }] },
  ],
};

/** This function gives the direction signs of each segment of each route. A difference of 1e-6 units or less has the sign 0. */
function signs(result: Result): string[] {
  const sign = (d: number): string => (d > 1e-6 ? "+" : d < -1e-6 ? "-" : "0");
  return result.routes.map((r) => `${r.edge}:${r.points.slice(1).map((p, i) => sign(p.x - r.points[i]!.x) + sign(p.y - r.points[i]!.y)).join(" ")}`);
}

/** This function gives the base pair and the lane pairs with one gap on the small inputs of joint-v2. Such a pair has free room between its boxes. */
function layouts(): { readonly input: LayoutInput; readonly run: PairRun }[] {
  const { manifest, inputs } = jointCorpus(SET_V2);
  const lanes = laneEntries().filter((l) => l.id === "lanes-max.rows.corners" || l.id === "lanes-sides2.maxrects-cp.portfolio");
  return inputs.flatMap((input, i) => {
    if (input.boxes.length > 12 || (input.edges?.length ?? 0) > 20) return [];
    return [...pairRuns(input, manifest.inputs[i]!.cell as Readonly<Record<string, unknown>> | undefined, { pairs: ["rows+corners"], lanes })].map((run) => ({ input, run }));
  });
}

describe("compactLayout", () => {
  it("moves the boxes and the routes together to the least distances", () => {
    const { input, result, saved, moved } = compactLayout(FAR, FAR_ROUTES);
    // The boxes a and b keep the gap of 10. The step of the route needs 5 units to each box.
    expect(input.boxes.map((b) => [b.id, b.x, b.y])).toEqual([["a", 0, 0], ["b", 50, 0], ["c", 0, 50]]);
    expect(result.routes[0]!.points).toEqual([{ x: 40, y: 10 }, { x: 45, y: 10 }, { x: 45, y: 30 }, { x: 50, y: 30 }]);
    expect(result.routes[1]!.points).toEqual([{ x: 20, y: 40 }, { x: 20, y: 50 }]);
    expect(saved).toEqual({ w: 190, h: 90 });
    expect(moved).toBe(2);
  });

  it("gives the space of each lane to a channel with two lanes", () => {
    const step = (x: number, y: number): { x: number; y: number }[] => [{ x: 40, y }, { x, y }, { x, y: y + 20 }, { x: 240, y: y + 20 }];
    const input = { ...FAR, edges: [{ id: "p", source: "a", target: "b" }, { id: "q", source: "a", target: "b" }] };
    const { input: next, result } = compactLayout(input, { routes: [{ edge: "p", points: step(150, 5) }, { edge: "q", points: step(120, 15) }] });
    // 5 units to the box a, 4 units between the lanes, and 5 units to the box b.
    expect(next.boxes[1]!.x).toBe(54);
    expect(result.routes.map((r) => r.points[1]!.x)).toEqual([49, 45]);
    // The option also holds for the two ends of a segment: 20 units to the first lane, 20 between the lanes, and 20 to the box b.
    expect(compactLayout(input, { routes: [{ edge: "p", points: step(150, 5) }, { edge: "q", points: step(120, 15) }] }, { space: 20 }).input.boxes[1]!.x).toBe(100);
  });

  it("does not move a locked box, and stops at an obstacle", () => {
    const locked: LayoutInput = { ...FAR, boxes: FAR.boxes.map((b) => (b.id === "b" ? { ...b, locked: true } : b)) };
    expect(compactLayout(locked, FAR_ROUTES).input.boxes[1]!.x).toBe(240);
    const walled: LayoutInput = { ...FAR, obstacles: [{ id: "o", region: { kind: "rect", x: 100, y: 50, w: 20, h: 60 } }], boxes: [...FAR.boxes, { id: "d", x: 200, y: 60, w: 20, h: 20 }] };
    const { input } = compactLayout(walled, FAR_ROUTES);
    expect(input.boxes[3]!.x).toBeGreaterThanOrEqual(120);
    expect(input.obstacles).toEqual(walled.obstacles);
  });

  it("moves the trunk of a bundle and the points of a run with the routes, and drops the old room and levels", () => {
    const trunk = [{ x: 40, y: 10 }, { x: 140, y: 10 }];
    const shared: Result = {
      ...FAR_ROUTES,
      levels: [],
      bundles: [{ id: "k", key: "k", node: "a", edges: ["ab"], trunk, room: { left: 1, right: 1 } }],
      runs: [{ id: "r", key: "r", edges: ["ab"], points: trunk.toReversed(), room: { left: 1, right: 1 } }],
    };
    const { result } = compactLayout(FAR, shared);
    expect(result).not.toHaveProperty("levels");
    expect(result.bundles).toEqual([{ id: "k", key: "k", node: "a", edges: ["ab"], trunk: [{ x: 40, y: 10 }, { x: 45, y: 10 }] }]);
    expect(result.runs).toEqual([{ id: "r", key: "r", edges: ["ab"], points: [{ x: 45, y: 10 }, { x: 40, y: 10 }] }]);
    const lost: Result = { ...shared, runs: [{ id: "r", key: "r", edges: ["ab"], points: [{ x: 90, y: 90 }] }] };
    expect(() => compactLayout(FAR, lost)).toThrow(/is on no route/);
  });

  it("keeps a box in the shape of its container, with its margins and the inset", () => {
    // The left border of the octagon goes from x 60 at the top to x 0 at y 60. The box b is alone in its row, so only the shape stops it.
    const octagon: Region = { kind: "polygon", points: [[60, 0], [300, 0], [300, 300], [0, 300], [0, 60]] };
    const alone = (container: LayoutInput["container"]): LayoutInput => ({
      schema: "layout-input/1",
      id: "shaped",
      container: container!,
      boxes: [
        { id: "a", x: 0, y: 200, w: 20, h: 20 },
        { id: "b", x: 200, y: 20, w: 20, h: 20, margin: 5 },
      ],
    });
    const none: Result = { routes: [] };
    const free = compactLayout(alone({ fixed: "none" }), none).input.boxes[1]!;
    expect([free.x, free.y]).toEqual([5, 20]);
    // Without room up, the box stops where the corner of its margin box, at y 15, meets the line x + y = 60.
    const held = compactLayout(alone({ fixed: "size", shape: octagon }), none);
    expect(held.input.boxes[1]!.x! - 5 + (held.input.boxes[1]!.y! - 5)).toBeCloseTo(60, 6);
    expect(countOutside(held.input)).toBe(0);
    // The inset moves the stop. The box a is outside the inset now, so the count of the boxes outside stays 1.
    const inset = alone({ fixed: "size", shape: octagon, inset: 4 });
    const next = compactLayout(inset, none).input;
    expect(next.boxes[1]!.x! - 9 + (next.boxes[1]!.y! - 9)).toBeCloseTo(60, 6);
    expect(countOutside(next)).toBe(countOutside(inset));
  });

  it("does not move a circle that is inside a circle container only by its distance", () => {
    const circle = (id: string, x: number, y: number): LayoutInput["boxes"][number] => ({ id, x, y, w: 40, h: 40, shape: { kind: "circle", cx: 20, cy: 20, r: 20 } });
    const input: LayoutInput = {
      schema: "layout-input/1",
      id: "ring",
      container: { fixed: "size", shape: { kind: "circle", cx: 100, cy: 100, r: 100 } },
      boxes: [circle("low", 24, 24), circle("a", 80, 0), circle("b", 0, 80), circle("mid", 100, 100)],
    };
    expect(countOutside(input)).toBe(0);
    const { input: next } = compactLayout(input, { routes: [] });
    expect(countOutside(next)).toBe(0);
    expect(next.boxes.slice(0, 3).map((b) => [b.x, b.y])).toEqual([[24, 24], [80, 0], [0, 80]]);
  });

  it("gives the reason for a layout that it does not take", () => {
    expect(compactMiss(FAR, FAR_ROUTES)).toBeUndefined();
    expect(compactMiss(FAR, FAR_ROUTES, { limit: 5 })).toMatch(/9 parts, above the limit 5/);
    expect(compactMiss({ ...FAR, boxes: FAR.boxes.map((b) => (b.id === "c" ? { ...b, parent: "a" } : b)) }, FAR_ROUTES)).toMatch(/box in another box/);
    expect(() => compactLayout(FAR, FAR_ROUTES, { limit: 5 })).toThrow(RangeError);
    // The refinement moves a box in both directions, so it still refuses a shape.
    const shaped: LayoutInput = { ...FAR, container: { fixed: "size", shape: { kind: "circle", cx: 150, cy: 100, r: 300 } } };
    expect(compactMiss(shaped, FAR_ROUTES)).toBeUndefined();
    expect(refineMiss(FAR, FAR_ROUTES)).toBeUndefined();
    expect(refineMiss(shaped, FAR_ROUTES)).toMatch(/container with a shape/);
    expect(() => refineLayout(shaped, FAR_ROUTES)).toThrow(RangeError);
  });
});

describe("compactRun", () => {
  const cases = layouts();

  it("keeps the shape of each route and the crossings, breaks no hard rule more, and does not grow the hull", () => {
    let smaller = 0;
    let done = 0;
    let shaped = 0;
    for (const { input, run } of cases) {
      const next = compactRun(input, run);
      if (run.record.skipped !== undefined) {
        expect(next.record.skipped).toBe(run.record.skipped);
        continue;
      }
      done += 1;
      const before = run.record.measures;
      const after = next.record.measures;
      const name = `${input.id} ${run.record.strategy}`;
      expect(next.record.strategy, name).toBe(compactId(run.record.strategy));
      expect(after["compact.refused"], name).toBe(0);
      expect(signs(next.result!), name).toEqual(signs(run.result!));
      expect(after["route.crossings.pairs"], name).toBe(before["route.crossings.pairs"]);
      for (const [rule, breaks] of Object.entries(next.record.hard)) expect(breaks, `${name} ${rule}`).toBeLessThanOrEqual(run.record.hard[rule] ?? 0);
      expect(after["pack.area"], name).toBeLessThanOrEqual(before["pack.area"]! + 1e-6);
      if (after["pack.area"]! < before["pack.area"]! * 0.999) smaller += 1;
      const region = input.container?.shape;
      if (region === undefined) continue;
      if (after["compact.moved"]! > 0) shaped += 1;
      const inside = (at: PairRun): boolean[] => at.packed!.input.boxes.map((b) => rectInRegion(region, grow(grow(placedRect(b)!, b.margin), input.container!.inset ?? 0)));
      const was = inside(run);
      inside(next).forEach((now, i) => expect(now || !was[i]!, `${name} ${input.boxes[i]!.id}`).toBe(true));
    }
    expect(done).toBeGreaterThan(20);
    expect(smaller).toBeGreaterThan(5);
    expect(shaped).toBeGreaterThan(5);
  });

  it("gives the same layout for the same pair, and does not change the pair", () => {
    const { input, run } = cases.find(({ run }) => run.record.skipped === undefined && run.record.strategy.startsWith("lanes-max"))!;
    const text = JSON.stringify(run);
    const first = compactRun(input, run, { now: () => 0 });
    expect(JSON.stringify(compactRun(input, run, { now: () => 0 }))).toBe(JSON.stringify(first));
    expect(JSON.stringify(run)).toBe(text);
    expect(first.record.options["compact"]).toMatchObject({ base: run.record.strategy, clearance: 5, space: 4 });
  });

  it("uses the layout of the pair when the compaction breaks a hard rule more", () => {
    // The record of this pair claims fewer breaks than each layout has, so the compaction looks worse than its pair.
    const { input, run } = cases.find(({ run }) => run.record.skipped === undefined && run.record.strategy.startsWith("lanes-max"))!;
    const strict = { ...run, record: { ...run.record, hard: Object.fromEntries(Object.keys(run.record.hard).map((rule) => [rule, -1])) } };
    const next = compactRun(input, strict);
    expect(next.record.measures["compact.refused"]).toBe(1);
    expect(next.record.outputHash).toBe(run.record.outputHash);
    expect(next.record.measures["compact.moved"]).toBe(0);
  });

  it("gives a skipped record for a pair without routes", () => {
    const { input, run } = cases[0]!;
    const { result: _result, ...bare } = run;
    expect(compactRun(input, bare).record.skipped).toBe(run.record.skipped ?? "The pair has no routes to compact.");
    expect(compactRun(input, bare).record.measures).toEqual({});
  });
});
