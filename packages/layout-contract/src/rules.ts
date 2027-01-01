import { isRecord } from "@mark1russell7/optional/read";
import { countAnchorBreaks } from "./anchor.ts";
import {
  boundsOf,
  convexCorners,
  convexOverlap,
  cornersInConvex,
  grow,
  marginSides,
  overlapOf,
  pointInRings,
  signedRegionDistance,
  translate,
  type Margin,
  type Point,
  type Rect,
  type Region,
  type Ring,
  type Side,
} from "@mark1russell7/layout-geometry/plane";
import type { LayoutBox, LayoutContainer, LayoutInput, Obstacle, PairGap } from "./input.ts";
import { applyPack, type PackOutput } from "./output.ts";
import { isPlace, isPoint, regionProblems } from "./output-check.ts";
import { shapeFits, sizeFits } from "./resize.ts";
import { SHAPE_KIND_IDS, type ShapeSupport } from "./shapes.ts";
import { DEFAULT_TOLERANCE, EPS, RECORD_EPS } from "./tolerance.ts";
import { turnBox } from "./turn.ts";

/** This function gives the area of a placed box: its shape or its rectangle, at its position. A box without a position gives `undefined`. */
export function placedRect(box: LayoutBox): Rect | undefined {
  if (box.x === undefined || box.y === undefined) return undefined;
  if (box.shape === undefined) return { x: box.x, y: box.y, w: box.w, h: box.h };
  const b = boundsOf(box.shape);
  return { x: box.x + b.x, y: box.y + b.y, w: b.w, h: b.h };
}

/**
 * The version of the rules that count `no-overlap` and `in-container`. A record states it in `LayoutRecord.hardRule`.
 *
 * - Version 1 counts each shape by its bounding box. On a circle, that count is an upper bound. A count over 0 proves nothing.
 * - Version 2 counts two circles, and a circle in a circle container, by the distance of the centers. The other pairs stay on the bounding box.
 * - Version 3 counts a pair with a convex polygon by the separating axis theorem. The other box is a rectangle or a convex polygon, and neither box has a margin.
 *   A convex polygon without a margin in a convex container counts by its corners. The counts of the other inputs do not change.
 * - Version 4 counts an output with a value that is not of the format. A box with a bad placement does not hide the breaks of the other boxes.
 *   It counts against the input. An output cannot change a fixed side of the container or move an obstacle without `move`.
 *   A turn of a box without `turnable` counts in `size-kept`.
 *   The counts of an output without a problem of `outputProblems` do not change.
 * - Version 5 counts a circle beside another shape or an obstacle by the distance to the true border.
 *   A circle in a polygon or an ellipse container counts by that distance too.
 *   A count of version 5 is the count of version 4 or less. The counts of an input without a circle do not change.
 */
export const HARD_RULE_VERSION = 5;

/** A circle at its place on the board: its center and its radius, without a margin. */
export interface PlacedCircle {
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
}

/** This function gives the circle of a placed box. A box without a position, or with another shape, gives `undefined`. */
export function placedCircle(box: LayoutBox): PlacedCircle | undefined {
  if (box.shape?.kind !== "circle" || box.x === undefined || box.y === undefined) return undefined;
  return { cx: box.x + box.shape.cx, cy: box.y + box.shape.cy, r: box.shape.r };
}

/**
 * This function gives the corners of a placed box on the board, when its outline is convex and it has no margin. Each other box gives `undefined`.
 * A box without a shape is its rectangle. A box with a shape gives `convexCorners` of the shape at the position of the box.
 */
export function placedConvex(box: LayoutBox): Ring | undefined {
  if (box.x === undefined || box.y === undefined) return undefined;
  const m = marginSides(box.margin);
  if (m.top !== 0 || m.right !== 0 || m.bottom !== 0 || m.left !== 0) return undefined;
  const corners = convexCorners(box.shape ?? { kind: "rect", x: 0, y: 0, w: box.w, h: box.h });
  if (corners === undefined) return undefined;
  const { x, y } = box;
  return corners.map(([cx, cy]) => [cx + x, cy + y] as const);
}

/** This function gives the largest side of a margin. A circle has one distance to the things near it, so its margin is this side. */
function marginReach(margin: Margin | undefined): number {
  const m = marginSides(margin);
  return Math.max(m.top, m.right, m.bottom, m.left);
}

/** This function tells if the centers of two circles are nearer than `need`. It compares the squares, so it does not take a root. */
function nearerThan(a: PlacedCircle, b: PlacedCircle, need: number): boolean {
  if (need <= 0) return false;
  const dx = a.cx - b.cx;
  const dy = a.cy - b.cy;
  return dx * dx + dy * dy < need * need;
}

/**
 * This function tells if two placed boxes break `no-overlap`. It is the rule for one pair of `countOverlaps`.
 *
 * - Two circles break the rule when their centers are nearer than the two radii and the two margins, less `tolerance`. The margin of a circle is the largest side of its margin.
 * - Another pair breaks the rule when the bounding boxes with their margins overlap by more than `tolerance` on each axis. With a shape that is not a rectangle, this test is an upper bound.
 * - A pair of a circle and another shape also needs the center to be near the shape. The limit is the radius and the margins, less `tolerance`.
 *   Thus that pair is exact.
 *   A rectangle grows by its margin. The margin of another shape is its largest side, as for a circle.
 * - A pair with a convex polygon and no margin also needs an overlap over `tolerance` on the normal of each side (`convexOverlap`). Thus that pair is exact.
 * - With `gap`, the gap replaces the two margins. Two circles are then apart by the two radii and the gap. For another pair, one box grows by the gap.
 * - A box without a position does not overlap.
 */
