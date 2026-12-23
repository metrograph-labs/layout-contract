// The compaction of a layout after its route (`docs/JOINT-BENCH.md`, "The compaction after the route"). It moves the boxes and the route points together.
// `compactLeft` and `compactUp` of `packing` move the boxes only, so the routes of the layout are then wrong. This module does not use Node.
import { boundsOf, countOutside, grow, marginSides, rectInRegion, roomInRegion, type LayoutInput, type Rect, type Region } from "@mark1russell7/layout-contract";
import type { Point, Result } from "@mark1russell7/highways";
import { LANE_CLEARANCE, LANE_SPACE } from "./lanes.ts";

/** The tolerance of a coordinate in units. Two coordinates in this distance are the same coordinate. */
const EPS = 1e-6;

/** The tolerance of `highways` for the points of a bundle or a run on its routes. */
const SHARED_EPS = 0.5;

/** The default limit of the rounds. A round is one pass along `x` and one pass along `y`. */
export const COMPACT_ROUNDS = 8;

/** The default limit of the boxes, the obstacles and the different route points together. The time grows with the square of the count. */
export const COMPACT_LIMIT = 2000;

/** The options of `compactLayout`. */
export interface CompactOptions {
  /** The least distance between a route and a box after a move. The default is `LANE_CLEARANCE`. */
  readonly clearance?: number;
  /** The least distance between two parts of routes after a move, and between the two ends of a segment. The default is `LANE_SPACE`. */
  readonly space?: number;
  /** The limit of the rounds. The default is `COMPACT_ROUNDS`. */
  readonly rounds?: number;
  /** The limit of the boxes, the obstacles and the different route points together. The default is `COMPACT_LIMIT`. */
  readonly limit?: number;
}

/** A layout with its routes moved together. */
export interface CompactLayout {
  /** The routed input with the new positions of its boxes. */
  readonly input: LayoutInput;
  /** The routes, the bundles and the runs at their new places. It has no `levels` and no `room`, because the move makes them wrong. */
  readonly result: Result;
  /** The count of the rounds that moved a part. */
  readonly rounds: number;
  /** The count of the boxes with a new position. */
  readonly moved: number;
  /** The decrease of the hull of the boxes with their margins, in units. No value is below 0. */
  readonly saved: { readonly w: number; readonly h: number };
}

/** An axis of the board. */
export type Axis = "x" | "y";

/** A box or an obstacle with its margins. The margins of an obstacle are 0. */
export interface Body {
  readonly id: string;
  /** The start of the body on each axis. A pass changes it. */
  readonly at: Record<Axis, number>;
  readonly size: Readonly<Record<Axis, number>>;
  /** The margin before the body on each axis: left and top. */
  readonly before: Readonly<Record<Axis, number>>;
  /** The margin after the body on each axis: right and bottom. */
  readonly after: Readonly<Record<Axis, number>>;
  readonly fixed: boolean;
  readonly obstacle: boolean;
}

/** The state of a compaction: the bodies, the different route points, the routes as point indexes, and the different segments. */
export interface Board {
  readonly bodies: readonly Body[];
  readonly points: readonly Record<Axis, number>[];
  readonly routes: readonly (readonly number[])[];
  readonly segments: readonly (readonly [number, number])[];
  /** The pairs of a body and a route point that move together: the end of a route and its box. */
  readonly ends: readonly (readonly [number, number])[];
  readonly gapOf: (a: Body, b: Body, axis: Axis) => number;
  readonly clearance: number;
  readonly space: number;
  /** The shape of the container, or `undefined` for a container without a shape. */
  readonly region?: Region;
  /** The space between the border of the container and the boxes with their margins. */
  readonly inset: number;
  /** The bodies that keep the container only by a finer test than their rectangle, for example a circle in a circle. They do not move. */
  readonly held: ReadonlySet<number>;
}

/** The groups of the parts that move together. Part 0 is the board, so its group does not move. */
export class Groups {
  readonly #up: Int32Array;

