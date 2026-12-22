// The checks of the values of a file: a region, and the output of a packer. An output of another program can have a value of each type, so no check throws.
import { isRecord } from "@mark1russell7/optional/read";
import type { LayoutInput } from "./input.ts";
import type { PackOutput } from "./output.ts";
import { RECORD_EPS } from "./tolerance.ts";

/** The range of a number in a file. */
export type NumberRange = "finite" | "zero" | "positive";

/** The words of a problem for each range. */
const RANGE_TEXT: Readonly<Record<NumberRange, string>> = { finite: "a finite number", zero: "a finite number of 0 or more", positive: "a finite number over 0" };

/**
 * This function gives the problem of each value of `keys` that is not a finite number in the range. `zero` is 0 or more, and `positive` is over 0.
 * `at` is the start of each problem. It names the part of the file.
 */
export function numberProblems(value: Readonly<Record<string, unknown>>, keys: readonly string[], range: NumberRange, at: string): string[] {
  const problems: string[] = [];
  for (const key of keys) {
    const n = value[key];
    if (typeof n === "number" && Number.isFinite(n) && (range === "finite" || (range === "zero" ? n >= 0 : n > 0))) continue;
    problems.push(`${at}: the ${key} value ${String(n)} is not ${RANGE_TEXT[range]}`);
  }
  return problems;
}

/** This function tells if a value is a ring: a list of 3 or more points, each with two finite numbers. */
function isRing(value: unknown): boolean {
  return Array.isArray(value) && value.length >= 3 && value.every((p: unknown) => Array.isArray(p) && p.length === 2 && p.every((n) => Number.isFinite(n)));
}

/**
 * This function gives the problems of a region of a file. An empty list tells that the value is a `Region`. `at` is the start of each problem.
 *
 * - The kind is `rect`, `polygon`, `circle` or `ellipse`, and each number is finite.
 * - The size of a `rect` is 0 or more, and a radius is over 0.
 * - A ring of a polygon has 3 or more points.
 */
export function regionProblems(region: unknown, at: string): readonly string[] {
  if (!isRecord(region)) return [`${at}: the region is not an object`];
  switch (region["kind"]) {
    case "rect":
      return [...numberProblems(region, ["x", "y"], "finite", at), ...numberProblems(region, ["w", "h"], "zero", at)];
    case "circle":
      return [...numberProblems(region, ["cx", "cy"], "finite", at), ...numberProblems(region, ["r"], "positive", at)];
    case "ellipse":
      return [...numberProblems(region, ["cx", "cy"], "finite", at), ...numberProblems(region, ["rx", "ry"], "positive", at)];
    case "polygon": {
      const problems = isRing(region["points"]) ? [] : [`${at}: the points are not a ring of 3 or more points with finite numbers`];
      const holes = region["holes"];
      if (holes === undefined) return problems;
      if (!Array.isArray(holes)) return [...problems, `${at}: the holes are not a list`];
      return [...problems, ...holes.flatMap((hole: unknown, i) => (isRing(hole) ? [] : [`${at}: hole ${i} is not a ring of 3 or more points with finite numbers`]))];
    }
    default:
      return [`${at}: the region kind ${String(region["kind"])} is not rect, polygon, circle or ellipse`];
  }
}

/** This function gives the problems of the values of one placement: the place, the size, the turn and the shape. It does not read the input. */
function placementProblems(placement: Readonly<Record<string, unknown>>, at: string): string[] {
  const { turn, shape } = placement;
  return [
    ...numberProblems(placement, ["x", "y"], "finite", at),
    ...numberProblems(placement, ["w", "h"].filter((k) => placement[k] !== undefined), "positive", at),
    ...(turn === undefined || turn === 0 || turn === 90 ? [] : [`${at}: the turn ${String(turn)} is not 0 or 90`]),
    ...(shape === undefined ? [] : regionProblems(shape, at)),
  ];
}

/** This function tells if an entry of `placements` is a place for a box. Its numbers are finite, and its turn and its shape are of the format. */
export function isPlace(placement: unknown): boolean {
  return isRecord(placement) && placementProblems(placement, "").length === 0;
}

