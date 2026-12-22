// The exact joint reference for small inputs (`docs/JOINT-BENCH.md`, "The exact reference on small inputs").
// `exactModel` gives the integer program that places the boxes and routes the edges together on a grid. `solveExact` gives its best solution.
// This module does not use Node.
import type { LayoutEdge, LayoutInput } from "@mark1russell7/layout-contract";
import type { Point, Result } from "@mark1russell7/highways";
import { random } from "@mark1russell7/rigor-generators";
import { polylineLength, rectHull } from "./joint-measures.ts";

/** The size of one cell of the grid, in units. A lane of the grid is each half cell, so a lane goes through each gap and through the middle of each free cell. */
export const EXACT_CELL = 40;

/** The gap between two boxes in neighbor cells, in units. A lane is in the middle of the gap. */
export const EXACT_GAP = 12;

/** The default limit of the nodes of the search. */
export const EXACT_NODES = 5_000_000;

/** A box of an exact input: its size in cells. */
export interface ExactBox {
  readonly id: string;
  readonly w: number;
  readonly h: number;
}

/** A small input on the grid: boxes with their size in cells, and edges. */
export interface ExactInput {
  readonly id: string;
  readonly boxes: readonly ExactBox[];
  readonly edges: readonly LayoutEdge[];
}

/** The grid of a program: its size in cells. */
export interface ExactGrid {
  readonly w: number;
  readonly h: number;
}

/** One linear rule of a program: the sum of the terms is at most `to`, or is equal to `to`. */
export interface ExactRule {
  readonly name: string;
  readonly terms: Readonly<Record<string, number>>;
  readonly is: "<=" | "=";
  readonly to: number;
}

/**
 * An integer program as data. Each variable is 0 or 1. The program asks for the least value of the objective.
 *
 * - `p.<box>.<x>.<y>`: the box has its top left cell at `x`, `y`.
 * - `s.<edge>.<i>.<j>` and `t.<edge>.<i>.<j>`: the route starts or ends at the lane point `i`, `j`.
 * - `f.<edge>.<i>.<j>.<d>`: the route goes from the lane point `i`, `j` one lane step in the direction `d` (`e`, `s`, `w` or `n`).
 * - `c.<x>` and `r.<y>`: the hull of the boxes holds the column `x` or the row `y`.
 */
export interface ExactModel {
  readonly grid: ExactGrid;
  readonly variables: readonly string[];
  readonly rules: readonly ExactRule[];
  readonly objective: Readonly<Record<string, number>>;
}