  constructor(count: number) {
    this.#up = Int32Array.from({ length: count }, (_, i) => i);
  }

  /** This method gives the first part of the group of a part. */
  of(i: number): number {
    while (this.#up[i] !== i) {
      this.#up[i] = this.#up[this.#up[i]!]!;
      i = this.#up[i]!;
    }
    return i;
  }

  /** This method makes one group of two parts. The lower number becomes the first part, so the board stays the first part of its group. */
  join(a: number, b: number): void {
    const p = this.of(a);
    const q = this.of(b);
    if (p !== q) this.#up[Math.max(p, q)] = Math.min(p, q);
  }
}

/** The order rules of a pass: part `b` stays after part `a`, and their distance decreases by no more than `slack`. */
export interface Rule {
  readonly a: number;
  readonly b: number;
  readonly slack: number;
}

/**
 * This function gives the reason why `compactLayout` does not take a layout, or `undefined`.
 * It does not take a box in another box, a box without a position, or a layout above the limit.
 */
export function compactMiss(input: LayoutInput, result: Result, options: CompactOptions = {}): string | undefined {
  const ids = new Set(input.boxes.map((b) => b.id));
  if (input.boxes.some((b) => b.parent !== undefined && ids.has(b.parent))) return "The compaction does not take a box in another box.";
  if (input.boxes.some((b) => b.x === undefined || b.y === undefined)) return "The compaction does not take a box without a position.";
  const limit = options.limit ?? COMPACT_LIMIT;
  const points = new Set(result.routes.flatMap((r) => r.points.map(keyOf)));
  const parts = input.boxes.length + (input.obstacles?.length ?? 0) + points.size;
  if (parts > limit) return `The layout has ${parts} parts, above the limit ${limit} of the compaction.`;
  return undefined;
}

/**
 * This function moves the boxes and the routes of a layout together, so that the layout takes less room.
 *
 * It alternates a pass along `x` and a pass along `y`. A pass changes one coordinate of each part. It stops when no part moves.
 * - Each segment of a route keeps its direction signs. A segment to the right stays a segment to the right, and a vertical segment stays vertical.
 *   A segment keeps its place in its route, so a route gets no new bend. The angle of a diagonal segment can change.
 * - Each part of a route stays on its side of each other part and of each box. So no crossing comes and no crossing goes.
 * - The distance of two parts does not go below its limit. The limit is the margins and the gap for two boxes, `clearance` for a route and a box, and `space` for two routes.
 *   A distance that is below its limit before the pass does not decrease.
 * - The end of a route moves with its box. A locked box and an obstacle do not move.
 * - A box that is inside the shape of the container stays inside it, with its margins and the inset. A route point inside the shape stays inside it too.
 * - The hull of the boxes does not grow on any axis. In the room that remains, the function takes the positions with the shortest routes.
 *
 * The function does not change an argument. The same layout gives the same result.
 *
 * @throws RangeError for a layout that `compactMiss` refuses, and for a bundle or a run with a point that is on no route.
 */
export function compactLayout(input: LayoutInput, result: Result, options: CompactOptions = {}): CompactLayout {
  const miss = compactMiss(input, result, options);
  if (miss !== undefined) throw new RangeError(miss);
  const board = boardOf(input, result, options);
  const start = board.points.map((p) => ({ x: p.x, y: p.y }));
  const first = { x: extentOf(board, "x"), y: extentOf(board, "y") };
  const limit = options.rounds ?? COMPACT_ROUNDS;
  let rounds = 0;
  while (rounds < limit) {
    const x = pass(board, "x");
    const y = pass(board, "y");
    if (!x && !y) break;
    rounds += 1;
  }
  const last = { x: extentOf(board, "x"), y: extentOf(board, "y") };
  const at = new Map(board.bodies.filter((b) => !b.obstacle).map((b) => [b.id, b.at]));
  const boxes = input.boxes.map((box) => ({ ...box, ...at.get(box.id)! }));
  const saved = { w: Math.max(0, first.x - last.x), h: Math.max(0, first.y - last.y) };
  return {
    input: { ...input, boxes },
    result: rounds === 0 ? withoutRoom(result, (p) => p) : withoutRoom(result, moverOf(start, board.points)),
    rounds,
    moved: boxes.filter((box, i) => Math.abs(box.x! - input.boxes[i]!.x!) > EPS || Math.abs(box.y! - input.boxes[i]!.y!) > EPS).length,
    saved,
  };
}

