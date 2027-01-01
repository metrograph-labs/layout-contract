import { boundsOf, grow, SIDES, type Point, type Rect } from "@mark1russell7/layout-geometry/plane";
import type { BoxAnchor, LayoutBox, LayoutInput } from "./input.ts";
import { applyPack, type PackOutput } from "./output.ts";
import { RECORD_EPS } from "./tolerance.ts";

/**
 * This function gives the position of a box that keeps its anchor in a container of the size `size`.
 *
 * - The box with its margin touches the anchor side of the container made smaller by `inset`.
 * - `at` is a share of the free length of the side: 0 is the start, 1 is the end. `offset` is a distance from the start.
 * - The start of `left` and `right` is the top end. The start of `top` and `bottom` is the left end.
 * - A box with a shape counts as the bounding box of the shape. The axes are the axes of the container, so a turned box needs its turned form (`turnBox`).
 */
export function anchorPoint(box: LayoutBox, anchor: BoxAnchor, size: { readonly w: number; readonly h: number }, inset = 0): Point {
  const bare: Rect = box.shape === undefined ? { x: 0, y: 0, w: box.w, h: box.h } : boundsOf(box.shape);
  const r = grow(bare, box.margin);
  const across = anchor.side === "top" || anchor.side === "bottom";
  const free = (across ? size.w - r.w : size.h - r.h) - 2 * inset;
  const along = inset + (anchor.at === undefined ? (anchor.offset ?? 0) : anchor.at * free);
  const far = across ? size.h - inset - r.h : size.w - inset - r.w;
  const deep = anchor.side === "top" || anchor.side === "left" ? inset : far;
  return across ? { x: along - r.x, y: deep - r.y } : { x: deep - r.x, y: along - r.y };
}

/**
 * This function counts the breaks of the hard rule `anchor-kept`. It reads the final size of the output, so a larger layout has the same rule.
 *
 * - A box with an anchor and no placement is one break, also when the box is in `overflow`.
 * - A box with an anchor is one break when it is more than `RECORD_EPS` from the point that `anchorPoint` gives.
 * - A turned or resized box counts with its new size, because `applyPack` gives that size.
 */
export function countAnchorBreaks(input: LayoutInput, output: PackOutput): number {
  const anchored = new Set(input.boxes.filter((b) => b.anchor !== undefined).map((b) => b.id));
  if (anchored.size === 0) return 0;
  const placed = new Set(output.placements.map((p) => p.id));
  const inset = input.container?.inset ?? 0;
  let count = 0;
  for (const box of applyPack(input, output).boxes) {
    if (box.anchor === undefined) continue;
    const want = anchorPoint(box, box.anchor, output.size, inset);
    const near = Math.abs((box.x ?? Infinity) - want.x) <= RECORD_EPS && Math.abs((box.y ?? Infinity) - want.y) <= RECORD_EPS;
    if (!placed.has(box.id) || !near) count++;
  }
  return count;
}

/**
 * This function gives the problems of the anchors of an input. An input without an anchor has no problem.
 * An anchor has one side, and `at` or `offset` but not both. `at` is from 0 to 1. `offset` is a finite number of 0 or more.
 * A locked box cannot have an anchor, because it has a position. A container with a shape cannot have an anchor, because its sides are not straight.
 */
export function anchorProblems(input: LayoutInput): string[] {
  const problems: string[] = [];
  for (const box of input.boxes) {
    const a = box.anchor;
    if (a === undefined) continue;
    const at = `box ${box.id}`;
    if (typeof a !== "object" || a === null) {
      problems.push(`${at}: the anchor is not an object`);
      continue;
    }
    if (!SIDES.includes(a.side)) problems.push(`${at}: the anchor side ${String(a.side)} is not top, right, bottom or left`);
    if ((a.at === undefined) === (a.offset === undefined)) problems.push(`${at}: the anchor needs at or offset, and not both`);
    if (a.at !== undefined && !(typeof a.at === "number" && a.at >= 0 && a.at <= 1)) problems.push(`${at}: the anchor value at ${String(a.at)} is not a number from 0 to 1`);
    if (a.offset !== undefined && !(typeof a.offset === "number" && a.offset >= 0 && Number.isFinite(a.offset)))
      problems.push(`${at}: the anchor offset ${String(a.offset)} is not a finite number of 0 or more`);
    if (box.locked === true) problems.push(`${at}: a locked box has an anchor`);
    if (input.container?.shape !== undefined) problems.push(`${at}: an anchor needs a container without a shape`);
  }
  return problems;
}