/** The place of a box in cells. */
export interface ExactPlace {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

/** The solution of a program. */
export interface ExactSolution {
  readonly grid: ExactGrid;
  readonly places: readonly ExactPlace[];
  /** The lane points of each route, in the order of the edges. */
  readonly routes: readonly { readonly edge: string; readonly points: readonly Point[] }[];
  /** The value of the objective, in units: half the outline of the hull in cells, and the length of all lanes. */
  readonly value: number;
  /** The value is `true` when the search read each placement or ruled it out. With `false`, the solution is only the best one of the search. */
  readonly exact: boolean;
  /** The count of the nodes of the search. */
  readonly nodes: number;
}

/** The directions of a lane step. */
const STEPS = [
  { d: "e", x: 1, y: 0 },
  { d: "s", x: 0, y: 1 },
  { d: "w", x: -1, y: 0 },
  { d: "n", x: 0, y: -1 },
] as const;

/** The length of one lane step in units. */
const LANE = EXACT_CELL / 2;

/** This function throws a `RangeError` for an input that is not an exact input. */
function checkInput(input: ExactInput): void {
  const ids = new Set(input.boxes.map((b) => b.id));
  if (ids.size !== input.boxes.length || ids.size === 0) throw new RangeError("An exact input has 1 or more boxes, each with its own id.");
  for (const b of input.boxes) if (!(Number.isInteger(b.w) && Number.isInteger(b.h) && b.w > 0 && b.h > 0)) throw new RangeError(`The box ${b.id} has no size in whole cells.`);
  for (const e of input.edges) if (!ids.has(e.source) || !ids.has(e.target) || e.source === e.target) throw new RangeError(`The edge ${e.id} does not join two boxes of the input.`);
}

/** This function tells if the lane point `i`, `j` is on a side of a box at `x`, `y`, and not on its corner. A route can start there. */
function onSide(b: ExactBox, x: number, y: number, i: number, j: number): boolean {
  const dx = i - 2 * x;
  const dy = j - 2 * y;
  const inX = dx > 0 && dx < 2 * b.w;
  const inY = dy > 0 && dy < 2 * b.h;
  return (inX && (dy === 0 || dy === 2 * b.h)) || (inY && (dx === 0 || dx === 2 * b.w));
}

/** This function tells if the lane point `i`, `j` is inside a box at `x`, `y`. No route goes there. */
function inside(b: ExactBox, x: number, y: number, i: number, j: number): boolean {
  return i > 2 * x && i < 2 * (x + b.w) && j > 2 * y && j < 2 * (y + b.h);
}

/**
 * This function gives the integer program of an input on a grid.
 *
 * - Each box has one place. Each cell holds at most one box.
 * - Each route starts on a side of its source and ends on a side of its target. Between them, the count of the steps into a lane point is the count of the steps out.
 * - No route goes through a lane point inside a box.
 * - The objective is half the outline of the hull of the boxes and the length of all routes, in units.
 *
 * Two routes can use one lane and can cross, as the routes of the pairs do. The objective does not count crossings or bends.
 */
export function exactModel(input: ExactInput, grid: ExactGrid): ExactModel {
  checkInput(input);
  const variables: string[] = [];
  const rules: ExactRule[] = [];
  const objective: Record<string, number> = {};
  const byId = new Map(input.boxes.map((b) => [b.id, b]));
  const placesOf = (b: ExactBox): { readonly x: number; readonly y: number; readonly name: string }[] => {
    const out = [];
    for (let y = 0; y + b.h <= grid.h; y++) for (let x = 0; x + b.w <= grid.w; x++) out.push({ x, y, name: `p.${b.id}.${x}.${y}` });
    return out;
  };
  const places = input.boxes.map((b) => ({ b, at: placesOf(b) }));
  for (const { b, at } of places) {
    variables.push(...at.map((p) => p.name));
    rules.push({ name: `place.${b.id}`, terms: Object.fromEntries(at.map((p) => [p.name, 1])), is: "=", to: 1 });
  }
  for (let y = 0; y < grid.h; y++)
    for (let x = 0; x < grid.w; x++) {
      const terms = places.flatMap(({ b, at }) => at.filter((p) => x >= p.x && x < p.x + b.w && y >= p.y && y < p.y + b.h).map((p) => [p.name, 1] as const));
      rules.push({ name: `cell.${x}.${y}`, terms: Object.fromEntries(terms), is: "<=", to: 1 });
    }
  for (const [axis, size, name] of [["x", grid.w, "c"], ["y", grid.h, "r"]] as const)
    for (let k = 0; k < size; k++) {
      variables.push(`${name}.${k}`);
      objective[`${name}.${k}`] = EXACT_CELL;
      // The hull starts at the first cell. So a column of the hull has each column before it.
      if (k > 0) rules.push({ name: `hull.${name}.${k}`, terms: { [`${name}.${k}`]: 1, [`${name}.${k - 1}`]: -1 }, is: "<=", to: 0 });
      for (const { b, at } of places) {
        const side = axis === "x" ? b.w : b.h;
        const terms: Record<string, number> = Object.fromEntries(at.filter((p) => k >= p[axis] && k < p[axis] + side).map((p) => [p.name, 1]));
        rules.push({ name: `hull.${name}.${k}.${b.id}`, terms: { ...terms, [`${name}.${k}`]: -1 }, is: "<=", to: 0 });
      }
    }
  const w = 2 * grid.w;
  const h = 2 * grid.h;
  const within = (i: number, j: number): boolean => i >= 0 && j >= 0 && i <= w && j <= h;
  for (const e of input.edges) {
    const starts: Record<string, number> = {};
    const ends: Record<string, number> = {};
    for (let j = 0; j <= h; j++)
      for (let i = 0; i <= w; i++) {
        const s = `s.${e.id}.${i}.${j}`;
        const t = `t.${e.id}.${i}.${j}`;
        variables.push(s, t);
        starts[s] = 1;
        ends[t] = 1;
        for (const [name, box] of [[s, e.source], [t, e.target]] as const) {
          const b = byId.get(box)!;
          const terms = placesOf(b).filter((p) => onSide(b, p.x, p.y, i, j)).map((p) => [p.name, -1] as const);
          rules.push({ name: `side.${name}`, terms: { [name]: 1, ...Object.fromEntries(terms) }, is: "<=", to: 0 });
        }
        const out: Record<string, number> = {};
        const back: Record<string, number> = {};
        for (const step of STEPS) {
          if (!within(i + step.x, j + step.y)) continue;
          const f = `f.${e.id}.${i}.${j}.${step.d}`;
          variables.push(f);
          objective[f] = LANE;
          out[f] = 1;
          const opposite = STEPS.find((q) => q.x === -step.x && q.y === -step.y)!;
          back[`f.${e.id}.${i + step.x}.${j + step.y}.${opposite.d}`] = -1;
        }
        rules.push({ name: `flow.${e.id}.${i}.${j}`, terms: { ...out, ...back, [s]: -1, [t]: 1 }, is: "=", to: 0 });
        const covers = places.flatMap(({ b, at }) => at.filter((p) => inside(b, p.x, p.y, i, j)).map((p) => [p.name, 1] as const));
        rules.push({ name: `free.${e.id}.${i}.${j}`, terms: { ...out, [t]: 1, ...Object.fromEntries(covers) }, is: "<=", to: 1 });
      }
    rules.push({ name: `start.${e.id}`, terms: starts, is: "=", to: 1 }, { name: `end.${e.id}`, terms: ends, is: "=", to: 1 });
  }
  return { grid, variables, rules, objective };
}

/** This function gives the variables of a program that are 1 in a solution. Each other variable is 0. */
export function exactAssignment(input: ExactInput, solution: ExactSolution): ReadonlySet<string> {
  const ones = new Set<string>();
  const byId = new Map(input.boxes.map((b) => [b.id, b]));
  let w = 0;
  let h = 0;
  for (const p of solution.places) {
    ones.add(`p.${p.id}.${p.x}.${p.y}`);
    w = Math.max(w, p.x + byId.get(p.id)!.w);
    h = Math.max(h, p.y + byId.get(p.id)!.h);
  }
  for (let x = 0; x < w; x++) ones.add(`c.${x}`);
  for (let y = 0; y < h; y++) ones.add(`r.${y}`);
  for (const { edge, points } of solution.routes) {
    const first = points[0]!;
    const last = points[points.length - 1]!;
    ones.add(`s.${edge}.${first.x}.${first.y}`);
    ones.add(`t.${edge}.${last.x}.${last.y}`);
    for (let k = 1; k < points.length; k++) {
      const a = points[k - 1]!;
      const step = STEPS.find((q) => q.x === points[k]!.x - a.x && q.y === points[k]!.y - a.y);
      ones.add(`f.${edge}.${a.x}.${a.y}.${step?.d ?? "?"}`);
    }
  }
  return ones;
}

/** This function gives the names of the rules of a program that an assignment breaks. A variable that the program does not have is a break too. */
export function exactBreaks(model: ExactModel, ones: ReadonlySet<string>): string[] {
  const known = new Set(model.variables);
  const out = [...ones].filter((name) => !known.has(name)).map((name) => `variable.${name}`);
  for (const rule of model.rules) {
    let sum = 0;
    for (const [name, factor] of Object.entries(rule.terms)) if (ones.has(name)) sum += factor;
    if (rule.is === "=" ? sum !== rule.to : sum > rule.to) out.push(rule.name);
  }
  return out;
}

/** This function gives the value of the objective of a program for an assignment, in units. */
export function exactValue(model: ExactModel, ones: ReadonlySet<string>): number {
  let sum = 0;
  for (const name of ones) sum += model.objective[name] ?? 0;
  return sum;
}

/**
 * This function gives the least count of lane steps between two boxes when no other box is in the way.
 * The two gaps between the lanes of the boxes are the count, because a route can turn on the lane of a box side.
 */
function leastSteps(a: ExactBox, ax: number, ay: number, b: ExactBox, bx: number, by: number): number {
  const apart = (p: number, ps: number, q: number, qs: number): number => Math.max(0, 2 * (q - p - ps), 2 * (p - q - qs));
  const dx = apart(ax, a.w, bx, b.w);
  const dy = apart(ay, a.h, by, b.h);
  // Two boxes that share no row and no column have a corner between them. A route starts one step away from a corner, and ends one step away from it.
  const row = ay < by + b.h && by < ay + a.h;
  const column = ax < bx + b.w && bx < ax + a.w;
  return dx + dy + (row || column ? 0 : 2);
}

/**
 * This function gives the best solution of the integer program of `exactModel`, by branch and bound over the places of the boxes.
 *
 * - A node of the search places one box. Its bound is the hull of the placed boxes and the least length of each route between two placed boxes.
 * - At a full placement, each route is a shortest path. The routes do not limit each other, so the shortest paths are the best routes of the placement.
 * - Without `grid`, the function finds a grid that is large enough. A layout with a larger hull then has a larger value than the solution, so no larger grid gives a better one.
 * - A search with more nodes than `nodes` stops, and the solution has `exact: false`.
 *
 * The same input gives the same solution.
 *
 * @throws RangeError for a bad input, and for a grid that does not hold the boxes.
 */
export function solveExact(input: ExactInput, options: { readonly grid?: ExactGrid; readonly nodes?: number } = {}): ExactSolution {
  checkInput(input);
  const limit = options.nodes ?? EXACT_NODES;
  if (options.grid !== undefined) {
    const found = searchGrid(input, options.grid, limit, Infinity);
    if (found.best === undefined) throw new RangeError(`The search found no layout on the grid of ${options.grid.w} by ${options.grid.h} cells in ${found.nodes} nodes.`);
    return { ...found.best, exact: found.exact, nodes: found.nodes };
  }
  const least = { w: Math.max(...input.boxes.map((b) => b.w)), h: Math.max(...input.boxes.map((b) => b.h)) };
  // The row of all boxes always holds a layout. A search on a small grid then gives a value near the best value, so the search on the large grid has few nodes.
  const row = rowLayout(input);
  const side = Math.ceil(Math.sqrt(input.boxes.reduce((n, b) => n + b.w * b.h, 0))) + 1;
  const small = searchGrid(input, { w: Math.max(least.w, side), h: Math.max(least.h, side) }, limit, row.value);
  const start = small.best ?? row;
  // A better layout has half the outline of its hull below the best value. So its width is below that value without the least height.
  const cells = Math.floor(start.value / EXACT_CELL);
  const grid = { w: Math.max(least.w, cells - least.h), h: Math.max(least.h, cells - least.w) };
  const large = searchGrid(input, grid, limit, start.value);
  return { ...(large.best ?? start), grid, exact: large.exact, nodes: small.nodes + large.nodes };
}

/** A layout on the grid, without the facts of the search. */
type GridLayout = Pick<ExactSolution, "grid" | "places" | "routes" | "value">;

/** The result of the search on one grid. Without `best`, no layout of the search has a value below its limit. `exact` is `false` for a search that stopped. */
interface GridSearch {
  readonly best: GridLayout | undefined;
  readonly exact: boolean;
  readonly nodes: number;
}

/** This function gives the layout with all boxes in one row, in the order of the input. */
function rowLayout(input: ExactInput): GridLayout {
  const grid = { w: input.boxes.reduce((n, b) => n + b.w, 0), h: Math.max(...input.boxes.map((b) => b.h)) };
  let x = 0;
  const at = input.boxes.map((b) => {
    const place = { x, y: 0 };
    x += b.w;
    return place;
  });
  return routed(input, grid, at)!;
}

/** This function finds the best layout with a value below `above` on one grid. */
function searchGrid(input: ExactInput, grid: ExactGrid, limit: number, above: number): GridSearch {
  const { boxes } = input;
  // The box with the most edges goes first, then each box that is joined to a placed box. So a bound has the length of a route early.
  const degree = boxes.map((b) => input.edges.filter((e) => e.source === b.id || e.target === b.id).length);
  const order: number[] = [];
  while (order.length < boxes.length) {
    const placed = new Set(order.map((i) => boxes[i]!.id));
    const links = (i: number): number => input.edges.filter((e) => (e.source === boxes[i]!.id && placed.has(e.target)) || (e.target === boxes[i]!.id && placed.has(e.source))).length;
    const rest = boxes.map((_, i) => i).filter((i) => !order.includes(i));
    order.push(rest.reduce((a, b) => (links(b) > links(a) || (links(b) === links(a) && degree[b]! > degree[a]!) ? b : a)));
  }
  const index = new Map(boxes.map((b, i) => [b.id, i]));
  const ends = input.edges.map((e) => [index.get(e.source)!, index.get(e.target)!] as const);
  const at: ({ x: number; y: number } | undefined)[] = boxes.map(() => undefined);
  let best: GridLayout | undefined;
  let value = above;
  let nodes = 0;
  let stopped = false;
  const place = (depth: number, w: number, h: number, steps: number): void => {
    if (depth === order.length) {
      const layout = routed(input, grid, at as { x: number; y: number }[]);
      if (layout !== undefined && layout.value < value) {
        best = layout;
        value = layout.value;
      }
      return;
    }
    const i = order[depth]!;
    const b = boxes[i]!;
    const tries: { x: number; y: number; w: number; h: number; steps: number; bound: number }[] = [];
    for (let y = 0; y + b.h <= grid.h; y++)
      for (let x = 0; x + b.w <= grid.w; x++) {
        if (boxes.some((o, k) => at[k] !== undefined && x < at[k]!.x + o.w && at[k]!.x < x + b.w && y < at[k]!.y + o.h && at[k]!.y < y + b.h)) continue;
        let more = steps;
        for (const [s, t] of ends) {
          const other = s === i ? t : t === i ? s : undefined;
          const o = other === undefined ? undefined : at[other];
          if (o !== undefined) more += leastSteps(b, x, y, boxes[other!]!, o.x, o.y);
        }
        const nw = Math.max(w, x + b.w);
        const nh = Math.max(h, y + b.h);
        const bound = (nw + nh) * EXACT_CELL + more * LANE;
        if (bound < value) tries.push({ x, y, w: nw, h: nh, steps: more, bound });
      }
    tries.sort((p, q) => p.bound - q.bound || p.y - q.y || p.x - q.x);
    for (const t of tries) {
      if (stopped || t.bound >= value) break;
      nodes += 1;
      if (nodes > limit) {
        stopped = true;
        break;
      }
      at[i] = { x: t.x, y: t.y };
      place(depth + 1, t.w, t.h, t.steps);
      at[i] = undefined;
    }
  };
  place(0, 0, 0, 0);
  return { best, exact: !stopped, nodes };
}

/** This function gives the layout with each route as a shortest path, or `undefined` when a route has no path. */
function routed(input: ExactInput, grid: ExactGrid, at: readonly { readonly x: number; readonly y: number }[]): GridLayout | undefined {
  const { boxes } = input;
  const w = 2 * grid.w + 1;
  const h = 2 * grid.h + 1;
  const blocked = new Uint8Array(w * h);
  boxes.forEach((b, k) => {
    for (let j = 2 * at[k]!.y + 1; j < 2 * (at[k]!.y + b.h); j++) for (let i = 2 * at[k]!.x + 1; i < 2 * (at[k]!.x + b.w); i++) blocked[j * w + i] = 1;
  });
  const index = new Map(boxes.map((b, i) => [b.id, i]));
  const routes: { edge: string; points: Point[] }[] = [];
  let steps = 0;
  for (const e of input.edges) {
    const s = index.get(e.source)!;
    const t = index.get(e.target)!;
    const from = new Int32Array(w * h).fill(-2);
    const queue: number[] = [];
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++)
        if (blocked[j * w + i] === 0 && onSide(boxes[s]!, at[s]!.x, at[s]!.y, i, j)) {
          from[j * w + i] = -1;
          queue.push(j * w + i);
        }
    let end = -1;
    for (let k = 0; k < queue.length && end < 0; k++) {
      const p = queue[k]!;
      const i = p % w;
      const j = (p - i) / w;
      if (onSide(boxes[t]!, at[t]!.x, at[t]!.y, i, j)) {
        end = p;
        break;
      }
      for (const step of STEPS) {
        const ni = i + step.x;
        const nj = j + step.y;
        if (ni < 0 || nj < 0 || ni >= w || nj >= h) continue;
        const n = nj * w + ni;
        if (blocked[n] === 1 || from[n] !== -2) continue;
        from[n] = p;
        queue.push(n);
      }
    }
    if (end < 0) return undefined;
    const points: Point[] = [];
    for (let p = end; p >= 0; p = from[p]!) points.push({ x: p % w, y: Math.floor(p / w) });
    points.reverse();
    steps += points.length - 1;
    routes.push({ edge: e.id, points });
  }
  const hull = { w: Math.max(...boxes.map((b, i) => at[i]!.x + b.w)), h: Math.max(...boxes.map((b, i) => at[i]!.y + b.h)) };
  return { grid, places: boxes.map((b, i) => ({ id: b.id, x: at[i]!.x, y: at[i]!.y })), routes, value: (hull.w + hull.h) * EXACT_CELL + steps * LANE };
}