/** This function gives the key of a point. Two route points at one place are one part of the board. */
function keyOf(p: Point): string {
  return `${p.x},${p.y}`;
}

/** This function gives the board of a layout. */
export function boardOf(input: LayoutInput, result: Result, options: CompactOptions): Board {
  const zero = { x: 0, y: 0 };
  const bodies: Body[] = input.boxes.map((box) => {
    const m = marginSides(box.margin);
    return { id: box.id, at: { x: box.x!, y: box.y! }, size: { x: box.w, y: box.h }, before: { x: m.left, y: m.top }, after: { x: m.right, y: m.bottom }, fixed: box.locked === true, obstacle: false };
  });
  for (const o of input.obstacles ?? []) {
    const r = boundsOf(o.region);
    bodies.push({ id: o.id, at: { x: r.x, y: r.y }, size: { x: r.w, y: r.h }, before: zero, after: zero, fixed: true, obstacle: true });
  }
  const index = new Map(bodies.map((b, i) => [b.id, i]));
  const points: Record<Axis, number>[] = [];
  const known = new Map<string, number>();
  const pointOf = (p: Point): number => {
    const key = keyOf(p);
    let i = known.get(key);
    if (i === undefined) {
      i = points.push({ x: p.x, y: p.y }) - 1;
      known.set(key, i);
    }
    return i;
  };
  const routes = result.routes.map((r) => r.points.map(pointOf));
  const segments = new Map<string, readonly [number, number]>();
  for (const route of routes)
    for (let i = 1; i < route.length; i++) {
      const a = Math.min(route[i - 1]!, route[i]!);
      const b = Math.max(route[i - 1]!, route[i]!);
      if (a !== b) segments.set(`${a},${b}`, [a, b]);
    }
  const edges = new Map((input.edges ?? []).map((e) => [e.id, e]));
  const ends: [number, number][] = [];
  result.routes.forEach((r, i) => {
    const edge = edges.get(r.edge);
    const route = routes[i]!;
    if (edge === undefined || route.length === 0) return;
    ends.push([index.get(edge.source)!, route[0]!], [index.get(edge.target)!, route[route.length - 1]!]);
  });
  const own = new Map((input.pairGaps ?? []).flatMap((g) => [[`${g.a}\n${g.b}`, g.gap], [`${g.b}\n${g.a}`, g.gap]] as [string, number][]));
  const gap = input.gap ?? 0;
  const gapOf = (a: Body, b: Body, axis: Axis): number => own.get(`${a.id}\n${b.id}`) ?? a.after[axis] + b.before[axis] + (a.obstacle || b.obstacle ? 0 : gap);
  const region = input.container?.shape;
  const held = new Set<number>();
  if (region !== undefined)
    input.boxes.forEach((box, i) => {
      if (rectInRegion(region, rectOf(bodies[i]!, input.container!.inset ?? 0))) return;
      // A container with a free side has a bounding test only, but not for a circle in a circle. A move toward the start of the hull does not break the bounding test.
      const exact = input.container!.fixed === "size" || (region.kind === "circle" && box.shape?.kind === "circle");
      if (exact && countOutside({ ...input, boxes: [box] }) === 0) held.add(i);
    });
  return { bodies, points, routes, segments: [...segments.values()], ends, gapOf, ...(region === undefined ? {} : { region }), inset: input.container?.inset ?? 0, held, clearance: options.clearance ?? LANE_CLEARANCE, space: options.space ?? LANE_SPACE };
}