export function shapesOverlap(a: LayoutBox, b: LayoutBox, tolerance: number = DEFAULT_TOLERANCE.overlap, gap?: number): boolean {
  const ca = placedCircle(a);
  const cb = placedCircle(b);
  if (ca !== undefined && cb !== undefined) return nearerThan(ca, cb, ca.r + cb.r + (gap ?? marginReach(a.margin) + marginReach(b.margin)) - tolerance);
  const ra = placedRect(a);
  const rb = placedRect(b);
  if (ra === undefined || rb === undefined) return false;
  const o = gap === undefined ? overlapOf(grow(ra, a.margin), grow(rb, b.margin)) : overlapOf(grow(ra, gap), rb);
  if (!(o.x > tolerance && o.y > tolerance)) return false;
  return !(circleApart(a, b, tolerance, gap) || (gap === undefined && convexApart(a, b, tolerance)));
}

/** This function gives the outline of a placed box on the board, without its margin. A box without a shape gives its rectangle, and a box without a position gives `undefined`. */
function placedRegion(box: LayoutBox): Region | undefined {
  if (box.x === undefined || box.y === undefined) return undefined;
  return box.shape === undefined ? { kind: "rect", x: box.x, y: box.y, w: box.w, h: box.h } : translate(box.shape, box.x, box.y);
}

/**
 * This function tells if a circle and a box of another shape are apart, for `no-overlap` of version 5. It reads the distance from the center to the true border of the shape.
 * A pair without a circle and a pair of two circles give `false`, so their counts do not change. With `gap`, the gap replaces the two margins.
 */
function circleApart(a: LayoutBox, b: LayoutBox, tolerance: number, gap: number | undefined): boolean {
  const ca = placedCircle(a);
  const cb = placedCircle(b);
  if ((ca === undefined) === (cb === undefined)) return false;
  const [round, disc, other] = ca === undefined ? [b, cb!, a] : [a, ca, b];
  const region = placedRegion(other);
  if (region === undefined) return false;
  const reach = disc.r + (gap ?? marginReach(round.margin)) - tolerance;
  const center = { x: disc.cx, y: disc.cy };
  if (region.kind === "rect") return signedRegionDistance(center, gap === undefined ? { kind: "rect", ...grow(region, other.margin) } : region) >= reach;
  return signedRegionDistance(center, region) >= reach + (gap === undefined ? marginReach(other.margin) : 0);
}

/**
 * This function tells if the separating axis theorem puts two placed boxes apart, for `no-overlap` of version 3.
 * Only a pair with a box of a `polygon` shape is tested, and both boxes need `placedConvex`. Each other pair gives `false`, so its count does not change.
 */
function convexApart(a: LayoutBox, b: LayoutBox, tolerance: number): boolean {
  if (a.shape?.kind !== "polygon" && b.shape?.kind !== "polygon") return false;
  const ca = placedConvex(a);
  const cb = placedConvex(b);
  return ca !== undefined && cb !== undefined && convexOverlap(ca, cb) <= tolerance;
}

/** This function gives the gap of each pair of `pairGaps` by `pairKey`. The first entry of a pair wins. A pair of one box has no gap. */
function gapsOf(pairGaps: readonly PairGap[] | undefined): Map<string, number> {
  const gaps = new Map<string, number>();
  for (const p of pairGaps ?? []) {
    const key = pairKey(p.a, p.b);
    if (p.a !== p.b && !gaps.has(key)) gaps.set(key, p.gap);
  }
  return gaps;
}

/**
 * This function counts the pairs of placed boxes that break `no-overlap`. `shapesOverlap` is the rule for one pair.
 * Two circles count by the distance of their centers, and a circle beside another shape counts by the distance to that shape (version 5). Each other pair counts by the bounding boxes.
 * A pair with a convex polygon and no margin also needs an overlap on the normal of each side, so it is exact (version 3).
 *
 * A pair of `pairGaps`, in either order, uses its `gap` in place of the two margins. One box grows by the gap, and the other box does not grow.
 * Thus the pair breaks the rule only when the boxes are nearer than the gap on each axis. The other pairs do not change.
 */
export function countOverlaps(boxes: readonly LayoutBox[], tolerance: number = DEFAULT_TOLERANCE.overlap, pairGaps?: readonly PairGap[]): number {
  const circles = circleOverlaps(boxes, tolerance, pairGaps);
  if (pairGaps === undefined || pairGaps.length === 0) return circles + marginOverlaps(boxes, tolerance, undefined);
  const gaps = gapsOf(pairGaps);
  const raw = new Map<string, LayoutBox>();
  for (const box of boxes) {
    if (placedRect(box) !== undefined && !raw.has(box.id)) raw.set(box.id, box);
  }
  let count = circles + marginOverlaps(boxes, tolerance, gaps);
  for (const [key, gap] of gaps) {
    const [a, b] = JSON.parse(key) as [string, string];
    const ba = raw.get(a);
    const bb = raw.get(b);
    if (ba === undefined || bb === undefined) continue;
    if (placedCircle(ba) !== undefined && placedCircle(bb) !== undefined) continue;
    if (shapesOverlap(ba, bb, tolerance, gap)) count++;
  }
  return count;
}

