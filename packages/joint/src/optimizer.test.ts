import { edgeStep, type LayoutBox, type LayoutInput, orbitIntrusion, packHard, type PackOutput, type Point, stepRandom } from "@mark1russell7/layout-contract";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { BALANCE_TERM, CROSSINGS_TERM, ENERGY_TERMS, type EnergyTerm, energyProblem, GROUP_TERM, LENGTH_TERM, moveTerm, ORBIT_TERM, OVERLAP_TERM, placesOf, STRESS_TERM } from "./energy.ts";
import { type EnergyMove, LOCAL_MOVES, NUDGE_MOVE, optimizePack, optimizerMiss, SHIFT_MOVE, SWAP_MOVE } from "./optimizer.ts";
import { optimizeFrom, repackMove } from "./optimizer-starts.ts";
import { type PackEntry, packEntry, packInputOf } from "./runner.ts";

const SEED = 68;
const box = (id: string, x: number, y: number, more: Partial<LayoutBox> = {}): LayoutBox => ({ id, x, y, w: 10, h: 10, ...more });
const inputOf = (boxes: readonly LayoutBox[], pairs: readonly (readonly [string, string])[] = [], more: Partial<LayoutInput> = {}): LayoutInput => ({
  schema: "layout-input/1",
  id: "t",
  container: { fixed: "none" },
  boxes,
  edges: pairs.map(([source, target], i) => ({ id: `e${i}`, source, target })),
  ...more,
});
const read = (term: EnergyTerm, input: LayoutInput, size = { w: 100, h: 100 }): number => {
  const problem = energyProblem(input, size);
  return term.prepare(problem)(placesOf(problem));
};
/** This function gives the input without positions, and the output that puts each box at its position. */
const placedAt = (input: LayoutInput, w: number, h: number): { readonly input: LayoutInput; readonly start: PackOutput } => ({
  input: { ...input, boxes: input.boxes.map((b) => (b.locked === true ? b : (({ x: _x, y: _y, ...rest }) => rest)(b))) },
  start: { placements: input.boxes.map((b) => ({ id: b.id, x: b.x!, y: b.y! })), overflow: [], size: { w, h }, moved: [] },
});

/** A chain of `n` boxes of one size on a grid, in a mixed order, so the edges are long. */
function mixedChain(n: number, columns: number, seed: number, more: Partial<LayoutBox> = {}): { readonly input: LayoutInput; readonly start: PackOutput } {
  const random = stepRandom(seed, "mix");
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const boxes = order.map((cell, i) => box(`b${i}`, (cell % columns) * 14 + 2, Math.floor(cell / columns) * 14 + 2, { margin: 2, ...more }));
  return placedAt(inputOf(boxes, Array.from({ length: n - 1 }, (_, i) => [`b${i}`, `b${i + 1}`] as const), { seed }), columns * 14, Math.ceil(n / columns) * 14);
}

