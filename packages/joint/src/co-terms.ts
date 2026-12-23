// The energy terms that read what a router does with the boxes (`docs/CO-OPTIMIZATION.md`). They let a packer pay for its routes, with no router in the loop.
// It does not use Node, so the site can use it in a Web Worker.
import { type LayoutBox, type Point, type Port, portPoint, randomInt, type Side } from "@mark1russell7/layout-contract";
import { type EnergyProblem, type EnergyTerm, type Places } from "./energy.ts";
import type { EnergyMove } from "./optimizer.ts";

/** This function gives the links that read a moved box, each one time, or all the links without `moved`. */
function linksToRead(problem: EnergyProblem, moved: readonly number[] | undefined): Iterable<number> {
  if (moved === undefined) return problem.links.keys();
  return moved.length === 1 ? problem.incident[moved[0]!]! : new Set(moved.flatMap((i) => problem.incident[i]!));
}

/**
 * The estimate of the route length: the mean Manhattan distance between the centers of the two ends of an edge, in length units.
 * A route goes along two axes, so this value is nearer to its length than the straight line. It is `joint.straight.length` with another unit.
 */
export const WIRE_TERM: EnergyTerm = {
  id: "wire",
  prepare: (problem) => {
    const { boxes, links, unit } = problem;
    const wire = (p: Places, a: number, b: number): number =>
      Math.abs(p.x[a]! + boxes[a]!.w / 2 - p.x[b]! - boxes[b]!.w / 2) + Math.abs(p.y[a]! + boxes[a]!.h / 2 - p.y[b]! - boxes[b]!.h / 2);
    return (p, moved) => {
      let sum = 0;
      for (const k of linksToRead(problem, moved)) sum += wire(p, links[k]!.a, links[k]!.b);
      return links.length === 0 ? 0 : sum / (links.length * unit);
    };
  },
};

/** The end of an estimated route on its box: its place from the corner of the box, and the side that it leaves. */
interface Plug {
  readonly at: Point;
  readonly side?: Side;
}

/** This function gives the side of the border that holds a point of a box, or `undefined` for a corner and for a point inside. */
function sideAt(box: LayoutBox, p: Point): Side | undefined {
  const sides: Side[] = [];
  if (p.y <= 0) sides.push("top");
  if (p.x >= box.w) sides.push("right");
  if (p.y >= box.h) sides.push("bottom");
  if (p.x <= 0) sides.push("left");
  return sides.length === 1 ? sides[0] : undefined;
}

/** This function gives the plug of a port. A port with only a side gets the middle of the side, and an edge without a port gets the center. */
function plugOf(box: LayoutBox, port: Port | undefined): Plug {
  if (port === undefined) return { at: { x: box.w / 2, y: box.h / 2 } };
  const at = portPoint(box, port) ?? (port.side === undefined ? undefined : portPoint(box, { id: port.id, side: port.side, along: 0.5 }));
  if (at === undefined) return { at: { x: box.w / 2, y: box.h / 2 } };
  const side = port.side ?? sideAt(box, at);
  return side === undefined ? { at } : { at, side };
}

/**
 * This function gives the extra length of a route that leaves a box on the side away from its goal. The route then goes along the side to a corner first.
 * `dx` and `dy` go from the plug to the goal. The value is 0 when the goal is on the open side of the plug.
 */
function aroundOwnBox(box: LayoutBox, plug: Plug, dx: number, dy: number): number {
  if (plug.side === undefined) return 0;
  const flat = plug.side === "top" || plug.side === "bottom";
  const out = plug.side === "top" ? -dy : plug.side === "bottom" ? dy : plug.side === "left" ? -dx : dx;
  if (out >= 0) return 0;
  // The way along the side to the corner `c` and back to the goal `g`, less the way that the Manhattan distance has.
  const [g, before, after] = flat ? [dx, -plug.at.x, box.w - plug.at.x] : [dy, -plug.at.y, box.h - plug.at.y];
  const extra = (c: number): number => Math.abs(c) + Math.abs(g - c) - Math.abs(g);
  return Math.min(extra(before), extra(after));
}

/**
 * The estimate of the route length between the ports: the mean Manhattan distance between the two plugs of an edge, in length units.
 * A plug that leaves its box on the side away from the goal adds the way around its own box. Thus a low value turns the ports to their boxes.
 * On an input without ports, the value is the value of `wire`.
 */