/** This function gives the key of a pair of box ids, with the same key for each order. */
const pairKey = (a: string, b: string): string => JSON.stringify(a < b ? [a, b] : [b, a]);

/**
 * This function counts the pairs of placed circles that break `no-overlap`, by the distance of their centers. Each other box does not count.
 *
 * - Two circles break the rule when their centers are nearer than the two radii, the two margins and `gap`, less `tolerance`.
 * - The margin of a circle is the largest side of its margin.
 * - A pair of `pairGaps` is apart by the two radii and its gap, in place of the margins and `gap`.
 * - `gap` has the default 0. The rule `no-overlap` does not read `LayoutInput.gap`, so `countOverlaps` gives no value. An engine that keeps the gap between circles gives it here.
 */
export function circleOverlaps(boxes: readonly LayoutBox[], tolerance: number = DEFAULT_TOLERANCE.overlap, pairGaps?: readonly PairGap[], gap = 0): number {
  const gaps = gapsOf(pairGaps);
  const discs: { readonly id: string; readonly c: PlacedCircle; readonly reach: number }[] = [];
  const first = new Map<string, PlacedCircle>();
  for (const box of boxes) {
    const c = placedCircle(box);
    if (c === undefined) continue;
    discs.push({ id: box.id, c, reach: c.r + marginReach(box.margin) + gap / 2 });
    if (!first.has(box.id)) first.set(box.id, c);
  }
  discs.sort((a, b) => a.c.cx - a.reach - (b.c.cx - b.reach));
  let count = 0;
  for (let i = 0; i < discs.length; i++) {
    const a = discs[i]!;
    for (let j = i + 1; j < discs.length; j++) {
      const b = discs[j]!;
      if (b.c.cx - b.reach >= a.c.cx + a.reach - tolerance) break;
      if (gaps.has(pairKey(a.id, b.id))) continue;
      if (nearerThan(a.c, b.c, a.reach + b.reach - tolerance)) count++;
    }
  }
  for (const [key, g] of gaps) {
    const [a, b] = JSON.parse(key) as [string, string];
    const ca = first.get(a);
    const cb = first.get(b);
    if (ca !== undefined && cb !== undefined && nearerThan(ca, cb, ca.r + cb.r + g - tolerance)) count++;
  }
  return count;
}

/**
 * This function counts the overlaps by the bounding boxes with their margins. It skips the pairs of `skip` and the pairs of two circles.
 * A pair that `circleApart` or `convexApart` puts apart does not count.
 */
function marginOverlaps(boxes: readonly LayoutBox[], tolerance: number, skip: ReadonlyMap<string, number> | undefined): number {
  const rects: { readonly box: LayoutBox; readonly id: string; readonly r: Rect; readonly circle: boolean }[] = [];
  for (const box of boxes) {
    const r = placedRect(box);
    if (r !== undefined) rects.push({ box, id: box.id, r: grow(r, box.margin), circle: box.shape?.kind === "circle" });
  }
  rects.sort((a, b) => a.r.x - b.r.x);
  let count = 0;
  for (let i = 0; i < rects.length; i++) {
    const a = rects[i]!.r;
    for (let j = i + 1; j < rects.length; j++) {
      const b = rects[j]!.r;
      if (b.x >= a.x + a.w - tolerance) break;
      if (rects[i]!.circle && rects[j]!.circle) continue;
      if (skip !== undefined && skip.has(pairKey(rects[i]!.id, rects[j]!.id))) continue;
      const o = overlapOf(a, b);
      if (!(o.x > tolerance && o.y > tolerance)) continue;
      if (!circleApart(rects[i]!.box, rects[j]!.box, tolerance, undefined) && !convexApart(rects[i]!.box, rects[j]!.box, tolerance)) count++;
    }
  }
  return count;
}

/** The options of the container test of `countOutside` and `packHard`. */
export interface ContainerTest {
  /**
   * With `true`, a box of a shaped container with the size `fixed` must stay inside the shape, not only inside its bounding box.
   * A circle in a circle container is tested by distance. The default is `true` since 0.4.0. With `false`, only the bounding box counts.
   */
  readonly exactContainer?: boolean;
}

/** This function gives the circle of a circle container. A free size reads its radius from `w`, and the corner of the shape stays. Another container, or a free size without `w`, gives `undefined`. */
function containerCircle(c: LayoutContainer): PlacedCircle | undefined {
  const s = c.shape;
  if (s?.kind !== "circle") return undefined;
  if (c.fixed === "size") return s;
  if (c.w === undefined) return undefined;
  const r = c.w / 2;
  return { cx: s.cx - s.r + r, cy: s.cy - s.r + r, r };
}

/** This function tells if a circle goes out of a circle container. The reach is the center distance, the radius and `extra`. It compares the squares. */
function circleOutside(disc: PlacedCircle, extra: number, ring: PlacedCircle, tolerance: number): boolean {
  const room = ring.r + tolerance - disc.r - extra;
  if (room < 0) return true;
  const dx = disc.cx - ring.cx;
  const dy = disc.cy - ring.cy;
  return dx * dx + dy * dy > room * room;
}

/**
 * This function counts the placed circles that go out of a circle container, by the distance of the centers.
 *
 * - The reach of a circle is the sum of the center distance, the radius, the largest side of the margin and the inset.
 * - A circle breaks the rule when its reach is more than the container radius plus `tolerance`.
 * - A container with a free size reads its radius from `w`, and its center is the corner of the shape plus that radius. `applyPack` writes that `w`.
 * - Each other box does not count. The function throws a `RangeError` for a container that is not a circle.
 */
