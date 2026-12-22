import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import {
  exactAssignment,
  exactBreaks,
  exactCost,
  exactFamily,
  EXACT_GAP,
  exactLayout,
  exactLayoutInput,
  exactModel,
  exactValue,
  solveExact,
  type ExactGrid,
  type ExactInput,
  type ExactModel,
} from "./exact.ts";
import { pairRuns } from "./runner.ts";

/**
 * This function solves a 0/1 program from its data only: its variables, its rules and its objective. It does not know boxes or routes.
 * So it is a second solver, and it does not share a fault with `solveExact`. It is slow, so its programs are tiny.
 */
function solveProgram(model: ExactModel): number {
  const index = new Map(model.variables.map((name, i) => [name, i]));
  const rules = model.rules.flatMap((rule) => {
    const terms = Object.entries(rule.terms).map(([name, factor]) => [index.get(name)!, factor] as const);
    const less = { terms, to: rule.to };
    return rule.is === "=" ? [less, { terms: terms.map(([i, f]) => [i, -f] as const), to: -rule.to }] : [less];
  });
  const uses: number[][] = model.variables.map(() => []);
  rules.forEach((rule, r) => rule.terms.forEach(([i]) => uses[i]!.push(r)));
  const cost = model.variables.map((name) => model.objective[name] ?? 0);
  const values = new Int8Array(cost.length).fill(-1);
  const trail: number[] = [];
  let sum = 0;
  let best = Infinity;
  const set = (i: number, v: 0 | 1): void => {
    values[i] = v;
    trail.push(i);
    if (v === 1) sum += cost[i]!;
  };
  /** This function sets each variable that has one value left. It gives `false` for a rule that no values can keep. */
  const spread = (queue: number[]): boolean => {
    while (queue.length > 0) {
      const { terms, to } = rules[queue.pop()!]!;
      let least = 0;
      for (const [i, f] of terms) least += values[i] === -1 ? Math.min(0, f) : values[i]! * f;
      if (least > to) return false;
      for (const [i, f] of terms) {
        if (values[i] !== -1 || least + Math.abs(f) <= to) continue;
        set(i, f > 0 ? 0 : 1);
        queue.push(...uses[i]!);
      }
    }
    return sum < best;
  };
  const search = (from: number): void => {
    let i = from;
    while (i < values.length && values[i] !== -1) i++;
    if (i === values.length) {
      best = sum;
      return;
    }
    for (const v of cost[i]! > 0 ? ([0, 1] as const) : ([1, 0] as const)) {
      const mark = trail.length;
      set(i, v);
      if (spread([...uses[i]!])) search(i + 1);
      while (trail.length > mark) {
        const undo = trail.pop()!;
        if (values[undo] === 1) sum -= cost[undo]!;
        values[undo] = -1;
      }
    }
  };
  if (spread(rules.map((_, r) => r))) search(0);
  return best;
}

const boxes = (...sizes: readonly (readonly [number, number])[]): ExactInput["boxes"] => sizes.map(([w, h], i) => ({ id: `b${i}`, w, h }));
const edges = (...ends: readonly (readonly [number, number])[]): ExactInput["edges"] => ends.map(([a, b], i) => ({ id: `e${i}`, source: `b${a}`, target: `b${b}` }));

const TINY: readonly [string, ExactInput, ExactGrid][] = [
  ["two boxes with an edge", { id: "two", boxes: boxes([1, 1], [1, 1]), edges: edges([0, 1]) }, { w: 3, h: 1 }],
  ["three boxes in a path", { id: "path", boxes: boxes([1, 1], [1, 1], [1, 1]), edges: edges([0, 1], [1, 2]) }, { w: 2, h: 2 }],
  ["three boxes with each edge", { id: "ring", boxes: boxes([1, 1], [1, 1], [1, 1]), edges: edges([0, 1], [1, 2], [0, 2]) }, { w: 2, h: 2 }],
  ["a row of three boxes with an edge around the middle box", { id: "row", boxes: boxes([1, 1], [1, 1], [1, 1]), edges: edges([0, 1], [1, 2], [0, 2]) }, { w: 3, h: 1 }],
  ["boxes with two sizes", { id: "sizes", boxes: boxes([2, 1], [1, 1], [1, 1]), edges: edges([0, 1], [1, 2]) }, { w: 3, h: 2 }],
];

/** Tiny inputs with a seed: 3 boxes with sides of 1 or 2 cells, and 2 or 3 edges, on a grid of 3 by 2 cells. An input with too many cells is left out. */
const RANDOM: readonly ExactInput[] = Array.from({ length: 12 }, (_, k) => {
  const r = random(`exact-test/${k}`);
  return {
    id: `random/${k}`,
    boxes: boxes(...Array.from({ length: 3 }, () => (r.int(0, 2) === 0 ? ([2, 1] as const) : r.int(0, 2) === 0 ? ([1, 2] as const) : ([1, 1] as const)))),
    edges: edges([0, 1], ...(r.int(0, 1) === 0 ? [[1, 2] as const] : [[0, 2] as const])),
  };
}).filter((input) => input.boxes.reduce((n, b) => n + b.w * b.h, 0) <= 5);

const small = exactFamily(30).filter((input) => input.boxes.length <= 5);