export const PORTS_TERM: EnergyTerm = {
  id: "ports",
  prepare: (problem) => {
    const { boxes, links, unit } = problem;
    const plugs = links.map((l) => [plugOf(boxes[l.a]!, l.portA), plugOf(boxes[l.b]!, l.portB)] as const);
    return (p, moved) => {
      let sum = 0;
      for (const k of linksToRead(problem, moved)) {
        const { a, b } = links[k]!;
        const [from, to] = plugs[k]!;
        const dx = p.x[b]! + to.at.x - p.x[a]! - from.at.x;
        const dy = p.y[b]! + to.at.y - p.y[a]! - from.at.y;
        sum += Math.abs(dx) + Math.abs(dy) + aroundOwnBox(boxes[a]!, from, dx, dy) + aroundOwnBox(boxes[b]!, to, -dx, -dy);
      }
      return links.length === 0 ? 0 : sum / (links.length * unit);
    };
  },
};

/** The least side of the area of an edge in the demand map, in length units. Two boxes on one line have an area without a width. */
export const DEMAND_LEAST = 0.25;

/** The area between the two ends of a link, and its demand: the wire for each unit of area. */
interface Demand {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly density: number;
}

/**
 * The route demand map: each edge gives its wire, with one density, to the rectangle between the centers of its two ends (RUDY, Spindler and Johannes 2007).
 * The value has two parts, and the two are 0 on a layout where no area has more than one use.
 *
 * - The overlap of two edges: the shared area times the two densities. Its sum is the integral of the square of the map, without the part of each edge with itself.
 * - The overlap of an edge and a box that is not one of its ends: the shared area times the density, in length units. This wire must go around the box.
 *
 * The parts are sums over pairs. Thus the value needs no grid, and a move reads only the pairs of its boxes.
 */
export const DEMAND_TERM: EnergyTerm = {
  id: "demand",
  prepare: (problem) => {
    const { boxes, links, incident, unit } = problem;
    const least = DEMAND_LEAST * unit;
    const demandOf = (p: Places, k: number): Demand => {
      const { a, b } = links[k]!;
      const [ax, ay] = [p.x[a]! + boxes[a]!.w / 2, p.y[a]! + boxes[a]!.h / 2];
      const [bx, by] = [p.x[b]! + boxes[b]!.w / 2, p.y[b]! + boxes[b]!.h / 2];
      const w = Math.max(least, Math.abs(ax - bx));
      const h = Math.max(least, Math.abs(ay - by));
      const [cx, cy] = [(ax + bx) / 2, (ay + by) / 2];
      return { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2, density: (w + h) / (w * h) };
    };
    const shared = (d: Demand, x0: number, y0: number, x1: number, y1: number): number => {
      const w = Math.min(d.x1, x1) - Math.max(d.x0, x0);
      const h = Math.min(d.y1, y1) - Math.max(d.y0, y0);
      return w > 0 && h > 0 ? w * h : 0;
    };
    const onBox = (p: Places, d: Demand, i: number): number => shared(d, p.x[i]!, p.y[i]!, p.x[i]! + boxes[i]!.w, p.y[i]! + boxes[i]!.h) * d.density;
    return (p, moved) => {
      if (links.length === 0) return 0;
      const demands = links.map((_, k) => demandOf(p, k));
      const isRead = new Uint8Array(links.length);
      const chosen = moved === undefined ? [...links.keys()] : [...new Set(moved.flatMap((i) => incident[i]!))];
      let wires = 0;
      let around = 0;
      for (const k of chosen) {
        isRead[k] = 1;
        const d = demands[k]!;
        for (let m = 0; m < links.length; m++) {
          if (isRead[m] === 1) continue;
          const o = demands[m]!;
          wires += shared(d, o.x0, o.y0, o.x1, o.y1) * d.density * o.density;
        }
        for (let i = 0; i < boxes.length; i++) if (i !== links[k]!.a && i !== links[k]!.b) around += onBox(p, d, i);
      }
      // The links that did not move still go over the boxes that moved.
      if (moved !== undefined)
        for (let k = 0; k < links.length; k++) {
          if (isRead[k] === 1) continue;
          for (const i of moved) if (i !== links[k]!.a && i !== links[k]!.b) around += onBox(p, demands[k]!, i);
        }
      return wires / links.length + around / (links.length * unit);
    };
  },
};

/** The part of a side at each corner that a straight edge without a port does not use, as a share of the side. */
const CORNER = 0.25;

/** The places on a box where a straight edge can leave it, from the corner of the box. `x` is for a vertical edge, and `y` for a horizontal edge. */
interface Doors {
  readonly x?: readonly [low: number, high: number];
  readonly y?: readonly [low: number, high: number];
  readonly side?: Side;
}