export function circlesOutside(input: LayoutInput, tolerance: number = DEFAULT_TOLERANCE.overlap): number {
  const c = input.container;
  const ring = c === undefined ? undefined : containerCircle(c);
  if (c === undefined || ring === undefined) throw new RangeError("The function circlesOutside needs a circle container, with w when its size is free.");
  let count = 0;
  for (const box of input.boxes) {
    const disc = placedCircle(box);
    if (disc !== undefined && circleOutside(disc, marginReach(box.margin) + (c.inset ?? 0), ring, tolerance)) count++;
  }
  return count;
}

/** This function gives the length of the part of the segment `ab` inside a circle. A radius of 0 or less gives 0. */
function partInCircle(a: Point, b: Point, cx: number, cy: number, r: number): number {
  if (r <= 0) return 0;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const fx = a.x - cx;
  const fy = a.y - cy;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return 0;
  const half = fx * dx + fy * dy;
  const inner = half * half - l2 * (fx * fx + fy * fy - r * r);
  if (inner <= 0) return 0;
  const root = Math.sqrt(inner);
  const t0 = Math.max(0, (-half - root) / l2);
  const t1 = Math.min(1, (-half + root) / l2);
  return t1 > t0 ? (t1 - t0) * Math.sqrt(l2) : 0;
}

/** This function gives the length of the part of the segment `ab` inside the open box from (`x0`, `y0`) to (`x1`, `y1`). A box with no inside gives 0. */
function partInBox(a: Point, b: Point, x0: number, y0: number, x1: number, y1: number): number {
  if (x1 <= x0 || y1 <= y0) return 0;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  for (const [from, d, lo, hi] of [[a.x, dx, x0, x1], [a.y, dy, y0, y1]] as const) {
    if (d === 0) {
      if (from <= lo || from >= hi) return 0;
      continue;
    }
    const ta = (lo - from) / d;
    const tb = (hi - from) / d;
    t0 = Math.max(t0, Math.min(ta, tb));
    t1 = Math.min(t1, Math.max(ta, tb));
    if (t0 > t1) return 0;
  }
  return (t1 - t0) * Math.sqrt(dx * dx + dy * dy);
}

/**
 * This function tells if the segment `ab` goes through a placed box, by the rule of `Tolerance.through`.
 * A part of the segment longer than `tolerance` is inside the shape made `tolerance` smaller.
 *
 * - A circle box reads its circle. Each other kind reads its bounding box, so on a polygon or a free shape the answer is an upper bound.
 * - The margin of the box does not count. A box without a position gives `false`.
 */
export function segmentThroughShape(a: Point, b: Point, box: LayoutBox, tolerance: number = DEFAULT_TOLERANCE.through): boolean {
  const disc = placedCircle(box);
  if (disc !== undefined) return partInCircle(a, b, disc.cx, disc.cy, disc.r - tolerance) > tolerance;
  const r = placedRect(box);
  if (r === undefined) return false;
  return partInBox(a, b, r.x + tolerance, r.y + tolerance, r.x + r.w - tolerance, r.y + r.h - tolerance) > tolerance;
}

/** A route between two boxes: the ids of its ends and its points. `countLinksThroughShapes` reads it. */
export interface ShapeLink {
  readonly source: string;
  readonly target: string;
  readonly points: readonly Point[];
}

/**
 * This function counts the routes that go through a placed box that is not one of their two ends, by `segmentThroughShape`.
 * A route counts once, also when it goes through more than one box.
 */
