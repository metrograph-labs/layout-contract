// The refinement of a layout after its route (`docs/CO-OPTIMIZATION.md`, "The pass over the boxes and the bends"). One pass moves the boxes and the bend points together.
// It uses the order rules of the compaction, and it has another goal: short routes, not a small hull. This module does not use Node.
import type { Result } from "@mark1russell7/highways";
import type { LayoutInput } from "@mark1russell7/layout-contract";
import { type Axis, type Board, boardOf, type CompactOptions, compactMiss, Groups, hullOf, moverOf, rulesOf, withoutRoom } from "./compact.ts";
import { type LayoutFacts, layoutFacts, movedPack } from "./compact-run.ts";

/** The tolerance of a coordinate and of a gain in units. */
const EPS = 1e-6;

/** The default limit of the rounds. A round is one pass along `x` and one pass along `y`. */
export const REFINE_ROUNDS = 8;

/** The halvings of the search for the best step of a set of parts. */
const HALVINGS = 40;

/** A layout with its boxes and its bend points moved together. */
export interface RefinedLayout {
  /** The routed input with the new positions of its boxes. */
  readonly input: LayoutInput;
  /** The routes, the bundles and the runs at their new places. */
  readonly result: Result;
  /** The count of the rounds that moved a part. */
  readonly rounds: number;
  /** The length of all routes before and after the pass, in units. */
  readonly length: readonly [number, number];
  /** The decrease of the end of the hull of the boxes on each axis, in units. No value is below 0. */
  readonly saved: { readonly w: number; readonly h: number };
}

/**
 * This function gives the reason why `refineLayout` does not take a layout, or `undefined`.
 * It does not take a layout that `compactMiss` refuses. It also does not take a container with a shape, because a move away from the wall can leave the shape.
 */
export function refineMiss(input: LayoutInput, result: Result, options: CompactOptions = {}): string | undefined {
  if (input.container?.shape !== undefined) return "The refinement does not take a container with a shape.";
  return compactMiss(input, result, options);
}

/**
 * This function moves the boxes and the bend points of a layout together, so that its routes are shorter.
 *
 * It alternates a pass along `x` and a pass along `y`. A pass moves sets of parts, and each move decreases the length of all routes.
 * - The order rules of `compactLayout` hold. So no crossing comes, no crossing goes, and no route gets a new bend.
 * - The end of a route moves with its box. A locked box and an obstacle do not move.
 * - Each box stays in the hull of the boxes, and each route point stays in the hull of the route points.
 * - A part that touches its limit pushes the next part. So a row of boxes moves together when that is a gain for the row.
 *
 * The function does not change an argument. The same layout gives the same result.
 *
 * @throws RangeError for a layout that `refineMiss` refuses, and for a bundle or a run with a point that is on no route.
 */
export function refineLayout(input: LayoutInput, result: Result, options: CompactOptions = {}): RefinedLayout {
  const miss = refineMiss(input, result, options);
  if (miss !== undefined) throw new RangeError(miss);
  const board = boardOf(input, result, options);
  const start = board.points.map((p) => ({ x: p.x, y: p.y }));
  const first = { x: hullOf(board, "x").hi, y: hullOf(board, "y").hi };
  const before = lengthOf(board);
  const limit = options.rounds ?? REFINE_ROUNDS;
  let rounds = 0;
  while (rounds < limit) {
    const x = shorten(board, "x");
    const y = shorten(board, "y");
    if (!x && !y) break;
    rounds += 1;
  }
  const at = new Map(board.bodies.filter((b) => !b.obstacle).map((b) => [b.id, b.at]));
  const less = (axis: Axis): number => (input.boxes.length === 0 ? 0 : Math.max(0, first[axis] - hullOf(board, axis).hi));
  return {
    input: { ...input, boxes: input.boxes.map((box) => ({ ...box, ...at.get(box.id)! })) },
    result: withoutRoom(result, rounds === 0 ? (p) => p : moverOf(start, board.points)),
    rounds,
    length: [before, lengthOf(board)],
    saved: { w: less("x"), h: less("y") },
  };
}

/** This function gives the length of all routes of the board. */
function lengthOf(board: Board): number {
  let sum = 0;
  for (const route of board.routes)
    for (let i = 1; i < route.length; i++) {
      const a = board.points[route[i - 1]!]!;
      const b = board.points[route[i]!]!;
      sum += Math.hypot(b.x - a.x, b.y - a.y);
    }
  return sum;
}

/** One neighbor of a node: the other node, and the room between the two before the node pushes it. */
interface Near {
  readonly to: number;
  readonly slack: number;
}

/** One piece of a route between two nodes: the other node, the signed distance to it along the axis, and the distance across the axis. */
interface Pull {
  readonly to: number;
  readonly along: number;
  readonly across: number;
}

