// The energy terms that read what a router does with the boxes (`docs/CO-OPTIMIZATION.md`). They let a packer pay for its routes, with no router in the loop.
// It does not use Node, so the site can use it in a Web Worker.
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

/** The terms of this module, by id. */
export const CO_TERMS: readonly EnergyTerm[] = Object.freeze([WIRE_TERM]);