/** This function gives the rectangle of a body with its margins and the inset of the container. */
function rectOf(b: Body, inset: number): Rect {
  return grow({ x: b.at.x - b.before.x, y: b.at.y - b.before.y, w: b.size.x + b.before.x + b.after.x, h: b.size.y + b.before.y + b.after.y }, inset);
}

/** This function gives the hull of the boxes with their margins on one axis: its start and its end. An obstacle is not in the hull. */
export function hullOf(board: Board, axis: Axis): { lo: number; hi: number } {
  let lo = Infinity;
  let hi = -Infinity;
  for (const b of board.bodies) {
    if (b.obstacle) continue;
    lo = Math.min(lo, b.at[axis] - b.before[axis]);
    hi = Math.max(hi, b.at[axis] + b.size[axis] + b.after[axis]);
  }
  return { lo, hi };
}

/** This function gives the length of the hull of the boxes on one axis. */
function extentOf(board: Board, axis: Axis): number {
  const { lo, hi } = hullOf(board, axis);
  return hi > lo ? hi - lo : 0;
}

/** This function moves the parts of the board along one axis. It gives `true` when a part moved. */
function pass(board: Board, axis: Axis): boolean {
  const { bodies, points } = board;
  if (bodies.every((b) => b.obstacle)) return false;
  const body = (i: number): number => 1 + i;
  const point = (i: number): number => 1 + bodies.length + i;
  const count = 1 + bodies.length + points.length;
  const groups = new Groups(count);
  const rules = rulesOf(board, axis, groups, body, point);

  // The parts of each group get one node of the graph. Node 0 is the board.
  const node = new Int32Array(count);
  let nodes = 0;
  for (let i = 0; i < count; i++) node[i] = groups.of(i) === i ? nodes++ : node[groups.of(i)]!;
  const slack = new Float64Array(nodes * nodes).fill(Infinity);
  const tighten = (a: number, b: number, s: number): void => {
    const u = node[a]!;
    const v = node[b]!;
    if (u !== v) slack[u * nodes + v] = Math.min(slack[u * nodes + v]!, Math.max(0, s));
  };
  for (const r of rules) tighten(r.a, r.b, r.slack);

  // The first walls: no part goes before the start of the hull, or before the first route point.
  const hull = hullOf(board, axis);
  const firstPoint = Math.min(...points.map((p) => p[axis]));
  bodies.forEach((b, i) => {
    if (!b.obstacle) tighten(0, body(i), b.at[axis] - b.before[axis] - hull.lo);
  });
  points.forEach((p, i) => tighten(0, point(i), p[axis] - firstPoint));
  // The walls of the shape: a part that is inside the shape stops at its border.
  if (board.region !== undefined) {
    const { region, inset, held } = board;
    const wall = (part: number, rect: Rect): void => {
      if (rectInRegion(region, rect)) tighten(0, part, roomInRegion(region, rect, axis === "x" ? "left" : "top"));
    };
    bodies.forEach((b, i) => {
      if (b.obstacle) return;
      if (held.has(i)) tighten(0, body(i), 0);
      else wall(body(i), rectOf(b, inset));
    });
    points.forEach((p, i) => wall(point(i), { x: p.x, y: p.y, w: 0, h: 0 }));
  }
  const near = shortest(nodes, 0, (u, v) => slack[u * nodes + v]!);
  const least = Float64Array.from(near, (d) => (Number.isFinite(d) ? 0 - d : 0));

  // The last walls: the new end of the hull and of the route points. Then each part gets its largest shift for the same room.
  const shiftOf = (shift: Float64Array, part: number): number => shift[node[part]!]!;
  let end = -Infinity;
  let lastPoint = -Infinity;
  bodies.forEach((b, i) => {
    if (!b.obstacle) end = Math.max(end, b.at[axis] + b.size[axis] + b.after[axis] + shiftOf(least, body(i)));
  });
  points.forEach((p, i) => (lastPoint = Math.max(lastPoint, p[axis] + shiftOf(least, point(i)))));
  const room = new Float64Array(nodes).fill(Infinity);
  const wall = (part: number, d: number): void => void (room[node[part]!] = Math.min(room[node[part]!]!, Math.max(0, d)));
  room[0] = 0;
  bodies.forEach((b, i) => {
    if (!b.obstacle) wall(body(i), end - (b.at[axis] + b.size[axis] + b.after[axis] + shiftOf(least, body(i))));
  });
  points.forEach((p, i) => wall(point(i), lastPoint - (p[axis] + shiftOf(least, point(i)))));
  const far = shortest(nodes, undefined, (u, v) => Math.max(0, slack[v * nodes + u]! + least[u]! - least[v]!), room);
  const most = least.map((d, i) => d + (Number.isFinite(far[i]) ? far[i]! : 0));

  // The lower of two solutions is a solution, and so is their mean. The routes choose between the three.
  const still = most.map((d) => Math.min(d, 0));
  const middle = least.map((d, i) => (d + still[i]!) / 2);
  let best = still;
  let length = lengthWith(board, axis, still, node, point);
  for (const shift of [middle, least]) {
    const l = lengthWith(board, axis, shift, node, point);
    if (l < length - EPS) {
      best = shift;
      length = l;
    }
  }
  let changed = false;
  const apply = (at: Record<Axis, number>, part: number): void => {
    const d = shiftOf(best, part);
    if (Math.abs(d) <= EPS) return;
    at[axis] += d;
    changed = true;
  };
  bodies.forEach((b, i) => apply(b.at, body(i)));
  points.forEach((p, i) => apply(p, point(i)));
  return changed;
}