describe("solveExact", () => {
  it.each(TINY)("gives the value of a second solver for %s", (_, input, grid) => {
    const solution = solveExact(input, { grid });
    expect(solution.exact).toBe(true);
    expect(solution.value).toBe(solveProgram(exactModel(input, grid)));
  });

  it("gives the value of a second solver for random inputs", () => {
    expect(RANDOM.length).toBeGreaterThan(5);
    const read = (solve: (input: ExactInput) => number): number[] =>
      RANDOM.map((input) => {
        try {
          return solve(input);
        } catch {
          // The boxes do not fit on the grid.
          return Infinity;
        }
      });
    const grid = { w: 3, h: 2 };
    const values = read((input) => solveExact(input, { grid }).value);
    expect(values.filter((v) => v < Infinity).length).toBeGreaterThan(5);
    expect(values).toEqual(read((input) => solveProgram(exactModel(input, grid))));
  });

  it("gives a solution that keeps each rule of the program, with the value of the program", () => {
    for (const input of small) {
      const solution = solveExact(input);
      const model = exactModel(input, solution.grid);
      const ones = exactAssignment(input, solution);
      expect(solution.exact, input.id).toBe(true);
      expect(exactBreaks(model, ones), input.id).toEqual([]);
      expect(exactValue(model, ones), input.id).toBe(solution.value);
    }
  });

  it("gives the same value on a larger grid", () => {
    for (const input of small.slice(0, 4)) {
      const { grid, value } = solveExact(input);
      expect(solveExact(input, { grid: { w: grid.w + 1, h: grid.h + 1 } }).value, input.id).toBe(value);
    }
  });

  it("tells that a stopped search is not exact", () => {
    const solution = solveExact(small[0]!, { nodes: 3 });
    expect(solution.exact).toBe(false);
    expect(solution.value).toBeGreaterThanOrEqual(solveExact(small[0]!).value);
  });

  it("refuses an input that is not an exact input", () => {
    expect(() => solveExact({ id: "none", boxes: [], edges: [] })).toThrow(RangeError);
    expect(() => solveExact({ id: "half", boxes: boxes([0.5, 1]), edges: [] })).toThrow(RangeError);
    expect(() => solveExact({ id: "loop", boxes: boxes([1, 1]), edges: edges([0, 0]) })).toThrow(RangeError);
    expect(() => solveExact({ id: "wide", boxes: boxes([3, 1]), edges: [] }, { grid: { w: 2, h: 2 } })).toThrow(RangeError);
  });
});

describe("exactBreaks", () => {
  const [, input, grid] = TINY[1]!;
  const solution = solveExact(input, { grid });
  const model = exactModel(input, grid);

  it("names the rule that a moved box breaks", () => {
    const [a, b] = solution.places;
    const moved = { ...solution, places: solution.places.map((p) => (p === a ? { ...p, x: b!.x, y: b!.y } : p)) };
    expect(exactBreaks(model, exactAssignment(input, moved))).toContain(`cell.${b!.x}.${b!.y}`);
  });

  it("names the rules that a cut route and a lost box break", () => {
    const ones = new Set(exactAssignment(input, solution));
    for (const name of ones) if (name.startsWith("t.e0.") || name.startsWith("p.b2.")) ones.delete(name);
    const breaks = exactBreaks(model, ones);
    expect(breaks).toContain("end.e0");
    expect(breaks).toContain("place.b2");
    expect(exactBreaks(model, new Set([...exactAssignment(input, solution), "p.b9.0.0"]))).toContain("variable.p.b9.0.0");
  });
});

describe("exactLayout", () => {
  it("gives the solution in units: the cost is the value, one gap for each route, and no gap around the hull", () => {
    for (const input of small) {
      const solution = solveExact(input);
      const layout = exactLayout(input, solution);
      expect(exactCost(layout), input.id).toBeCloseTo(solution.value + (input.edges.length - 2) * EXACT_GAP, 9);
      expect(layout.result.routes.map((r) => r.edge)).toEqual(input.edges.map((e) => e.id));
    }
  });

  it("keeps the gap between the boxes", () => {
    for (const input of small) {
      const all = exactLayout(input, solveExact(input)).input.boxes;
      for (const [i, a] of all.entries())
        for (const b of all.slice(i + 1)) expect(Math.max(b.x! - a.x! - a.w, a.x! - b.x! - b.w, b.y! - a.y! - a.h, a.y! - b.y! - b.h), `${input.id} ${a.id} ${b.id}`).toBeGreaterThanOrEqual(EXACT_GAP);
    }
  });
});

describe("exactFamily", () => {
  it("gives the same inputs for the same seed, and others for another seed", () => {
    expect(exactFamily(5)).toEqual(exactFamily(30).slice(0, 5));
    expect(exactFamily(5, "other")).not.toEqual(exactFamily(5));
  });

  it("keeps its limits, and joins each box", () => {
    for (const input of exactFamily()) {
      expect(input.boxes.length).toBeGreaterThanOrEqual(4);
      expect(input.boxes.length).toBeLessThanOrEqual(7);
      for (const b of input.boxes) expect(Math.min(b.w, b.h) >= 1 && b.w + b.h <= 4, input.id).toBe(true);
      const joined = new Set(["b0"]);
      for (const e of input.edges) if (joined.has(e.source)) joined.add(e.target);
      expect(joined.size, input.id).toBe(input.boxes.length);
    }
  });

  it("gives inputs that the runner takes", () => {
    const [run] = [...pairRuns(exactLayoutInput(exactFamily(1)[0]!), undefined, { pairs: ["rows+corners"], repeat: 2 })];
    expect(run?.record.skipped).toBeUndefined();
    expect(Object.values(run!.record.hard).every((n) => n === 0)).toBe(true);
  });
});