/** This function tells if an entry of `moved` has a finite `x` and a finite `y`. */
export function isPoint(entry: unknown): boolean {
  return isRecord(entry) && numberProblems(entry, ["x", "y"], "finite", "").length === 0;
}

/**
 * This function gives the problems of the output of a packer for its input. An empty list tells that the values of the output are of the format.
 * A problem is a bad output, not a break of a hard rule. `packHard` counts the breaks, and it also counts a box with a bad placement in `complete`.
 *
 * - Each `x` and `y` of a placement and of a move is a finite number. Each `w` and `h` of a placement is a finite number over 0.
 * - Each side of `size` is a finite number of 0 or more.
 * - Each placement, each id of `overflow` and each move names a box or an obstacle of the input. A box has at most one placement.
 * - Only a box with `turnable` has a turn of 90, and only an obstacle with `move` moves.
 * - A fixed side of a container without a shape keeps its size, with the tolerance `RECORD_EPS`.
 *
 * The input is a good input (`checkInput`). A value of a wrong type in the output gives a problem, not a throw.
 */
export function outputProblems(input: LayoutInput, output: PackOutput): readonly string[] {
  const value: unknown = output;
  if (!isRecord(value)) return ["the output is not an object"];
  const problems: string[] = [];
  const boxes = new Map(input.boxes.map((b) => [b.id, b]));
  const obstacles = new Map((input.obstacles ?? []).map((o) => [o.id, o]));

  /** This function gives `check` each entry with a string id. A list that is not a list, and an entry without an id, give a problem. */
  const each = (list: unknown, name: string, entry: string, check: (item: Readonly<Record<string, unknown>>, id: string, at: string) => void): void => {
    if (!Array.isArray(list)) {
      problems.push(`${name}: the value is not a list`);
      return;
    }
    list.forEach((item: unknown, i) => {
      if (!isRecord(item) || typeof item["id"] !== "string") problems.push(`${entry} ${i}: the entry has no string id`);
      else check(item, item["id"], `${entry} ${item["id"]}`);
    });
  };

  const placed = new Set<string>();
  each(value["placements"], "placements", "placement", (item, id, at) => {
    if (!boxes.has(id)) problems.push(`${at}: the box is not in the input`);
    if (placed.has(id)) problems.push(`${at}: the box has more than one placement`);
    placed.add(id);
    problems.push(...placementProblems(item, at));
    if (item["turn"] === 90 && boxes.has(id) && boxes.get(id)!.turnable !== true) problems.push(`${at}: the box is not turnable`);
  });
  each(value["moved"], "moved", "moved", (item, id, at) => {
    if (!obstacles.has(id)) problems.push(`${at}: the obstacle is not in the input`);
    else if (obstacles.get(id)!.move === undefined) problems.push(`${at}: the obstacle has no move`);
    problems.push(...numberProblems(item, ["x", "y"], "finite", at));
  });
  const { overflow, size } = value;
  if (!Array.isArray(overflow)) problems.push("overflow: the value is not a list");
  else for (const id of overflow as readonly unknown[]) if (typeof id !== "string" || !boxes.has(id)) problems.push(`overflow ${String(id)}: the box is not in the input`);
  if (!isRecord(size)) problems.push("size: the value is not an object");
  else {
    problems.push(...numberProblems(size, ["w", "h"], "zero", "size"));
    const c = input.container;
    const fixed = c === undefined || c.shape !== undefined ? {} : { ...(c.fixed === "size" || c.fixed === "width" ? { w: c.w } : {}), ...(c.fixed === "size" || c.fixed === "height" ? { h: c.h } : {}) };
    for (const [side, value] of Object.entries(fixed)) {
      const got = size[side];
      if (value !== undefined && Number.isFinite(got) && Math.abs((got as number) - value) > RECORD_EPS) problems.push(`size: the ${side} value ${String(got)} is not the fixed ${side === "w" ? "width" : "height"} ${value}`);
    }
  }
  return problems;
}