/** This function makes the groups of one pass, and gives the order rules between the parts. */
export function rulesOf(board: Board, axis: Axis, groups: Groups, body: (i: number) => number, point: (i: number) => number): Rule[] {
  const { bodies, points, segments, clearance, space } = board;
  const cross: Axis = axis === "x" ? "y" : "x";
  const rules: Rule[] = [];
  /** This function adds the rule for two parts in their order, with their distance and their least distance. */
  const keep = (a: number, b: number, distance: number, least: number): void => void rules.push({ a, b, slack: Math.max(0, distance - Math.min(Math.max(0, distance), least)) });

  bodies.forEach((b, i) => {
    if (b.fixed) groups.join(0, body(i));
  });
  for (const [b, p] of board.ends) groups.join(body(b), point(p));

  // Two bodies that see each other along the axis keep their order.
  bodies.forEach((a, i) => {
    for (let j = i + 1; j < bodies.length; j++) {
      const b = bodies[j]!;
      if (a.fixed && b.fixed) continue;
      const [p, q] = a.at[axis] <= b.at[axis] ? [a, b] : [b, a];
      const [u, v] = p === a ? [body(i), body(j)] : [body(j), body(i)];
      const d = q.at[axis] - (p.at[axis] + p.size[axis]);
      const [top, low] = a.at[cross] <= b.at[cross] ? [a, b] : [b, a];
      const between = low.at[cross] - (top.at[cross] + top.size[cross]);
      if (d >= -EPS) {
        if (between < board.gapOf(top, low, cross) - EPS) keep(u, v, d, board.gapOf(p, q, axis));
      } else if (between < -EPS) groups.join(u, v);
    }
  });

  for (const [i, j] of segments) {
    const [a, b] = points[i]![axis] <= points[j]![axis] ? [i, j] : [j, i];
    const p = points[a]!;
    const q = points[b]!;
    const d = q[axis] - p[axis];
    if (d <= EPS) groups.join(point(a), point(b));
    else keep(point(a), point(b), d, space);
    const flat = Math.abs(q[cross] - p[cross]) <= EPS;
    /** This function keeps the segment after (`side` 1) or before (`side` -1) a part. `edge` is the edge of the part, and `near` the least distance in the band. */
    const aside = (part: number, edge: number, side: 1 | -1, near: number, least: number): void => {
      const need = Math.min(Math.max(0, near), least);
      const da = side * (p[axis] - edge);
      const db = side * (q[axis] - edge);
      const both = da >= need && db >= need;
      for (const [e, own] of [[a, da], [b, db]] as const) {
        const s = Math.max(0, both ? own - need : near - need);
        rules.push(side === 1 ? { a: part, b: point(e), slack: s } : { a: point(e), b: part, slack: s });
      }
    };
    /** This function gives the place along the axis where the segment has the coordinate `c` across the axis. The segment is not flat. */
    const placeAt = (c: number): number => p[axis] + ((c - p[cross]) / (q[cross] - p[cross])) * d;
    /** This function gives the least and the largest place of the segment along the axis, in a band across the axis. */
    const inBand = (lo: number, hi: number): readonly [number, number] | undefined => {
      const low = Math.min(p[cross], q[cross]);
      const high = Math.max(p[cross], q[cross]);
      const from = Math.max(lo, low);
      const to = Math.min(hi, high);
      if (from > to) return undefined;
      if (flat) return [p[axis], q[axis]];
      const u = placeAt(from);
      const v = placeAt(to);
      return [Math.min(u, v), Math.max(u, v)];
    };

    bodies.forEach((box, k) => {
      const lo = box.at[axis];
      const hi = lo + box.size[axis];
      const top = box.at[cross];
      const low = top + box.size[cross];
      /** This function adds the rule of the segment and the box in one band. It gives `false` when the box is on no side of the segment. */
      const sided = (band: readonly [number, number]): boolean => {
        if (band[0] >= hi - EPS) aside(body(k), hi, 1, band[0] - hi, clearance);
        else if (band[1] <= lo + EPS) aside(body(k), lo, -1, lo - band[1], clearance);
        else return false;
        return true;
      };
      const wide = inBand(top - clearance, low + clearance);
      if (wide === undefined || sided(wide)) return;
      const real = inBand(top + EPS, low - EPS);
      if (real === undefined || sided(real)) return;
      // The segment goes through the box. The two parts then move together, so the count of such routes does not change.
      groups.join(body(k), point(a));
      groups.join(body(k), point(b));
    });

    if (flat) continue;
    const low = Math.min(p[cross], q[cross]);
    const high = Math.max(p[cross], q[cross]);
    points.forEach((r, k) => {
      if (k === a || k === b || r[cross] < low - EPS || r[cross] > high + EPS) return;
      const place = placeAt(Math.min(high, Math.max(low, r[cross])));
      const away = r[axis] - place;
      if (Math.abs(away) <= EPS) {
        // The point is on the segment. The three points move together, so the point stays on it.
        groups.join(point(k), point(a));
        groups.join(point(k), point(b));
      } else if (away > 0) aside(point(k), r[axis], -1, away, space);
      else aside(point(k), r[axis], 1, -away, space);
    });
  }

  // The points on one line along the axis keep their order.
  const line = points.map((_, i) => i).sort((u, v) => points[u]![cross] - points[v]![cross] || points[u]![axis] - points[v]![axis] || u - v);
  for (let i = 0; i < line.length; ) {
    let j = i + 1;
    while (j < line.length && points[line[j]!]![cross] - points[line[j - 1]!]![cross] <= EPS) j += 1;
    const row = line.slice(i, j).sort((u, v) => points[u]![axis] - points[v]![axis] || u - v);
    for (let k = 1; k < row.length; k++) {
      const d = points[row[k]!]![axis] - points[row[k - 1]!]![axis];
      if (d <= EPS) groups.join(point(row[k - 1]!), point(row[k]!));
      else keep(point(row[k - 1]!), point(row[k]!), d, space);
    }
    i = j;
  }

  // Two diagonal segments of a route on one line stay on one line, so the route gets no new bend.
  for (const route of board.routes)
    for (let i = 2; i < route.length; i++) {
      const [u, v, w] = [points[route[i - 2]!]!, points[route[i - 1]!]!, points[route[i]!]!];
      const [ax, ay, bx, by] = [v.x - u.x, v.y - u.y, w.x - v.x, w.y - v.y];
      const scale = Math.hypot(ax, ay) * Math.hypot(bx, by);
      if (scale <= EPS || Math.abs(v[cross] - u[cross]) <= EPS) continue;
      if (Math.abs(ax * by - ay * bx) <= EPS * scale && ax * bx + ay * by > 0) {
        groups.join(point(route[i - 2]!), point(route[i - 1]!));
        groups.join(point(route[i - 1]!), point(route[i]!));
      }
    }
  return rules;
}