export function countLinksThroughShapes(boxes: readonly LayoutBox[], links: readonly ShapeLink[], tolerance: number = DEFAULT_TOLERANCE.through): number {
  const placed = boxes.flatMap((box) => {
    const r = placedRect(box);
    return r === undefined ? [] : [{ box, r }];
  });
  placed.sort((p, q) => p.r.x - q.r.x);
  const widest = placed.reduce((m, p) => Math.max(m, p.r.w), 0);
  const firstAt = (x: number): number => {
    let lo = 0;
    let hi = placed.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (placed[mid]!.r.x < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  let count = 0;
  for (const link of links) {
    let hit = false;
    for (let i = 1; i < link.points.length && !hit; i++) {
      const a = link.points[i - 1]!;
      const b = link.points[i]!;
      const left = Math.min(a.x, b.x);
      const right = Math.max(a.x, b.x);
      const top = Math.min(a.y, b.y);
      const bottom = Math.max(a.y, b.y);
      for (let k = firstAt(left - widest); k < placed.length && placed[k]!.r.x < right && !hit; k++) {
        const { box, r } = placed[k]!;
        if (r.x + r.w <= left || r.y >= bottom || r.y + r.h <= top) continue;
        if (box.id !== link.source && box.id !== link.target && segmentThroughShape(a, b, box, tolerance)) hit = true;
      }
    }
    if (hit) count++;
  }
  return count;
}

/**
 * This function counts the placed boxes that go out of the container.
 * Each box with its margin must stay inside the container made smaller by `inset`. Only the fixed sides of the size count. A shaped container counts as its bounding box.
 *
 * With `exactContainer`, the default, a box of a shaped container with the size `fixed` also counts when it is not inside the shape, by `rectInRegion`.
 * For that test, the box grows by `inset` and becomes smaller by `tolerance` on each side. A shaped container with a free side keeps the bounding test only.
 * An input without a container gives 0.
 *
 * A circle in a circle container does not use `rectInRegion`. It counts by distance, as in `circlesOutside`, also when the size is free.
 * A circle in a polygon or an ellipse counts by the distance from its center to the border (version 5).
 * It is inside when that distance is its radius, its margin and `inset` or more, less `tolerance`.
 * A box of a `polygon` shape with `placedConvex` in a convex shape does not use `rectInRegion`. It counts by its corners (`cornersInConvex`), so the count is exact (version 3).
 */
export function countOutside(input: LayoutInput, tolerance: number = DEFAULT_TOLERANCE.overlap, options: ContainerTest = {}): number {
  const c = input.container;
  if (c === undefined) return 0;
  const exact = options.exactContainer !== false;
  const shape = exact && c.fixed === "size" ? c.shape : undefined;
  const ring = exact ? containerCircle(c) : undefined;
  const area = c.shape === undefined ? { x: 0, y: 0, w: c.w ?? Infinity, h: c.h ?? Infinity } : boundsOf(c.shape);
  const inset = c.inset ?? 0;
  const fixW = c.fixed === "size" || c.fixed === "width";
  const fixH = c.fixed === "size" || c.fixed === "height";
  let count = 0;
  for (const box of input.boxes) {
    const r0 = placedRect(box);
    if (r0 === undefined) continue;
    const r = grow(r0, box.margin);
    const outX = r.x < area.x + inset - tolerance || r.x + r.w > area.x + area.w - inset + tolerance;
    const outY = r.y < area.y + inset - tolerance || r.y + r.h > area.y + area.h - inset + tolerance;
    const disc = ring === undefined ? undefined : placedCircle(box);
    if ((fixW && outX) || (fixH && outY)) count++;
    else if (ring !== undefined && disc !== undefined) {
      if (circleOutside(disc, marginReach(box.margin) + inset, ring, tolerance)) count++;
    } else if (shape !== undefined && !inShape(box, shape, r, inset, tolerance)) count++;
  }
  return count;
}

/** This function tells if a placed box is inside a container shape for `countOutside`. A circle counts by its distance to the border, and a convex polygon box in a convex shape by its corners. */
function inShape(box: LayoutBox, shape: Region, r: Rect, inset: number, tolerance: number): boolean {
  const disc = placedCircle(box);
  if (disc !== undefined && signedRegionDistance({ x: disc.cx, y: disc.cy }, shape) + disc.r + marginReach(box.margin) + inset <= tolerance) return true;
  const inner = box.shape?.kind === "polygon" ? placedConvex(box) : undefined;
  const outer = inner === undefined ? undefined : convexCorners(shape);
  if (inner !== undefined && outer !== undefined) return cornersInConvex(inner, outer, inset, tolerance);
  return rectInRegion(shape, shrink(grow(r, inset), tolerance));
}

/** This function counts the fixed ports that are not on the border of their box, with the epsilon of a written file. A port without a side does not count. */
export function countPortsOffBorder(boxes: readonly LayoutBox[], eps: number = RECORD_EPS): number {
  let count = 0;
  for (const box of boxes) {
    for (const p of box.ports ?? []) {
      if (p.x === undefined || p.y === undefined || p.side === undefined) continue;
      const along = p.side === "top" || p.side === "bottom" ? p.x : p.y;
      const length = p.side === "top" || p.side === "bottom" ? box.w : box.h;
      const across = { top: p.y, bottom: p.y - box.h, left: p.x, right: p.x - box.w }[p.side];
      if (Math.abs(across) > eps || along < -eps || along > length + eps) count++;
    }
  }
  return count;
}

/** The count of the breaks of each hard rule of a pack. */
export interface PackHard {
  /** The count of the pairs with an overlap or too small a gap, of two boxes or of a box and an obstacle. */
  readonly "no-overlap": number;
  /** The count of the items that are not inside the container. */
  readonly "in-container": number;
  /** The count of the locked boxes that moved or have no placement. */
  readonly "locked-kept": number;
  /** The count of the boxes with no good placement that are not in the overflow. */
  readonly complete: number;
  /**
   * The count of the placements whose size, shape or turn does not fit their box (`countResizeBreaks`).
   * `packHard` gives it only when a box has `resize`, a placement has `w`, `h` or `shape`, or a placement turns a box without `turnable`. Thus the counts of the other files do not change.
   */
  readonly "size-kept"?: number;
  /**
   * The count of the boxes that do not keep their side anchor (`countAnchorBreaks`).
   * `packHard` gives it only when a box of the input has `anchor`. Thus the counts of the other inputs do not change.
   */
  readonly "anchor-kept"?: number;
}

/**
 * The hard rules of a pack, with the shape kinds that each rule supports.
 * `no-overlap` and `in-container` are exact for a `rect` and a `circle`.
 * The circle is exact beside another shape or an obstacle too, and in a shaped container (version 5).
 * For the other kinds, these rules test the bounding box. The count is safe: a shape is inside its bounding box, so the count is an upper bound. A count of 0 tells that the rule has no break.
 * `locked-kept` and `complete` read only the positions and the ids, so they support each kind.
 *
 * A convex `polygon` without a margin is exact beside a rectangle or a convex polygon, and in a convex container (version 3).
 * The kind `polygon` stays `safe`, because a concave polygon is not exact.
 */
export const PACK_HARD_RULES: readonly ShapeSupport<keyof PackHard>[] = /* @__PURE__ */ Object.freeze([
  {
    id: "no-overlap",
    shapes: ["rect", "circle"],
    safe: ["polygon", "free"],
  },
  {
    id: "in-container",
    shapes: ["rect", "circle"],
    safe: ["polygon", "free"],
  },
  { id: "locked-kept", shapes: SHAPE_KIND_IDS },
  { id: "complete", shapes: SHAPE_KIND_IDS },
] as const);

/** This function tells if the inside of `region` and the inside of `rect` have a common point. */
export function regionHitsRect(region: Region, rect: Rect): boolean {
  if (rect.w <= 0 || rect.h <= 0) return false;
  switch (region.kind) {
    case "rect": {
      const o = overlapOf(region, rect);
      return o.x > 0 && o.y > 0;
    }
    case "circle":
      return circleHitsRect(region.cx, region.cy, region.r, region.r, rect);
    case "ellipse":
      return circleHitsRect(region.cx, region.cy, region.rx, region.ry, rect);
    case "polygon": {
      const rings = [region.points, ...(region.holes ?? [])];
      const inside = (x: number, y: number): boolean => x > rect.x && x < rect.x + rect.w && y > rect.y && y < rect.y + rect.h;
      if (region.points.some(([x, y]) => inside(x, y))) return true;
      for (const ring of rings) {
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i]!;
          const b = ring[(i + 1) % ring.length]!;
          const m = clipMid(a[0], a[1], b[0], b[1], rect);
          if (m !== undefined && inside(m[0], m[1])) return true;
        }
      }
      return pointInRings(rect.x + rect.w / 2, rect.y + rect.h / 2, rings);
    }
  }
}

