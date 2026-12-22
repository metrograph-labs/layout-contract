// The skeleton pairs (`docs/JOINT-BENCH.md`, "The route-first skeleton").
// A sketch routes the edges on a coarse grid. The corridors of the sketch become obstacles, and the packer packs around them.
import { dist } from "@mark1russell7/highways";
import { clipPolyline, marginSides, type LayoutBox, type LayoutContainer, type Obstacle, type Point, type Rect } from "@mark1russell7/layout-contract";
import { LANE_CAP, LANE_PACKS, LANE_PREFIX, LANE_ROUTERS, LANE_SEPARATOR, laneNeed, laneParts, mergeSpans, type LaneOptions } from "./lanes.ts";

/** The variant of each skeleton pair. It starts with `LANE_PREFIX`, so the analysis reports a skeleton pair as a lane pair. */
export const SKELETON_VARIANT: string = `${LANE_PREFIX}skeleton`;

/** The largest count of cells of the coarse grid in one direction. */
export const SKETCH_CELLS = 6;

/** The least size of a cell, in sizes of the largest box with its margins and its gap. */
export const SKETCH_BOXES = 2;

/** The least count of sketch routes that makes a corridor. The gaps of the input have space for one route. */
export const SKETCH_LEAST = 2;

/** The cost of a piece that has a sketch route, as a part of its length. Thus the routes share pieces, and the skeleton has fewer corridors. */
export const SKETCH_REUSE = 0.5;

/** One skeleton pair: a pack entry and a router. Its id is the pack part of the pair id. */
export interface SkeletonEntry {
  readonly id: string;
  readonly pack: string;
  readonly router: string;
}

/** This function gives the skeleton entries of each pack entry and router, in this order. The defaults are the packs and the routers of the lane pairs. */
export function skeletonEntries(packs: readonly string[] = LANE_PACKS, routers: readonly string[] = LANE_ROUTERS): SkeletonEntry[] {
  return packs.flatMap((pack) => routers.map((router) => ({ id: [SKELETON_VARIANT, pack, router].join(LANE_SEPARATOR), pack, router })));
}

/** This function tells if the pack part of a pair id is a skeleton entry. */
export function isSkeletonPack(pack: string): boolean {
  return laneParts(pack)?.variant === SKELETON_VARIANT;
}

/** A placed box of the sketch. */
export interface SketchBox {
  readonly id: string;
  readonly box: Rect;
}

/** An edge of the sketch: the ids of its two boxes. */
export interface SketchEdge {
  readonly source: string;
  readonly target: string;
}

/** The options of a skeleton. */
export interface SkeletonOptions extends LaneOptions {
  /** The space that the packer adds between a box and an obstacle: the gap and the margin of the box. The default is 0. */
  readonly side?: number;
  /** The directions where the container can grow. A corridor moves the lines after it in these directions. The default is none. */
  readonly grow?: { readonly x: boolean; readonly y: boolean };
}

/** One piece of a line of the coarse grid: the part between two crossings. */
export interface SketchPiece {
  /** The direction of the line. */
  readonly along: "x" | "y";
  /** The index of the line. Line 0 and the last line are the border of the grid. */
  readonly line: number;
  /** The index of the piece on its line. */
  readonly at: number;
  /** The count of the sketch routes on the piece. */
  readonly load: number;
}

/** The skeleton of a layout. */
export interface Skeleton {
  /** The count of the columns and of the rows of the coarse grid. */
  readonly columns: number;
  readonly rows: number;
  /** The pieces with 1 sketch route or more. */
  readonly pieces: readonly SketchPiece[];
  /** The count of the pieces that became a corridor. */
  readonly corridors: number;
  /** The rectangles of the corridors and of their crossings. They do not overlap. */
  readonly rects: readonly Rect[];
}

/** This function gives the directions where a container can grow. An input without a container can grow in both. */
export function growOf(container: LayoutContainer | undefined): { readonly x: boolean; readonly y: boolean } {
  const fixed = container?.fixed ?? "none";
  return { x: fixed === "none" || fixed === "height", y: fixed === "none" || fixed === "width" };
}

