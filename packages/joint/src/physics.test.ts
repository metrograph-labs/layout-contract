import { type LayoutInput, packHard, type PackOutput } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import { CO_BASES, coMiss, pullAfterPack } from "./co-arms.ts";
import { jointCorpus } from "./corpus.ts";
import { LENGTH_TERM, STRESS_TERM } from "./energy.ts";
import { PHYSICS_METHODS, physicsLayout, physicsStability, STRESS_METHOD } from "./physics.ts";
import { packEntry, packInputOf } from "./runner.ts";
import { energyOfPack } from "./turn-pass.ts";

const INPUTS: readonly LayoutInput[] = jointCorpus("joint-v2", { seeds: [1] }).inputs.filter((i) => coMiss(i, 30) === undefined).slice(0, 6);
const PACK = CO_BASES[1]!.pack;
const startOf = (input: LayoutInput): PackOutput => packEntry(PACK, packInputOf(input), input.seed ?? 0);
const breaks = (input: LayoutInput, output: PackOutput): number => Object.values(packHard(input, output)).reduce((s, v) => s + v, 0);

/** A path of boxes with links between neighbours, in a frame with a free size. */
const path = (count: number): LayoutInput => ({
  schema: "layout-input/1",
  id: `path-${count}`,
  seed: 1,
  container: { fixed: "none" },
  boxes: Array.from({ length: count }, (_, i) => ({ id: `b${i}`, w: 20, h: 20, margin: 2 })),
  edges: Array.from({ length: count - 1 }, (_, i) => ({ id: `e${i}`, source: `b${i}`, target: `b${i + 1}` })),
});

describe("physicsLayout", () => {
  it.each(PHYSICS_METHODS.map((m) => [m.id, m] as const))("gives a legal layout with less stress by %s, and the same one two times", (_id, method) => {
    expect(INPUTS.length).toBe(6);
    let [before, after] = [0, 0];
    for (const input of INPUTS) {
      const start = startOf(input);
      const { output, skipped, settledBy } = physicsLayout(input, start, method, { steps: 1000 });
      expect(skipped).toBeUndefined();
      expect(settledBy).toMatch(/^(force|moves)$/);
      expect(output.trace?.at(-1)).toEqual({ id: "physics", measures: { "physics.force": settledBy === "force" ? 1 : 0 } });
      expect(output.placements.map((p) => p.id)).toEqual(start.placements.map((p) => p.id));
      expect(breaks(input, output)).toBeLessThanOrEqual(breaks(input, start));
      expect(physicsLayout(input, start, method, { steps: 1000 }).output).toEqual(output);
      before += energyOfPack(input, start, STRESS_TERM);
      after += energyOfPack(input, output, STRESS_TERM);
    }
    expect(after).toBeLessThan(before);
  });

  it("uses the room for a layout that the frame of the packer has no room for", () => {
    const input = path(9);
    const start = startOf(input);
    const wide = physicsLayout(input, start, STRESS_METHOD, { room: 3 });
    expect(wide.settledBy).toBe("force");
    expect(energyOfPack(input, wide.output, STRESS_TERM)).toBeLessThan(energyOfPack(input, start, STRESS_TERM));
    expect(breaks(input, wide.output)).toBe(0);
  });

  it("keeps a locked box at its place", () => {
    const free = path(8);
    const input: LayoutInput = { ...free, boxes: free.boxes.map((b, i) => (i === 0 ? { ...b, locked: true, x: 10, y: 10 } : b)) };
    const start = startOf(input);
    for (const room of [1, 3])
      for (const method of PHYSICS_METHODS) expect(physicsLayout(input, start, method, { room, steps: 500 }).output.placements.find((p) => p.id === "b0")).toMatchObject({ x: 10, y: 10 });
  });

  it("gives the start back with the reason", () => {
    const input = path(4);
    const start = startOf(input);
    expect(physicsLayout({ ...input, obstacles: [{ id: "o", region: { kind: "rect", x: 0, y: 0, w: 1, h: 1 } }] }, start, STRESS_METHOD)).toMatchObject({ output: start, skipped: expect.stringMatching(/obstacles/) });
    const one = path(1);
    expect(physicsLayout(one, startOf(one), STRESS_METHOD).skipped).toMatch(/fewer than 2/);
  });

  it("refuses a room below 1", () => {
    const input = path(3);
    for (const room of [0.5, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => physicsLayout(input, startOf(input), STRESS_METHOD, { room })).toThrow(RangeError);
  });
});

describe("physicsStability", () => {
  it("moves the boxes less with the warm start on an input with room", () => {
    const { cold, warm } = physicsStability(path(16), PACK, STRESS_METHOD, { room: 3 })!;
    expect(warm).toBeLessThan(cold);
    expect(physicsStability(path(16), PACK, STRESS_METHOD, { room: 3 })).toEqual({ cold, warm });
  });

  it("gives no value for an input without a change pair", () => {
    expect(physicsStability(path(1), PACK, STRESS_METHOD)).toBeUndefined();
  });
});

describe("pullAfterPack", () => {
  it("makes the links shorter in the frame of the packer and breaks no rule more", () => {
    const kinds = new Set<string>();
    let [before, after] = [0, 0];
    for (const input of INPUTS) {
      const start = startOf(input);
      const output = pullAfterPack(input, start, PACK);
      kinds.add(input.container?.fixed ?? "none");
      expect(output.size).toEqual(start.size);
      expect(output.overflow).toEqual(start.overflow);
      expect(breaks(input, output)).toBeLessThanOrEqual(breaks(input, start));
      const [a, b] = [energyOfPack(input, start, LENGTH_TERM), energyOfPack(input, output, LENGTH_TERM)];
      before += a;
      after += b;
    }
    expect(kinds).toContain("none");
    expect(after).toBeLessThan(before);
  });
});
