// The orbit of a box: a soft ring that the layout keeps mostly clear, and the measure of what enters it (`docs/OBJECTIVE-FAMILIES.md`).
import { median } from "@mark1russell7/rigor-statistics";
import { nearestGaps, type PlacedBox } from "./balance.ts";
import { grow, type Margin, overlapOf, type Point, type Rect } from "@mark1russell7/layout-geometry";
import type { LayoutInput } from "./input.ts";
import type { Objective } from "./objective.ts";

/** A placed box with an optional orbit. */
export interface OrbitBox extends PlacedBox {
  readonly orbit?: Margin;
}

/** What enters the orbits of a drawing. */
export interface OrbitIntrusion {
  /** The share of the area of all the rings that other boxes cover. */
  readonly boxes: number;
  /** The share of the length of all the lines that lies in the orbit of a box that is not an end of the line. */
  readonly lines: number;
}

/** This function gives the input with the orbit `orbit` on each box that has none. */
export function withOrbits(input: LayoutInput, orbit: Margin): LayoutInput {
  const { hash: _hash, ...rest } = input;
  return { ...rest, boxes: input.boxes.map((b) => (b.orbit === undefined ? { ...b, orbit } : b)) };
}

/**
 * This function gives the objective with the orbits as a soft cost. The two orbit measures go into the last tier, each with the weight `weight`.
 * A layout with a neighbour or a line in an orbit then wins only when the other terms of that tier weigh more. The id gets the end `+orbit`.
 */
export function withOrbitCost(objective: Objective, weight = 1): Objective {
  const last = objective.tiers.length - 1;
  const cost = [{ measure: "structure.orbit.boxes", weight }, { measure: "structure.orbit.lines", weight }];
  return { ...objective, id: `${objective.id}+orbit`, tiers: objective.tiers.map((tier, i) => (i === last ? { ...tier, terms: [...tier.terms, ...cost] } : tier)) };
}

/** This function gives the median gap between a box and its nearest box, as a scale for an orbit. Fewer than 2 boxes give 0. */
export function medianGap(boxes: readonly Rect[]): number {
  return boxes.length < 2 ? 0 : median(nearestGaps(boxes));
}

/** This function gives the area of the overlap of two rectangles. */
function commonArea(a: Rect, b: Rect): number {
  const o = overlapOf(a, b);
  return o.x > 0 && o.y > 0 ? o.x * o.y : 0;
}

/** This function gives the part of the segment `ab` that is inside the rectangle, as two fractions from 0 to 1. A segment on the border is outside. */
function insidePart(a: Point, b: Point, r: Rect): readonly [number, number] | undefined {
  let from = 0;
  let to = 1;
  for (const [p, d, low, high] of [
    [a.x, b.x - a.x, r.x, r.x + r.w],
    [a.y, b.y - a.y, r.y, r.y + r.h],
  ] as const) {
    if (d === 0) {
      if (p <= low || p >= high) return undefined;
      continue;
    }
    const s = (low - p) / d;
    const t = (high - p) / d;
    from = Math.max(from, Math.min(s, t));
    to = Math.min(to, Math.max(s, t));
  }
  return to > from ? [from, to] : undefined;
}

/**
 * This function gives the intrusion into the orbits of the placed boxes. A drawing with no orbit above 0 gives `undefined`.
 *
 * - The ring of a box is its orbit without the box. The boxes do not overlap each other, as in the output of a packer.
 * - A line enters the orbits of its own two boxes for free, because it must reach them.
 * - A stretch of a line in two orbits counts one time.
 */
export function orbitIntrusion(boxes: readonly OrbitBox[], lines: readonly { readonly source: string; readonly target: string; readonly points: readonly Point[] }[]): OrbitIntrusion | undefined {
  const orbits = boxes.flatMap((box) => {
    if (box.orbit === undefined) return [];
    const rect = grow(box, box.orbit);
    const ring = rect.w * rect.h - box.w * box.h;
    return ring > 0 ? [{ box, rect, ring }] : [];
  });
  if (orbits.length === 0) return undefined;
  let area = 0;
  let covered = 0;
  for (const { box, rect, ring } of orbits) {
    area += ring;
    let inside = 0;
    for (const other of boxes) if (other !== box) inside += commonArea(rect, other) - commonArea(box, other);
    covered += Math.min(ring, inside);
  }
  let length = 0;
  let entered = 0;
  for (const line of lines) {
    const foreign = orbits.filter((o) => o.box.id !== line.source && o.box.id !== line.target);
    for (let i = 1; i < line.points.length; i++) {
      const a = line.points[i - 1]!;
      const b = line.points[i]!;
      const l = Math.hypot(b.x - a.x, b.y - a.y);
      length += l;
      const spans = foreign.flatMap((o) => {
        const part = insidePart(a, b, o.rect);
        return part === undefined ? [] : [part];
      });
      spans.sort((p, q) => p[0] - q[0]);
      let end = 0;
      for (const [s, t] of spans) {
        if (t > end) entered += (t - Math.max(s, end)) * l;
        end = Math.max(end, t);
      }
    }
  }
  return { boxes: covered / area, lines: length === 0 ? 0 : Math.min(1, entered / length) };
}