/** This function gives the least margin of the sides of the boxes, or 0 for no boxes. */
export function leastMargin(boxes: readonly LayoutBox[]): number {
  let least = Infinity;
  for (const box of boxes) {
    const s = marginSides(box.margin);
    least = Math.min(least, s.top, s.right, s.bottom, s.left);
  }
  return Number.isFinite(least) ? least : 0;
}

/** The empty skeleton: a layout with no boxes has no grid. */
const EMPTY: Skeleton = Object.freeze({ columns: 0, rows: 0, pieces: [], corridors: 0, rects: [] });

/** The coarse grid, with its pieces in one list: first the pieces along x, then the pieces along y. */
class Grid {
  readonly columns: number;
  readonly rows: number;
  readonly w: number;
  readonly h: number;
  /** The count of the pieces along x. */
  private readonly flat: number;
  readonly pieces: number;

  constructor(columns: number, rows: number, w: number, h: number) {
    this.columns = columns;
    this.rows = rows;
    this.w = w;
    this.h = h;
    this.flat = columns * (rows + 1);
    this.pieces = this.flat + rows * (columns + 1);
  }

  /** This function gives the piece of the line `line` along x, in the column `column`. */
  flatPiece(line: number, column: number): number {
    return line * this.columns + column;
  }

  /** This function gives the piece of the line `line` along y, in the row `row`. */
  uprightPiece(line: number, row: number): number {
    return this.flat + line * this.rows + row;
  }

  /** This function gives the direction, the line and the place of a piece. */
  partsOf(piece: number): { readonly along: "x" | "y"; readonly line: number; readonly at: number } {
    if (piece < this.flat) return { along: "x", line: Math.floor(piece / this.columns), at: piece % this.columns };
    const p = piece - this.flat;
    return { along: "y", line: Math.floor(p / this.rows), at: p % this.rows };
  }

  /** This function gives the length of a piece. */
  lengthOf(piece: number): number {
    return piece < this.flat ? this.w : this.h;
  }

  /** This function gives the 4 pieces around the cell of a column and a row. */
  around(column: number, row: number): number[] {
    return [this.flatPiece(row, column), this.uprightPiece(column, row), this.uprightPiece(column + 1, row), this.flatPiece(row + 1, column)];
  }

  /** This function gives the pieces that meet a piece at one of its two ends. */
  next(piece: number): number[] {
    const { along, line, at } = this.partsOf(piece);
    const ends: readonly (readonly [number, number])[] = along === "x" ? [[at, line], [at + 1, line]] : [[line, at], [line, at + 1]];
    const out: number[] = [];
    for (const [x, y] of ends) {
      if (x > 0) out.push(this.flatPiece(y, x - 1));
      if (x < this.columns) out.push(this.flatPiece(y, x));
      if (y > 0) out.push(this.uprightPiece(x, y - 1));
      if (y < this.rows) out.push(this.uprightPiece(x, y));
    }
    return out.filter((p) => p !== piece);
  }
}

/** This function gives the cheapest way from one of the pieces `from` to one of the pieces `to`. The first piece of the list wins a tie. */
function cheapest(grid: Grid, from: readonly number[], to: ReadonlySet<number>, costOf: (piece: number) => number, next: readonly (readonly number[])[]): number[] {
  const cost = new Array<number>(grid.pieces).fill(Infinity);
  const before = new Array<number>(grid.pieces).fill(-1);
  const done = new Array<boolean>(grid.pieces).fill(false);
  for (const p of from) cost[p] = costOf(p);
  for (;;) {
    // The grid has at most 84 pieces, so a scan is enough.
    let best = -1;
    for (let p = 0; p < grid.pieces; p++) if (!done[p] && cost[p]! < Infinity && (best < 0 || cost[p]! < cost[best]!)) best = p;
    if (best < 0) return [];
    if (to.has(best)) {
      const way: number[] = [];
      for (let p = best; p >= 0; p = before[p]!) way.push(p);
      return way.reverse();
    }
    done[best] = true;
    for (const p of next[best]!) {
      const c = cost[best]! + costOf(p);
      if (c < cost[p]!) {
        cost[p] = c;
        before[p] = best;
      }
    }
  }
}