/** This function gives the shortest distance to each node of a dense graph with weights of 0 or more. It starts from one node or from start distances. */
function shortest(count: number, from: number | undefined, weight: (u: number, v: number) => number, start?: Float64Array): Float64Array {
  const best = start === undefined ? new Float64Array(count).fill(Infinity) : Float64Array.from(start);
  if (from !== undefined) best[from] = 0;
  const done = new Uint8Array(count);
  for (let step = 0; step < count; step++) {
    let u = -1;
    for (let i = 0; i < count; i++) if (done[i] === 0 && best[i]! < Infinity && (u < 0 || best[i]! < best[u]!)) u = i;
    if (u < 0) break;
    done[u] = 1;
    for (let v = 0; v < count; v++) {
      if (done[v] === 1) continue;
      const d = best[u]! + weight(u, v);
      if (d < best[v]!) best[v] = d;
    }
  }
  return best;
}

/** This function gives the length of all routes after the shifts of a pass. */
function lengthWith(board: Board, axis: Axis, shift: Float64Array, node: Int32Array, point: (i: number) => number): number {
  const cross: Axis = axis === "x" ? "y" : "x";
  let sum = 0;
  for (const route of board.routes)
    for (let i = 1; i < route.length; i++) {
      const a = board.points[route[i - 1]!]!;
      const b = board.points[route[i]!]!;
      sum += Math.hypot(b[axis] + shift[node[point(route[i]!)]!]! - a[axis] - shift[node[point(route[i - 1]!)]!]!, b[cross] - a[cross]);
    }
  return sum;
}