describe("the energy terms", () => {
  it("have the value of a small drawing by hand", () => {
    // Two boxes of 10 by 10 give the unit 10. The centers are 30 apart, and one step is between them.
    const two = inputOf([box("a", 0, 0), box("b", 30, 0)], [["a", "b"]]);
    expect(read(STRESS_TERM, two)).toBe(4);
    expect(read(LENGTH_TERM, two)).toBe(3);
    expect(read(OVERLAP_TERM, two)).toBe(0);
    expect(read(OVERLAP_TERM, inputOf([box("a", 0, 0), box("b", 5, 0)]))).toBe(50 / 200);
    expect(read(BALANCE_TERM, two, { w: 40, h: 10 })).toBe(0);
    expect(read(BALANCE_TERM, two, { w: 100, h: 10 })).toBeCloseTo(30 / (Math.hypot(100, 10) / 2), 12);
    expect(read(moveTerm(new Map([["a", { x: 3, y: 4 }]])), two)).toBe(0.5);
    expect(read(moveTerm(new Map()), two)).toBe(0);
    expect(read(GROUP_TERM, two)).toBe(0);
    expect(read(GROUP_TERM, inputOf([box("a", 0, 0, { group: "g" }), box("b", 30, 0, { group: "g" }), box("c", 90, 0, { group: "h" })]))).toBe(1.5);
  });

  it("count a crossing of the straight lines, and none at a common box", () => {
    const corners = [box("a", 0, 0), box("b", 50, 0), box("c", 0, 50), box("d", 50, 50)];
    expect(read(CROSSINGS_TERM, inputOf(corners, [["a", "d"], ["b", "c"]]))).toBe(0.5);
    expect(read(CROSSINGS_TERM, inputOf(corners, [["a", "d"], ["a", "c"]]))).toBe(0);
  });

  it("give two parts of a graph no stress between them", () => {
    expect(read(STRESS_TERM, inputOf([box("a", 0, 0), box("b", 10, 0), box("c", 90, 90)], [["a", "b"]]))).toBe(0);
  });

  it("agree with the orbit measure of the contract", () => {
    const boxes = [box("a", 0, 0, { orbit: 8 }), box("b", 14, 3, { orbit: { top: 1, right: 2, bottom: 9, left: 4 } }), box("c", 12, 18)];
    expect(read(ORBIT_TERM, inputOf(boxes))).toBeCloseTo(orbitIntrusion(boxes as (LayoutBox & Point)[], [])!.boxes, 12);
    expect(read(ORBIT_TERM, inputOf([box("a", 0, 0)]))).toBe(0);
  });

  it("change by the same number in the part of the moved boxes and in the full read", async () => {
    const at = fc.record({ x: fc.integer({ min: 0, max: 90 }), y: fc.integer({ min: 0, max: 90 }) });
    await fc.assert(
      fc.property(fc.array(at, { minLength: 3, maxLength: 8 }), fc.array(fc.tuple(fc.nat(7), fc.nat(7)), { maxLength: 12 }), fc.array(fc.tuple(fc.nat(7), at), { minLength: 1, maxLength: 3 }), (corners, pairs, tries) => {
        const n = corners.length;
        const input = inputOf(corners.map((c, i) => box(`b${i}`, c.x, c.y, { w: 8 + i, orbit: i, group: `g${i % 3}` })), pairs.map(([a, b]) => [`b${a % n}`, `b${b % n}`] as const));
        const problem = energyProblem(input, { w: 100, h: 100 });
        const moved = [...new Set(tries.map(([i]) => i % n))];
        for (const term of [...ENERGY_TERMS, moveTerm(new Map(corners.map((c, i) => [`b${i}`, { x: c.y, y: c.x }])))]) {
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

describe("optimizePack", () => {
  it("makes the edges of a mixed chain much shorter, and gives the same output twice", () => {
    const { input, start } = mixedChain(16, 4, 1);
    const run = optimizePack(input, start);
    expect(run.end.terms["length"]!).toBeLessThan(0.7 * run.start.terms["length"]!);
    expect(run.end.total).toBeLessThan(run.start.total);
    expect(optimizePack(input, start)).toEqual(run);
    expect(run.output).not.toEqual(optimizePack(input, start, { seed: 2 }).output);
    expect(run.output.trace!.at(-1)).toEqual({ id: "optimize", measures: { "optimize.steps": 3200, "optimize.start": run.start.total, "optimize.end": run.end.total } });
    expect(Object.values(run.moves).reduce((s, m) => s + m.tried, 0)).toBe(3200);
  });

  it("keeps each hard rule, each locked box and an energy of at most the start", async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 2, max: 12 }), fc.integer({ min: 1, max: 5 }), fc.integer({ min: 0, max: 999 }), fc.nat(11), (n, columns, seed, lock) => {
        const { input, start } = mixedChain(n, columns, seed);
        const p = start.placements[lock % n]!;
        const locked = { ...input, boxes: input.boxes.map((b) => (b.id === p.id ? { ...b, x: p.x, y: p.y, locked: true } : b)) };
        const { output, start: before, end } = optimizePack(locked, { ...start, size: { w: start.size.w + 9, h: start.size.h + 5 } }, { steps: 300 });
        expect(Object.values(packHard(locked, output)).every((v) => v === 0)).toBe(true);
        expect(output.placements.find((q) => q.id === p.id)).toEqual(p);
        expect(end.total).toBeLessThanOrEqual(before.total);
      }),
      { seed: SEED, numRuns: 40 },
    );
  });

  it("still improves the layout around a locked box", () => {
    const { input, start } = mixedChain(16, 4, 1);
    const p = start.placements[5]!;
    const run = optimizePack({ ...input, boxes: input.boxes.map((b) => (b.id === p.id ? { ...b, x: p.x, y: p.y, locked: true } : b)) }, start);
    expect(run.end.total).toBeLessThan(0.9 * run.start.total);
    expect(run.output.placements[5]).toEqual(p);
  });

  it("does not enter the inset, also when the energy pulls a box there", () => {
    const { input, start } = placedAt(inputOf([box("a", 40, 40), box("b", 80, 80)], [], { container: { fixed: "none", inset: 7 } }), 100, 100);
    const { output } = optimizePack(input, start, { terms: [{ term: moveTerm(new Map([["a", { x: 0, y: 0 }]])), weight: 1 }], moves: [NUDGE_MOVE] });
    const [a] = output.placements;
    expect(Math.min(a!.x, a!.y)).toBeGreaterThanOrEqual(7);
    expect(Math.max(a!.x, a!.y)).toBeLessThan(12);
  });

  it("keeps the gap and the inset of the input", () => {
    const { input, start } = placedAt(inputOf([box("a", 5, 5), box("b", 45, 25), box("c", 80, 60)], [["a", "b"], ["b", "c"]], { gap: 6, container: { fixed: "none", inset: 4 } }), 100, 80);
    const { output } = optimizePack(input, start, { terms: [{ term: LENGTH_TERM, weight: 1 }] });
    const at = output.placements;
    expect(at).not.toEqual(start.placements);
    for (const p of at) expect(Math.min(p.x, p.y, 90 - p.x, 70 - p.y)).toBeGreaterThanOrEqual(4);
    for (const [i, a] of at.entries()) for (const b of at.slice(i + 1)) expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) - 10).toBeGreaterThanOrEqual(6 - 1e-6);
  });

  it("clears the orbits only when the term weighs more than the others", () => {
    const { input, start } = placedAt(inputOf([box("a", 40, 40, { orbit: 15 }), box("b", 52, 40), box("c", 40, 52)], [["a", "b"], ["a", "c"]]), 100, 100);
    const orbits = (weight: number): number => optimizePack(input, start, { terms: [{ term: LENGTH_TERM, weight: 1 }, { term: ORBIT_TERM, weight }] }).end.terms["orbit"]!;
    expect(orbits(0.01)).toBeGreaterThan(0.05);
    expect(orbits(50)).toBe(0);
  });

  it("stays near a previous layout with the term move", () => {
    const { input, start } = mixedChain(16, 4, 1);
    const term = { term: moveTerm(new Map(start.placements.map((p) => [p.id, p]))), weight: 1 };
    const free = optimizePack(input, start, { terms: [{ term: LENGTH_TERM, weight: 1 }, { ...term, weight: 0 }] });
    const near = optimizePack(input, start, { terms: [{ term: LENGTH_TERM, weight: 1 }, term] });
    expect(near.end.terms["move"]!).toBeLessThan(free.end.terms["move"]!);
  });

  it("gives the start back when it cannot read the input, and when a move breaks a rule", () => {
    const { input, start } = mixedChain(4, 2, 1);
    const obstacle: LayoutInput = { ...input, obstacles: [{ id: "o", region: { kind: "rect", x: 0, y: 0, w: 1, h: 1 } }] };
    expect(optimizePack(obstacle, start)).toMatchObject({ output: start, skipped: "The input has obstacles." });
    expect(optimizerMiss(input)).toBeUndefined();
    const onTop: EnergyMove = { id: "on-top", prepare: () => (p) => ({ items: [0], to: [{ x: p.x[1]!, y: p.y[1]! }] }) };
    const outside: EnergyMove = { id: "outside", prepare: () => () => ({ items: [0], to: [{ x: -50, y: 0 }] }) };
    const run = optimizePack(input, start, { moves: [onTop, outside], steps: 50 });
    expect(run.output).toBe(start);
    expect(Object.values(run.moves).map((m) => m.taken)).toEqual([0, 0]);
  });

  it("refuses two terms with one id and a weight below 0", () => {
    const { input, start } = mixedChain(4, 2, 1);
    expect(() => optimizePack(input, start, { terms: [{ term: LENGTH_TERM, weight: 1 }, { term: LENGTH_TERM, weight: 1 }] })).toThrow(/same id/);
    expect(() => optimizePack(input, start, { terms: [{ term: LENGTH_TERM, weight: -1 }] })).toThrow(RangeError);
  });

  it("uses each move alone", () => {
    const { input, start } = mixedChain(9, 3, 3);
    const roomy = { ...start, placements: start.placements.map((p) => ({ ...p, x: p.x * 3, y: p.y * 3 })), size: { w: 126, h: 126 } };
    for (const move of LOCAL_MOVES) {
      const run = optimizePack(input, roomy, { moves: [move] });
      expect(run.moves[move.id]!.taken, move.id).toBeGreaterThan(0);
      expect(run.end.total, move.id).toBeLessThan(run.start.total);
    }
    expect(LOCAL_MOVES).toEqual([SWAP_MOVE, SHIFT_MOVE, NUDGE_MOVE]);
  });
});

describe("the named strategies", () => {
  const rows: PackEntry = { id: "shelf-first-input", strategy: "shelf", options: { fit: "first", sortOrder: "input" } };
  const boxes = Array.from({ length: 14 }, (_, i): LayoutBox => ({ id: `b${i}`, w: 10 + ((i * 7) % 20), h: 10 + ((i * 5) % 12), margin: 2 }));
  const input = edgeStep({ schema: "layout-input/1", id: "s", seed: 4, container: { fixed: "width", w: 120 }, boxes }, { edgeDensity: "medium", edgeShape: "tree", groups: "none", ports: "none" } as never, 4) as LayoutInput;

  it("are a move of the optimizer: a pack in another order", () => {
    const start = packEntry(rows, packInputOf(input), 4);
    const run = optimizePack(input, start, { moves: [repackMove(rows)], steps: 120 });
    expect(run.moves["repack-shelf-first-input"]!.taken).toBeGreaterThan(0);
    expect(run.end.total).toBeLessThan(run.start.total);
    expect(Object.values(packHard(input, run.output)).every((v) => v === 0)).toBe(true);
    expect(() => repackMove({ id: "x", strategy: "shelf", options: {} })).toThrow(RangeError);
  });

  it("are the starts of the optimizer, and the lowest energy wins", () => {
    const entries: readonly PackEntry[] = [rows, { id: "rows", strategy: "rows", options: {} }];
    const best = optimizeFrom(input, entries, { steps: 500 })!;
    const all = entries.map((e) => optimizePack(input, packEntry(e, packInputOf(input), 4), { steps: 500 }).end.total);
    expect(best.end.total).toBe(Math.min(...all));
    expect(best.from).toBe(entries[all.indexOf(Math.min(...all))]!.id);
    expect(optimizeFrom(input, [])).toBeUndefined();
  });
});