/** This function gives the count of the cells of one direction: at most `SKETCH_CELLS`, and at least 1. */
function cellCount(size: number, least: number): number {
  return Math.max(1, Math.min(SKETCH_CELLS, Math.floor(size / least)));
}

/**
 * This function gives the skeleton of a layout from a sketch of its edges.
 *
 * - The coarse grid divides the rectangle of the placed boxes. The boxes give only the cells of the ends of the edges.
 * - The sketch routes the longest edge first, on the lines of the grid. An edge inside one cell has no sketch route.
 * - A piece inside the grid with `SKETCH_LEAST` sketch routes or more becomes a corridor. The border of the grid is free space, so it has no corridor.
 * - The width of a corridor is `laneNeed` of its lanes, less 2 times `side`. A piece whose gaps have the space gives no corridor.
 */
export function skeletonOf(boxes: readonly SketchBox[], edges: readonly SketchEdge[], options: SkeletonOptions = {}): Skeleton {
  if (boxes.length === 0) return EMPTY;
  const side = options.side ?? 0;
  const grow = options.grow ?? { x: false, y: false };
  let [x0, y0, x1, y1, wide, high] = [Infinity, Infinity, -Infinity, -Infinity, 0, 0];
  for (const { box } of boxes) {
    x0 = Math.min(x0, box.x);
    y0 = Math.min(y0, box.y);
    x1 = Math.max(x1, box.x + box.w);
    y1 = Math.max(y1, box.y + box.h);
    wide = Math.max(wide, box.w);
    high = Math.max(high, box.h);
  }
  // A cell is also wider than 2 of the widest corridors, so two corridors do not touch.
  const least = 2 * laneNeed(options.cap ?? LANE_CAP, options);
  const columns = cellCount(x1 - x0, Math.max(least, SKETCH_BOXES * (wide + 2 * side)));
  const rows = cellCount(y1 - y0, Math.max(least, SKETCH_BOXES * (high + 2 * side)));
  const grid = new Grid(columns, rows, (x1 - x0) / columns, (y1 - y0) / rows);
  const centers = new Map(boxes.map(({ id, box }) => [id, { x: box.x + box.w / 2, y: box.y + box.h / 2 }]));
  const cellOf = (p: Point): readonly [number, number] => [Math.min(columns - 1, Math.floor((p.x - x0) / grid.w)), Math.min(rows - 1, Math.floor((p.y - y0) / grid.h))];

  const wanted: { readonly from: readonly number[]; readonly to: ReadonlySet<number>; readonly length: number }[] = [];
  for (const e of edges) {
    const a = centers.get(e.source);
    const b = centers.get(e.target);
    if (a === undefined || b === undefined) continue;
    const [ac, ar] = cellOf(a);
    const [bc, br] = cellOf(b);
    if (ac === bc && ar === br) continue;
    wanted.push({ from: grid.around(ac, ar), to: new Set(grid.around(bc, br)), length: Math.abs(a.x - b.x) + Math.abs(a.y - b.y) });
  }
  // The sort is stable, so edges of the same length keep the order of the input.
  wanted.sort((a, b) => b.length - a.length);
  const load = new Array<number>(grid.pieces).fill(0);
  const next = Array.from({ length: grid.pieces }, (_, p) => grid.next(p));
  const costOf = (p: number): number => grid.lengthOf(p) * (load[p]! > 0 ? SKETCH_REUSE : 1);
  for (const { from, to } of wanted) for (const p of cheapest(grid, from, to, costOf, next)) load[p]! += 1;

  const pieces = load.flatMap((n, p) => (n > 0 ? [{ ...grid.partsOf(p), load: n }] : []));
  const widthOf = (p: SketchPiece): number => {
    const inside = p.line > 0 && p.line < (p.along === "x" ? rows : columns);
    return inside && p.load >= SKETCH_LEAST ? Math.max(0, laneNeed(p.load, options) - 2 * side) : 0;
  };
  const corridors = pieces.map((p) => ({ ...p, width: widthOf(p) })).filter((p) => p.width > 0);
  return { columns, rows, pieces, corridors: corridors.length, rects: corridorRects(grid, corridors, { x: x0, y: y0 }, grow) };
}

/** A corridor: its piece and its width. */
type Corridor = SketchPiece & { readonly width: number };