/** This function makes the routes of the board shorter along one axis. It gives `true` when a part moved. */
function shorten(board: Board, axis: Axis): boolean {
  const { bodies, points } = board;
  if (points.length === 0) return false;
  const cross: Axis = axis === "x" ? "y" : "x";
  const body = (i: number): number => 1 + i;
  const point = (i: number): number => 1 + bodies.length + i;
  const count = 1 + bodies.length + points.length;
  const groups = new Groups(count);
  const rules = rulesOf(board, axis, groups, body, point);
  const node = new Int32Array(count);
  let nodes = 0;
  for (let i = 0; i < count; i++) node[i] = groups.of(i) === i ? nodes++ : node[groups.of(i)]!;

  // The walls of each node: the hull of the boxes, and the hull of the route points. Node 0 is the board, and it does not move.
  const low = new Float64Array(nodes).fill(-Infinity);
  const high = new Float64Array(nodes).fill(Infinity);
  const wall = (part: number, lo: number, hi: number): void => {
    const n = node[part]!;
    low[n] = Math.max(low[n]!, Math.min(0, lo));
    high[n] = Math.min(high[n]!, Math.max(0, hi));
  };
  const hull = hullOf(board, axis);
  bodies.forEach((b, i) => {
    if (!b.obstacle) wall(body(i), hull.lo - (b.at[axis] - b.before[axis]), hull.hi - (b.at[axis] + b.size[axis] + b.after[axis]));
  });
  let from = Infinity;
  let to = -Infinity;
  for (const p of points) {
    from = Math.min(from, p[axis]);
    to = Math.max(to, p[axis]);
  }
  points.forEach((p, i) => wall(point(i), from - p[axis], to - p[axis]));
  low[0] = 0;
  high[0] = 0;

  // A rule keeps `b` after `a`: a move of `a` up pushes `b`, and a move of `b` down pushes `a`.
  const least = new Map<number, number>();
  for (const r of rules) {
    const key = node[r.a]! * nodes + node[r.b]!;
    if (node[r.a] !== node[r.b]) least.set(key, Math.min(least.get(key) ?? Infinity, Math.max(0, r.slack)));
  }
  const up: Near[][] = Array.from({ length: nodes }, () => []);
  const down: Near[][] = Array.from({ length: nodes }, () => []);
  for (const [key, slack] of least) {
    const b = key % nodes;
    const a = (key - b) / nodes;
    up[a]!.push({ to: b, slack });
    down[b]!.push({ to: a, slack });
  }
  const pulls: Pull[][] = Array.from({ length: nodes }, () => []);
  for (const route of board.routes)
    for (let i = 1; i < route.length; i++) {
      const [u, v] = [route[i - 1]!, route[i]!];
      const [a, b] = [node[point(u)]!, node[point(v)]!];
      if (a === b) continue;
      const along = points[v]![axis] - points[u]![axis];
      const across = points[v]![cross] - points[u]![cross];
      pulls[a]!.push({ to: b, along, across });
      pulls[b]!.push({ to: a, along: 0 - along, across });
    }

  const shift = new Float64Array(nodes);
  /** This function gives the parts that move with a node in a direction, and the largest step. At that step, the set touches a further part or a wall. */
  const setOf = (n: number, side: 1 | -1): { readonly set: ReadonlySet<number>; readonly room: number } => {
    const next = side === 1 ? up : down;
    const set = new Set([n]);
    for (const u of set)
      for (const { to: v, slack } of next[u]!) if (!set.has(v) && slack + side * (shift[v]! - shift[u]!) <= EPS) set.add(v);
    let room = Infinity;
    for (const u of set) {
      room = Math.min(room, side === 1 ? high[u]! - shift[u]! : shift[u]! - low[u]!);
      for (const { to: v, slack } of next[u]!) if (!set.has(v)) room = Math.min(room, slack + side * (shift[v]! - shift[u]!));
    }
    return { set, room };
  };
  /** This function gives the change of the length for each unit of a step, at a step of a set. A route piece in the set does not count. */
  const slope = (set: ReadonlySet<number>, side: 1 | -1, step: number): number => {
    let sum = 0;
    for (const u of set)
      for (const { to: v, along, across } of pulls[u]!) {
        if (set.has(v)) continue;
        const d = along + shift[v]! - shift[u]! - side * step;
        const length = Math.hypot(d, across);
        // At a length of 0 each step makes the piece longer.
        sum += length <= EPS ? 1 : (0 - side * d) / length;
      }
    return sum;
  };
  let changed = false;
  // One pass over the nodes, up and then down. The rounds of the caller give the further passes.
  for (let n = 1; n < nodes; n++)
    for (const side of [1, -1] as const) {
      const { set, room } = setOf(n, side);
      if (room <= EPS || slope(set, side, 0) >= 0 - EPS) continue;
      let good = 0;
      let bad = room;
      if (slope(set, side, room) <= 0) good = room;
      else
        for (let i = 0; i < HALVINGS; i++) {
          const mid = (good + bad) / 2;
          if (slope(set, side, mid) <= 0) good = mid;
          else bad = mid;
        }
      if (good <= EPS) continue;
      for (const u of set) shift[u]! += side * good;
      changed = true;
    }
  if (!changed) return false;
  bodies.forEach((b, i) => {
    if (!b.obstacle && !b.fixed) b.at[axis] += shift[node[body(i)]!]!;
  });
  points.forEach((p, i) => (p[axis] += shift[node[point(i)]!]!));
  return true;
}

/**
 * This function gives the facts of a layout after `refineLayout`.
 *
 * It gives the old facts when the pass does not take the layout. It also gives them when the new layout has more breaks of a hard rule.
 */
export function refineFacts(input: LayoutInput, facts: LayoutFacts, options: CompactOptions = {}): LayoutFacts {
  if (refineMiss(facts.packed.input, facts.result, options) !== undefined) return facts;
  const refined = refineLayout(facts.packed.input, facts.result, options);
  if (refined.rounds === 0) return facts;
  const next = layoutFacts(input, { input: refined.input, dropped: facts.packed.dropped }, movedPack(input, facts.pack, refined.input, refined.saved), refined.result);
  return Object.entries(next.hard).some(([rule, breaks]) => breaks > (facts.hard[rule] ?? 0)) ? facts : next;
}