/** This function gives the doors of a port. A port with a place has a door of one point. A port with a side has doors for the edges through that side. */
function doorsOf(box: LayoutBox, port: Port | undefined): Doors {
  const at = port === undefined ? undefined : portPoint(box, port);
  const side = port?.side ?? (at === undefined ? undefined : sideAt(box, at));
  const x = at === undefined ? ([box.w * CORNER, box.w * (1 - CORNER)] as const) : ([at.x, at.x] as const);
  const y = at === undefined ? ([box.h * CORNER, box.h * (1 - CORNER)] as const) : ([at.y, at.y] as const);
  if (side === undefined) return { x, y };
  return side === "top" || side === "bottom" ? { x, side } : { y, side };
}

/** The move along one axis that makes a link straight: the axis, and the signed distance that the end `b` must move. */
interface Offset {
  readonly axis: "x" | "y";
  readonly by: number;
}

/** This function gives the signed distance from the interval `b` to the interval `a`. It is 0 when they have a common point. */
const apart = (a: readonly [number, number], b: readonly [number, number]): number => (b[0] > a[1] ? a[1] - b[0] : b[1] < a[0] ? a[0] - b[1] : 0);

/** This function tells if a side looks at a goal along the line of an edge. `along` is the signed way to the goal on that line. An end without a side looks at each goal. */
function looksAt(side: Side | undefined, axis: "x" | "y", along: number): boolean {
  if (side === undefined) return true;
  const ahead = axis === "x" ? "bottom" : "right";
  const back = axis === "x" ? "top" : "left";
  return along > 0 ? side === ahead : along < 0 ? side === back : false;
}

/** This function gives the offsets of a link: one for each axis where its two doors look at each other. */
function offsetsOf(boxes: readonly LayoutBox[], p: Places, a: number, b: number, from: Doors, to: Doors): Offset[] {
  const out: Offset[] = [];
  const dx = p.x[b]! + boxes[b]!.w / 2 - p.x[a]! - boxes[a]!.w / 2;
  const dy = p.y[b]! + boxes[b]!.h / 2 - p.y[a]! - boxes[a]!.h / 2;
  const line = (axis: "x" | "y", s: readonly [number, number], t: readonly [number, number], along: number): void => {
    if (!looksAt(from.side, axis, along) || !looksAt(to.side, axis, -along)) return;
    const at = p[axis];
    out.push({ axis, by: apart([at[a]! + s[0], at[a]! + s[1]], [at[b]! + t[0], at[b]! + t[1]]) });
  };
  if (from.x !== undefined && to.x !== undefined) line("x", from.x, to.x, dy);
  if (from.y !== undefined && to.y !== undefined) line("y", from.y, to.y, dx);
  return out;
}

/** This function gives the doors of the two ends of each link. */
const linkDoors = ({ boxes, links }: EnergyProblem): (readonly [Doors, Doors])[] => links.map((l) => [doorsOf(boxes[l.a]!, l.portA), doorsOf(boxes[l.b]!, l.portB)] as const);

/**
 * The alignment of the linked boxes: the mean least move of a box that makes its edge one straight line, in length units.
 * A link has the value 0 when its two boxes have a common part along one axis, without the corners. Its value is at most 1.
 * A port with a place must be on the line, and its side must look at the other box. The boxes between the two ends do not count.
 */
export const ALIGN_TERM: EnergyTerm = {
  id: "align",
  prepare: (problem) => {
    const { boxes, links, unit } = problem;
    const doors = linkDoors(problem);
    return (p, moved) => {
      let sum = 0;
      for (const k of linksToRead(problem, moved)) {
        const { a, b } = links[k]!;
        sum += offsetsOf(boxes, p, a, b, ...doors[k]!).reduce((least, o) => Math.min(least, Math.abs(o.by) / unit), 1);
      }
      return links.length === 0 ? 0 : sum / links.length;
    };
  },
};

/** The move `align`: one end of a link moves along one axis, by the least distance that makes the edge straight. A link that is straight gives no try. */
export const ALIGN_MOVE: EnergyMove = {
  id: "align",
  prepare: (problem) => {
    const { boxes, links } = problem;
    const doors = linkDoors(problem);
    return (p, random) => {
      if (links.length === 0) return undefined;
      const k = randomInt(random, 0, links.length - 1);
      const { a, b } = links[k]!;
      const offsets = offsetsOf(boxes, p, a, b, ...doors[k]!);
      if (offsets.length === 0 || offsets.some((o) => o.by === 0)) return undefined;
      const { axis, by } = offsets[randomInt(random, 0, offsets.length - 1)]!;
      const [i, step] = randomInt(random, 0, 1) === 0 ? [a, -by] : [b, by];
      return { items: [i], to: [{ x: p.x[i]! + (axis === "x" ? step : 0), y: p.y[i]! + (axis === "y" ? step : 0) }] };
    };
  },
};

/** The terms of this module, by id. */
export const CO_TERMS: readonly EnergyTerm[] = Object.freeze([WIRE_TERM, PORTS_TERM, DEMAND_TERM, ALIGN_TERM]);
