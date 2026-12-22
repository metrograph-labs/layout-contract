// The energy terms that read what a router does with the boxes (`docs/CO-OPTIMIZATION.md`). They let a packer pay for its routes, with no router in the loop.
// It does not use Node, so the site can use it in a Web Worker.
import { type LayoutBox, type Point, type Port, portPoint, type Side } from "@mark1russell7/layout-contract";
import { type EnergyProblem, type EnergyTerm, type Places } from "./energy.ts";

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

/** The terms of this module, by id. */
export const CO_TERMS: readonly EnergyTerm[] = Object.freeze([WIRE_TERM, PORTS_TERM]);
