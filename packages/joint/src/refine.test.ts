import { describe, expect, it } from "vitest";
import type { Result } from "@mark1russell7/highways";
import type { LayoutInput } from "@mark1russell7/layout-contract";
import { jointCorpus } from "./corpus.ts";
import { CO_BASES, coMiss, routedFacts } from "./co-arms.ts";
import { refineFacts, refineLayout } from "./refine.ts";
import { packEntry, packInputOf, readsLinks } from "./runner.ts";

/** Two boxes with one route that makes a way around. Box `far` keeps the hull open. */
const board: LayoutInput = {
  schema: "layout-input/1",
  id: "refine",
  container: { w: 400, h: 400 },
  boxes: [
    { id: "a", x: 0, y: 0, w: 40, h: 40 },
    { id: "b", x: 200, y: 200, w: 40, h: 40 },
    { id: "far", x: 360, y: 360, w: 40, h: 40, locked: true },
  ],
  edges: [{ id: "e", source: "a", target: "b" }],
} as unknown as LayoutInput;
const way: Result = { routes: [{ edge: "e", points: [{ x: 40, y: 20 }, { x: 120, y: 20 }, { x: 120, y: 220 }, { x: 200, y: 220 }] }] } as unknown as Result;

describe("refineLayout", () => {
  it("makes a route shorter, keeps its bends and keeps each end on its box", () => {
    const next = refineLayout(board, way);
    const [before, after] = next.length;
    expect(before).toBeCloseTo(360);
    expect(after).toBeLessThan(before / 2);
    const points = next.result.routes[0]!.points;
    const [a, b] = next.input.boxes;
    expect(points).toHaveLength(4);
    expect(points[0]!.x).toBeCloseTo(a!.x! + 40);
    expect(points[3]!.x).toBeCloseTo(b!.x!);
    expect(points[0]!.y).toBeCloseTo(points[1]!.y);
    expect(points[1]!.x).toBeCloseTo(points[2]!.x);
    expect(next.input.boxes[2]).toMatchObject({ x: 360, y: 360 });
  });

  it("pushes a box that is in the way, and stops at a locked box", () => {
    const row = (locked: boolean): LayoutInput =>
      ({
        ...board,
        container: { w: 400, h: 40 },
        boxes: [
          { id: "a", x: 0, y: 0, w: 40, h: 40, locked: true },
          { id: "c", x: 100, y: 0, w: 40, h: 18, ...(locked ? { locked: true } : {}) },
          { id: "b", x: 300, y: 0, w: 40, h: 40 },
        ],
      }) as unknown as LayoutInput;
    const line = { routes: [{ edge: "e", points: [{ x: 40, y: 38 }, { x: 300, y: 38 }] }] } as unknown as Result;
    const free = refineLayout(row(false), line);
    const held = refineLayout(row(true), line);
    expect(held.input.boxes[1]!.x).toBe(100);
    expect(held.input.boxes[2]!.x!).toBeGreaterThanOrEqual(140);
    expect(free.input.boxes[2]!.x!).toBeLessThan(held.input.boxes[2]!.x! - 30);
  });

  it("refuses a box without a position", () => {
    expect(() => refineLayout({ ...board, boxes: [{ id: "a", w: 1, h: 1 }] } as LayoutInput, way)).toThrow(RangeError);
  });
});

describe("refineFacts", () => {
  const inputs = jointCorpus("joint-v2", { seeds: [1] }).inputs.filter((i) => coMiss(i, 20) === undefined).slice(0, 8);

  it("does not add a hard break, a crossing or a unit of route length on inputs of the corpus", () => {
    // A dense pack has no room, so only a part of the layouts gets shorter routes.
    let shorter = 0;
    for (const input of inputs)
      for (const base of CO_BASES) {
        const start = packEntry(base.pack, packInputOf(input, { links: readsLinks(base.pack) }), 0);
        const facts = routedFacts(input, start, base.router, "base");
        const next = refineFacts(input, facts);
        for (const [rule, breaks] of Object.entries(next.hard)) expect(breaks, `${input.id} ${rule}`).toBeLessThanOrEqual(facts.hard[rule] ?? 0);
        expect(next.measures["route.crossings.pairs"] ?? 0, input.id).toBeLessThanOrEqual(facts.measures["route.crossings.pairs"] ?? 0);
        expect(next.measures["joint.route.length"]!).toBeLessThanOrEqual(facts.measures["joint.route.length"]! + 1e-6);
        if (next.measures["joint.route.length"]! < facts.measures["joint.route.length"]! * 0.99) shorter += 1;
        expect(refineFacts(input, facts).hash).toBe(next.hash);
      }
    expect(shorter).toBeGreaterThanOrEqual(inputs.length / 2);
  });
});