/** This function gives the function that finds the new place of a route point, of a trunk point or of a run point. */
export function moverOf(before: readonly Point[], after: readonly Point[]): (p: Point) => Point {
  const known = new Map(before.map((p, i) => [keyOf(p), i]));
  return (p) => {
    let i = known.get(keyOf(p));
    if (i === undefined) {
      let near = SHARED_EPS;
      before.forEach((q, k) => {
        const d = Math.hypot(p.x - q.x, p.y - q.y);
        if (d <= near) {
          near = d;
          i = k;
        }
      });
    }
    if (i === undefined) throw new RangeError(`The point ${keyOf(p)} of a bundle or a run is on no route.`);
    return { x: after[i]!.x, y: after[i]!.y };
  };
}

/** This function gives a result with each point moved, and without the parts that the move makes wrong. */
export function withoutRoom(result: Result, move: (p: Point) => Point): Result {
  const { levels: _levels, ...rest } = result;
  return {
    ...rest,
    routes: result.routes.map((r) => ({ ...r, points: r.points.map(move) })),
    ...(result.bundles === undefined ? {} : { bundles: result.bundles.map(({ room: _room, ...b }) => ({ ...b, trunk: b.trunk.map(move) })) }),
    ...(result.runs === undefined ? {} : { runs: result.runs.map(({ room: _room, ...r }) => ({ ...r, points: r.points.map(move) })) }),
  };
}