/** The strip of each line of one direction: its start and its width. The width is the width of the widest corridor of the line. */
interface Strips {
  readonly at: readonly number[];
  readonly width: readonly number[];
}

/** This function gives the strips of the lines of one direction. With `grow`, each strip moves the lines after it. Else, each strip is in the middle of its line. */
function stripsOf(corridors: readonly Corridor[], cells: number, start: number, size: number, grow: boolean): Strips {
  const width = new Array<number>(cells + 1).fill(0);
  for (const c of corridors) width[c.line] = Math.max(width[c.line]!, c.width);
  let moved = 0;
  const at = width.map((w, i) => {
    const line = start + i * size;
    if (!grow) return line - w / 2;
    moved += w;
    return line + moved - w;
  });
  return { at, width };
}

/** This function gives the rectangles of the corridors and of their crossings. They do not overlap. */
function corridorRects(grid: Grid, corridors: readonly Corridor[], origin: Point, grow: { readonly x: boolean; readonly y: boolean }): Rect[] {
  const upright = corridors.filter((c) => c.along === "y");
  const flat = corridors.filter((c) => c.along === "x");
  const xs = stripsOf(upright, grid.columns, origin.x, grid.w, grow.x);
  const ys = stripsOf(flat, grid.rows, origin.y, grid.h, grow.y);
  const rects: Rect[] = [];
  // A corridor goes from the end of one strip to the start of the next strip. The crossings have the strips.
  for (const c of corridors) {
    const [own, other] = c.along === "y" ? [xs, ys] : [ys, xs];
    const across = own.at[c.line]! + (own.width[c.line]! - c.width) / 2;
    const from = other.at[c.at]! + other.width[c.at]!;
    const length = other.at[c.at + 1]! - from;
    rects.push(c.along === "y" ? { x: across, y: from, w: c.width, h: length } : { x: from, y: across, w: length, h: c.width });
  }
  for (let i = 0; i <= grid.columns; i++)
    for (let j = 0; j <= grid.rows; j++) {
      const meets = (c: Corridor): boolean => (c.along === "y" ? c.line === i && (c.at === j || c.at === j - 1) : c.line === j && (c.at === i || c.at === i - 1));
      if (!corridors.some(meets)) continue;
      const w = Math.max(0, ...upright.filter(meets).map((c) => c.width)) || xs.width[i]!;
      const h = Math.max(0, ...flat.filter(meets).map((c) => c.width)) || ys.width[j]!;
      if (w <= 0 || h <= 0) continue;
      rects.push({ x: xs.at[i]! + (xs.width[i]! - w) / 2, y: ys.at[j]! + (ys.width[j]! - h) / 2, w, h });
    }
  return rects;
}

/** This function gives the obstacles of a skeleton for the packer. They have no `move`, so they stay. */
export function corridorObstacles(skeleton: Skeleton): Obstacle[] {
  return skeleton.rects.map((r, i) => ({ id: `${SKELETON_VARIANT}-${i}`, region: { kind: "rect", ...r } }));
}

/**
 * This function gives the part of the length of the routes inside the corridors, from 0 to 1. No routes give 0.
 * A corridor is the free space between the boxes on its two sides. Thus each rectangle grows by `side`, the space that the packer adds between a box and an obstacle.
 */
export function corridorUse(skeleton: Skeleton, routes: readonly { readonly points: readonly Point[] }[], side = 0): number {
  const rects = skeleton.rects.map((r) => ({ x: r.x - side, y: r.y - side, w: r.w + 2 * side, h: r.h + 2 * side }));
  let all = 0;
  let inside = 0;
  for (const { points } of routes)
    for (let i = 1; i < points.length; i++) {
      const [p, q] = [points[i - 1]!, points[i]!];
      const from = (o: Point): number => dist(o, p);
      all += from(q);
      // The grown rectangles overlap, so the spans of one segment join before the sum.
      const spans = rects.flatMap((r) => clipPolyline([p, q], r).map((part): [number, number] => [from(part[0]!), from(part[part.length - 1]!)]));
      for (const [a, b] of mergeSpans(spans)) inside += b - a;
    }
  return all > 0 ? Math.min(1, inside / all) : 0;
}