/**
 * This function tells if all of `rect` is inside `region`. A point on the border counts as inside. No part of `rect` can overlap a hole.
 * The test of a circle, an ellipse or a polygon accepts an error of `EPS` on the border. A polygon can be concave.
 */
export function rectInRegion(region: Region, rect: Rect): boolean {
  const x1 = rect.x + rect.w;
  const y1 = rect.y + rect.h;
  const corners: readonly (readonly [number, number])[] = [
    [rect.x, rect.y],
    [x1, rect.y],
    [x1, y1],
    [rect.x, y1],
  ];
  switch (region.kind) {
    case "rect":
      return rect.x >= region.x && rect.y >= region.y && x1 <= region.x + region.w && y1 <= region.y + region.h;
    case "circle":
      return corners.every(([x, y]) => inEllipse(region.cx, region.cy, region.r, region.r, x, y));
    case "ellipse":
      return corners.every(([x, y]) => inEllipse(region.cx, region.cy, region.rx, region.ry, x, y));
    case "polygon": {
      const ring = region.points;
      if (ring.length < 3) return false;
      const points = [...corners, [rect.x + rect.w / 2, rect.y + rect.h / 2] as const];
      if (!points.every(([x, y]) => onRing(x, y, ring) || pointInRings(x, y, [ring]))) return false;
      const deep = (x: number, y: number): boolean => x > rect.x + EPS && x < x1 - EPS && y > rect.y + EPS && y < y1 - EPS;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!;
        const b = ring[(i + 1) % ring.length]!;
        const m = clipMid(a[0], a[1], b[0], b[1], rect);
        if (m !== undefined && deep(m[0], m[1])) return false;
      }
      return (region.holes ?? []).every((hole) => !regionHitsRect({ kind: "polygon", points: hole }, rect));
    }
  }
}

/**
 * This function gives the largest move of `rect` toward one side that keeps all of it inside `region` on the full way.
 * `rect` can be a point, with a width and a height of 0. A rectangle that is not inside the region gives 0.
 *
 * An edge of a polygon or of a hole stops the move only where the edge is in the way of the rectangle. The move can touch the border.
 */
export function roomInRegion(region: Region, rect: Rect, side: Side): number {
  if (!rectInRegion(region, rect)) return 0;
  const flat = side === "left" || side === "right";
  const sign = side === "left" || side === "top" ? -1 : 1;
  const [start, length] = flat ? [rect.x, rect.w] : [rect.y, rect.h];
  const [from, cross] = flat ? [rect.y, rect.h] : [rect.x, rect.w];
  const face = sign * (sign < 0 ? start : start + length);
  const to = from + cross;
  /** This function gives the room up to the border of an ellipse. The nearest border is at one of the two ends of the band. */
  const round = (c: number, r: number, cc: number, cr: number): number => {
    const reach = (at: number): number => r * Math.sqrt(Math.max(0, 1 - ((at - cc) / cr) ** 2));
    return Math.max(0, sign * c + Math.min(reach(from), reach(to)) - face);
  };
  switch (region.kind) {
    case "rect": {
      const border = flat ? (sign < 0 ? region.x : region.x + region.w) : sign < 0 ? region.y : region.y + region.h;
      return Math.max(0, sign * border - face);
    }
    case "circle":
      return flat ? round(region.cx, region.r, region.cy, region.r) : round(region.cy, region.r, region.cx, region.r);
    case "ellipse":
      return flat ? round(region.cx, region.rx, region.cy, region.ry) : round(region.cy, region.ry, region.cx, region.rx);
    case "polygon": {
      let room = Infinity;
      const wide = cross > 2 * EPS;
      for (const ring of [region.points, ...(region.holes ?? [])])
        for (let i = 0; i < ring.length; i++) {
          const [a, b] = [ring[i]!, ring[(i + 1) % ring.length]!];
          const [p, pc, q, qc] = flat ? [a[0], a[1], b[0], b[1]] : [a[1], a[0], b[1], b[0]];
          const low = Math.max(from, Math.min(pc, qc));
          const high = Math.min(to, Math.max(pc, qc));
          // An edge that only touches the way of a rectangle does not stop it. An edge that touches the way of a point stops it.
          if (wide ? high <= from + EPS || low >= to - EPS : low > high + EPS) continue;
          const at = (c: number): number => (pc === qc ? p : p + ((c - pc) / (qc - pc)) * (q - p));
          const near = Math.min(sign * (pc === qc ? p : at(low)), sign * (pc === qc ? q : at(high))) - face;
          if (near >= -EPS) room = Math.min(room, Math.max(0, near));
        }
      return Number.isFinite(room) ? room : 0;
    }
  }
}