/** This function gives the layout input of an exact input. A box fills its cells without half a gap on each side, and the container is free. */
export function exactLayoutInput(input: ExactInput): LayoutInput {
  checkInput(input);
  return {
    schema: "layout-input/1",
    id: input.id,
    source: "made-up",
    container: { fixed: "none" },
    gap: EXACT_GAP,
    boxes: input.boxes.map((b) => ({ id: b.id, w: b.w * EXACT_CELL - EXACT_GAP, h: b.h * EXACT_CELL - EXACT_GAP })),
    edges: input.edges,
  };
}

/** A layout in units: the input with the positions of its boxes, and the routes. */
export interface ExactLayout {
  readonly input: LayoutInput;
  readonly result: Result;
}

/** This function gives the layout of a solution in units. Each route starts and ends on the wall of its box, half a gap from the lane. */
export function exactLayout(input: ExactInput, solution: ExactSolution): ExactLayout {
  const at = new Map(solution.places.map((p) => [p.id, p]));
  const byId = new Map(input.boxes.map((b) => [b.id, b]));
  const half = EXACT_GAP / 2;
  const base = exactLayoutInput(input);
  const edges = new Map(input.edges.map((e) => [e.id, e]));
  /** This function gives the point on the wall of a box that is nearest to a lane point on its side. */
  const wall = (id: string, p: Point): Point => {
    const b = byId.get(id)!;
    const { x, y } = at.get(id)!;
    const clamp = (v: number, start: number, size: number): number => Math.min(Math.max(v * LANE, start * EXACT_CELL + half), (start + size) * EXACT_CELL - half);
    return { x: clamp(p.x, x, b.w), y: clamp(p.y, y, b.h) };
  };
  const routes = solution.routes.map(({ edge, points }) => {
    const e = edges.get(edge)!;
    const all = [wall(e.source, points[0]!), ...points.map((p) => ({ x: p.x * LANE, y: p.y * LANE })), wall(e.target, points[points.length - 1]!)];
    // A route has a point only at its ends and at its bends.
    return { edge, points: all.filter((p, k) => k === 0 || k === all.length - 1 || (all[k + 1]!.x - p.x) * (p.y - all[k - 1]!.y) !== (all[k + 1]!.y - p.y) * (p.x - all[k - 1]!.x)) };
  });
  return {
    input: { ...base, boxes: base.boxes.map((b) => ({ ...b, x: at.get(b.id)!.x * EXACT_CELL + half, y: at.get(b.id)!.y * EXACT_CELL + half })) },
    result: { routes },
  };
}