/** This function gives the rectangle made smaller by `d` on each side. A side does not become smaller than 0. */
function shrink(r: Rect, d: number): Rect {
  const dx = Math.min(d, r.w / 2);
  const dy = Math.min(d, r.h / 2);
  return { x: r.x + dx, y: r.y + dy, w: r.w - 2 * dx, h: r.h - 2 * dy };
}

/** This function tells if a point is inside an ellipse or on its border, with an error of `EPS`. */
function inEllipse(cx: number, cy: number, rx: number, ry: number, x: number, y: number): boolean {
  if (rx <= 0 || ry <= 0) return false;
  const u = (x - cx) / rx;
  const v = (y - cy) / ry;
  return u * u + v * v <= 1 + EPS;
}

/** This function tells if a point is on a ring of a polygon, with an error of `EPS`. */
function onRing(x: number, y: number, ring: readonly (readonly [number, number])[]): boolean {
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i]!;
    const [bx, by] = ring[(i + 1) % ring.length]!;
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
    if (Math.hypot(x - (ax + t * dx), y - (ay + t * dy)) <= EPS) return true;
  }
  return false;
}

/** An ellipse with the radii `rx` and `ry` scales to a unit circle. The rectangle scales with it. */
function circleHitsRect(cx: number, cy: number, rx: number, ry: number, rect: Rect): boolean {
  if (rx <= 0 || ry <= 0) return false;
  const x0 = (rect.x - cx) / rx;
  const x1 = (rect.x + rect.w - cx) / rx;
  const y0 = (rect.y - cy) / ry;
  const y1 = (rect.y + rect.h - cy) / ry;
  const dx = Math.max(x0, 0, -x1);
  const dy = Math.max(y0, 0, -y1);
  return dx * dx + dy * dy < 1;
}

/** This function gives the middle of the part of a segment inside a rectangle, or `undefined` when that part is a point or empty. */
function clipMid(ax: number, ay: number, bx: number, by: number, r: Rect): readonly [number, number] | undefined {
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dy = by - ay;
  const edges: readonly (readonly [number, number])[] = [
    [-dx, ax - r.x],
    [dx, r.x + r.w - ax],
    [-dy, ay - r.y],
    [dy, r.y + r.h - ay],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return undefined;
    } else if (p < 0) {
      t0 = Math.max(t0, q / p);
    } else {
      t1 = Math.min(t1, q / p);
    }
  }
  if (t1 <= t0) return undefined;
  const t = (t0 + t1) / 2;
  return [ax + t * dx, ay + t * dy];
}

/**
 * This function counts the pairs of a placed box and an obstacle that overlap by more than `tolerance`.
 * The box counts with its margin. A circle counts by the distance from its center to the obstacle (version 5). A box with another shape counts as its bounding box.
 */
export function countObstacleHits(
  boxes: readonly LayoutBox[],
  obstacles: readonly Obstacle[] | undefined,
  tolerance: number = DEFAULT_TOLERANCE.overlap,
): number {
  if (obstacles === undefined || obstacles.length === 0) return 0;
  let count = 0;
  for (const box of boxes) {
    const r0 = placedRect(box);
    if (r0 === undefined) continue;
    const r = grow(r0, box.margin);
    const small = { x: r.x + tolerance, y: r.y + tolerance, w: r.w - 2 * tolerance, h: r.h - 2 * tolerance };
    const disc = placedCircle(box);
    const reach = disc === undefined ? 0 : disc.r + marginReach(box.margin) - tolerance;
    for (const o of obstacles) {
      if (!regionHitsRect(o.region, small)) continue;
      if (disc === undefined || signedRegionDistance({ x: disc.cx, y: disc.cy }, o.region) < reach) count++;
    }
  }
  return count;
}

/**
 * This function counts the placements with a size outside the bounds of their box (`sizeFits`), or with a shape that does not fit (`shapeFits`).
 * The bounds are in the axes of the placed box: a turned box has the turned bounds. A placement without `w` or `h` keeps that size of the box.
 * A placement with a shape on a box without `resize.reshape` counts, and a shape that is not a region counts. A placement counts one time, also when its size and its shape both break.
 * A placement with `turn: 90` on a box without `turnable` counts, because the box keeps its size.
 * A placement of an id that is not in the input does not count.
 */