/**
 * This function gives the cost of a layout in units: half the outline of the hull of its boxes, and the length of all routes.
 * The cost of a solution is its value, with one gap more for each route and two gaps less for the hull. So the two have the same best layout.
 */
export function exactCost(layout: ExactLayout): number {
  const hull = rectHull(layout.input.boxes.map((b) => ({ x: b.x!, y: b.y!, w: b.w, h: b.h })));
  return (hull?.w ?? 0) + (hull?.h ?? 0) + layout.result.routes.reduce((n, r) => n + polylineLength(r.points), 0);
}

/** The seed of the family of the small inputs. */
export const EXACT_SEED = "exact-reference/1";

/** The default count of the inputs of the family. */
export const EXACT_COUNT = 30;

/**
 * This function gives the family of small inputs that the program solves. An input has 4 to 7 boxes. The sides of a box are 1 to 3 cells, and 4 cells or fewer together.
 * The edges are a random tree over the boxes, and then more edges between two boxes with no edge. The same seed gives the same inputs.
 */
export function exactFamily(count: number = EXACT_COUNT, seed: string = EXACT_SEED): ExactInput[] {
  return Array.from({ length: count }, (_, k) => {
    const id = `exact/s${k}`;
    const r = random(`${seed}/${k}`);
    const boxes = Array.from({ length: r.int(4, 7) }, (_, i) => {
      const w = r.int(1, 3);
      return { id: `b${i}`, w, h: r.int(1, 4 - w) };
    });
    const pairs: [number, number][] = [];
    for (let i = 1; i < boxes.length; i++) pairs.push([r.int(0, i - 1), i]);
    for (let n = r.int(0, boxes.length); n > 0; n--) {
      const a = r.int(0, boxes.length - 2);
      const b = r.int(a + 1, boxes.length - 1);
      if (!pairs.some(([p, q]) => p === a && q === b)) pairs.push([a, b]);
    }
    return { id, boxes, edges: pairs.map(([a, b], i) => ({ id: `e${i}`, source: `b${a}`, target: `b${b}` })) };
  });
}