export function countResizeBreaks(input: LayoutInput, output: PackOutput): number {
  const was = new Map(input.boxes.map((b) => [b.id, b]));
  let count = 0;
  for (const p of output.placements) {
    const box = was.get(p.id);
    if (box === undefined) continue;
    if (p.turn === 90 && box.turnable !== true) {
      count++;
      continue;
    }
    if (p.w === undefined && p.h === undefined && p.shape === undefined) continue;
    const placed = p.turn === 90 ? turnBox(box) : box;
    const w = p.w ?? placed.w;
    const h = p.h ?? placed.h;
    const sized = (p.w === undefined && p.h === undefined) || sizeFits(placed, w, h);
    if (!sized || (p.shape !== undefined && !(regionProblems(p.shape, "").length === 0 && shapeFits(placed, p.shape, w, h)))) count++;
  }
  return count;
}

/**
 * This function gives the count of each hard rule of the output of a packer.
 * It applies the output with `applyPack`. Only the placed boxes and the locked boxes count for the overlaps and the container.
 * `no-overlap` counts the pairs of boxes and the pairs of a box and an obstacle. A pair of `pairGaps` uses its gap in place of the margins. `HARD_RULE_VERSION` tells the version of these counts.
 *
 * A locked box without a placement, or with a move of more than `RECORD_EPS`, breaks `locked-kept`.
 * A locked box without a position in the input is a bad input, not a break. `checkInput` finds it.
 * Another box without a placement that is not in `overflow` breaks `complete`.
 * `countResizeBreaks` gives `size-kept`. The result has it only for a box with `resize`, a placement with `w`, `h` or `shape`, or a turn of a box without `turnable`.
 * `anchor-kept` is in the result only when a box has `anchor` (`countAnchorBreaks`).
 *
 * The counts read the input, not the claims of the output:
 * - A fixed side of the container comes from the input. Only a free side comes from `size`.
 * - An obstacle without `move` stays at its place, also when it is in `moved`.
 *
 * A placement with a value that is not of the format, for example an `x` of NaN, is not a place (`outputProblems`):
 * - Its box breaks `complete`, also when the box is in `overflow` or has a second placement. The other rules do not read the box.
 * - A locked box breaks `locked-kept` in its place. The other rules read the box at its position of the input.
 * - An obstacle with a bad move stays at its place. A `size` with a value that is not finite is one break of `in-container`.
 *
 * `options` goes to `countOutside` for `in-container`.
 */
export function packHard(input: LayoutInput, output: PackOutput, tolerance: number = DEFAULT_TOLERANCE.overlap, options: ContainerTest = {}): PackHard {
  const given: PackOutput = { ...output, placements: output.placements.filter(isRecord) };
  const bad = new Set(given.placements.filter((p) => !isPlace(p)).map((p) => p.id));
  const placements = given.placements.filter((p) => !bad.has(p.id));
  const movable = new Set((input.obstacles ?? []).filter((o) => o.move !== undefined).map((o) => o.id));
  const good = { placements, moved: output.moved.filter((m) => isPoint(m) && movable.has(m.id)) };
  const after = applyPack(input, { ...output, ...good });
  const container = containerOf(input, output);
  const placed = new Set(placements.map((p) => p.id));
  const out = new Set(output.overflow);
  const was = new Map(input.boxes.map((b) => [b.id, b]));
  let lockedMoved = 0;
  let incomplete = 0;
  const kept: LayoutBox[] = [];
  for (const box of after.boxes) {
    const old = was.get(box.id);
    if (old?.locked === true) {
      if (old.x === undefined || old.y === undefined) continue;
      const moved = Math.abs(old.x - (box.x ?? old.x)) > RECORD_EPS || Math.abs(old.y - (box.y ?? old.y)) > RECORD_EPS;
      if (!placed.has(box.id) || moved) lockedMoved++;
      kept.push(box);
    } else if (placed.has(box.id)) {
      kept.push(box);
    } else if (bad.has(box.id) || !out.has(box.id)) {
      incomplete++;
    }
  }
  return {
    "no-overlap": countOverlaps(kept, tolerance, input.pairGaps) + countObstacleHits(kept, after.obstacles, tolerance),
    "in-container": countOutside({ ...after, container, boxes: kept }, tolerance, options) + (Number.isFinite(output.size.w) && Number.isFinite(output.size.h) ? 0 : 1),
    "locked-kept": lockedMoved,
    complete: incomplete,
    ...(resizes(input, given) ? { "size-kept": countResizeBreaks(input, given) } : {}),
    ...(input.boxes.some((b) => b.anchor !== undefined) ? { "anchor-kept": countAnchorBreaks(input, { ...output, ...good, size: { w: container.w!, h: container.h! } }) } : {}),
  };
}

/** This function gives the container for `in-container`: each fixed side of the input, and each free side of the output. A fixed side without a value comes from the output. */
function containerOf(input: LayoutInput, output: PackOutput): LayoutContainer {
  const c = input.container ?? { fixed: "none" };
  const { w, h } = output.size;
  return { ...c, w: c.fixed === "size" || c.fixed === "width" ? (c.w ?? w) : w, h: c.fixed === "size" || c.fixed === "height" ? (c.h ?? h) : h };
}

/** This function tells if a box has `resize`, a placement has `w`, `h` or `shape`, or a placement turns a box without `turnable`. */
function resizes(input: LayoutInput, output: PackOutput): boolean {
  if (input.boxes.some((b) => b.resize !== undefined) || output.placements.some((p) => p.w !== undefined || p.h !== undefined || p.shape !== undefined)) return true;
  const rigid = new Set(input.boxes.filter((b) => b.turnable !== true).map((b) => b.id));
  return output.placements.some((p) => p.turn === 90 && rigid.has(p.id));
}
