// The check of an input file. A file of another program can have a value of each type in each field, so no check throws.
import { isRecord } from "@mark1russell7/optional/read";
import { anchorProblems } from "./anchor.ts";
import { SIDES } from "@mark1russell7/layout-geometry/plane";
import type { LayoutBox, LayoutInput, PairGap, Port } from "./input.ts";
import { numberProblems, regionProblems } from "./output-check.ts";
import { resizeProblems } from "./resize.ts";
import { countPortsOffBorder } from "./rules.ts";
import { shapeKindProblem } from "./shapes.ts";

/** A record of a file, before the check of its fields. */
type Fields = Readonly<Record<string, unknown>>;

/** The values of `LayoutContainer.fixed`. */
const FIXED = ["size", "width", "height", "none"] as const;

/** This function gives the keys of `keys` that have a value in the record. A check of an optional field reads only these keys. */
const given = (value: Fields, keys: readonly string[]): string[] => keys.filter((k) => value[k] !== undefined);

/**
 * This function gives the entries of an optional list of a file that are records with a string id. The other entries give a problem.
 * `name` is the field, and `entry` is the word for one entry.
 */
function entriesOf(list: unknown, name: string, entry: string, problems: string[]): (Fields & { readonly id: string })[] {
  if (list === undefined) return [];
  if (!Array.isArray(list)) {
    problems.push(`${name}: the value is not a list`);
    return [];
  }
  return list.flatMap((item: unknown, i) => {
    if (isRecord(item) && typeof item["id"] === "string") return [item as Fields & { readonly id: string }];
    problems.push(`${entry} ${i}: the entry has no string id`);
    return [];
  });
}

/**
 * This function gives the problems of an input file. An empty list tells that the file is good.
 * A problem is a bad input, not a break of a hard rule. Thus an engine refuses the input.
 * A value of a wrong type gives a problem, not a throw.
 *
 * - **The boxes.** Each box has a string id of its own and a positive finite size. A position is finite, and a locked box has one.
 *   A margin and an orbit are one number or four sides, each of 0 or more. A shape is a region (`regionProblems`), and it agrees with `shapeKind`. A `resize` is good (`resizeProblems`).
 * - **The ports.** Each port has a string id. A `side` is one of `SIDES`, and a fixed port is on the border of its box.
 *   A port with `along` and no `side`, with `x` or `y`, or with a value outside [0, 1] is a problem.
 * - **The container.** `fixed` is `size`, `width`, `height` or `none`. Each fixed side of a container without a shape has a value. The sizes are over 0, and the inset is 0 or more.
 * - **The anchors.** Each anchor of a box is good (`anchorProblems`).
 * - **The edges.** The two boxes of an edge are in the input, and each port that the edge names is on its box.
 * - **The obstacles.** Each obstacle has a string id of its own and a region. The cost of a move is 0 or more.
 * - **The gaps.** `gap` is 0 or more. In `pairGaps`, an unknown box, a pair of one box, a repeated pair in either order, a bad `gap` and bad `lanes` are problems.
 */
export function checkInput(input: LayoutInput): readonly string[] {
  const file: unknown = input;
  if (!isRecord(file)) return ["the input is not an object"];
  if (!Array.isArray(file["boxes"])) return ["boxes: the value is not a list"];
  const problems: string[] = [];
  /** The ids of the ports of each box. */
  const ports = new Map<string, ReadonlySet<string>>();
  /** The boxes with good ports and a good size. Only their fixed ports can be on a border. */
  const bordered: LayoutBox[] = [];
  const boxes = entriesOf(file["boxes"], "boxes", "box", problems);
  for (const box of boxes) {
    const at = `box ${box.id}`;
    if (ports.has(box.id)) problems.push(`${at}: the id is not unique`);
    const sized = numberProblems(box, ["w", "h"], "positive", at).length === 0;
    if (!sized) problems.push(`${at}: the size is not positive and finite`);
    if (box["locked"] === true && (box["x"] === undefined || box["y"] === undefined)) problems.push(`${at}: a locked box has no position`);
    problems.push(...numberProblems(box, given(box, ["x", "y"]), "finite", at), ...marginProblems(box["margin"], at), ...marginProblems(box["orbit"], at, "orbit"));
    const shape = box["shape"] === undefined ? [] : regionProblems(box["shape"], at);
    const kind = shape.length > 0 ? undefined : shapeKindProblem(box as unknown as LayoutBox);
    problems.push(...shape, ...(kind === undefined ? [] : [kind]));
    const portProblems: string[] = [];
    const list = entriesOf(box["ports"], `${at} ports`, `${at} port`, portProblems);
    for (const port of list) portProblems.push(...sideProblems(port, `${at} port ${port.id}`), ...alongProblems(box.id, port as unknown as Port));
    problems.push(...portProblems);
    if (sized && portProblems.length === 0) bordered.push(box as unknown as LayoutBox);
    if (shape.length === 0) problems.push(...resizeProblems(box as unknown as LayoutBox));
    ports.set(box.id, new Set(list.map((p) => p.id)));
  }
  if (countPortsOffBorder(bordered) > 0) problems.push("a fixed port is not on the border of its box");
  for (const edge of entriesOf(file["edges"], "edges", "edge", problems)) problems.push(...edgeProblems(edge, ports));
  problems.push(...containerProblems(file["container"]), ...numberProblems(file, given(file, ["gap"]), "zero", "the input"));
  const seen = new Set<string>();
  for (const o of entriesOf(file["obstacles"], "obstacles", "obstacle", problems)) {
    const at = `obstacle ${o.id}`;
    if (seen.has(o.id)) problems.push(`${at}: the id is not unique`);
    seen.add(o.id);
    problems.push(...regionProblems(o["region"], at));
    const { move } = o;
    if (isRecord(move)) problems.push(...numberProblems(move, ["cost"], "zero", `${at} move`));
    else if (move !== undefined) problems.push(`${at}: the move is not an object`);
  }
  problems.push(...pairGapProblems(input.pairGaps, ports), ...anchorProblems({ ...input, boxes: boxes as unknown as readonly LayoutBox[] }));
  return problems;
}

/** This function gives the problems of a margin or an orbit. A good value is one number of 0 or more, or a record with such a number for each side. */
function marginProblems(margin: unknown, at: string, field: "margin" | "orbit" = "margin"): string[] {
  if (margin === undefined) return [];
  if (isRecord(margin)) return numberProblems(margin, SIDES, "zero", `${at} ${field}`);
  return numberProblems({ [field]: margin }, [field], "zero", at);
}

/** This function gives the problems of the side and the point of a port. A port can have only `x` or only `y`. */
function sideProblems(port: Fields, at: string): string[] {
  const { side } = port;
  const known = side === undefined || (SIDES as readonly unknown[]).includes(side);
  return [...(known ? [] : [`${at}: the side ${String(side)} is not top, right, bottom or left`]), ...numberProblems(port, given(port, ["x", "y"]), "finite", at)];
}

/** This function gives the problems of an edge. `ports` has the ids of the ports of each box of the input. */
function edgeProblems(edge: Fields & { readonly id: string }, ports: ReadonlyMap<string, ReadonlySet<string>>): string[] {
  const at = `edge ${edge.id}`;
  const { source, target } = edge;
  if (typeof source !== "string" || typeof target !== "string" || !ports.has(source) || !ports.has(target)) return [`${at}: a box of the edge is not in the input`];
  return ([["sourcePort", source], ["targetPort", target]] as const).flatMap(([key, box]) => {
    const port = edge[key];
    return port === undefined || (typeof port === "string" && ports.get(box)!.has(port)) ? [] : [`${at}: the port ${String(port)} is not on the box ${box}`];
  });
}

/** This function gives the problems of the container. An input without a container has no problem. */
function containerProblems(container: unknown): string[] {
  if (container === undefined) return [];
  const at = "the container";
  if (!isRecord(container)) return [`${at}: the value is not an object`];
  const { fixed, shape } = container;
  const problems = [
    ...numberProblems(container, given(container, ["w", "h", "aspect"]), "positive", at),
    ...numberProblems(container, given(container, ["inset", "aspectWeight"]), "zero", at),
    ...(shape === undefined ? [] : regionProblems(shape, at)),
  ];
  if (!(FIXED as readonly unknown[]).includes(fixed)) problems.push(`${at}: the fixed value ${String(fixed)} is not size, width, height or none`);
  if (shape !== undefined) return problems;
  if ((fixed === "size" || fixed === "width") && container["w"] === undefined) problems.push(`${at}: the fixed width has no value`);
  if ((fixed === "size" || fixed === "height") && container["h"] === undefined) problems.push(`${at}: the fixed height has no value`);
  return problems;
}

/** This function gives the problems of the `along` of a port: no side, a value outside [0, 1], or `x` or `y` with it. A port without `along` has no problem. */
function alongProblems(boxId: string, port: Port): string[] {
  if (port.along === undefined) return [];
  const at = `box ${boxId} port ${port.id}`;
  const problems: string[] = [];
  if (port.side === undefined) problems.push(`${at}: a port with along has no side`);
  if (typeof port.along !== "number" || !Number.isFinite(port.along) || port.along < 0 || port.along > 1)
    problems.push(`${at}: the along value ${String(port.along)} is not a finite number from 0 to 1`);
  if (port.x !== undefined || port.y !== undefined) problems.push(`${at}: a port with along also has x or y`);
  return problems;
}

/** This function gives the problems of the `pairGaps` of an input. The keys of `ids` are the ids of the boxes. */
function pairGapProblems(pairGaps: LayoutInput["pairGaps"], ids: ReadonlyMap<string, unknown>): string[] {
  if (pairGaps === undefined) return [];
  if (!Array.isArray(pairGaps)) return ["pairGaps: the value is not a list"];
  const problems: string[] = [];
  const seen = new Map<string, number>();
  pairGaps.forEach((p: PairGap, i) => {
    const at = `pair gap ${i} (${String(p?.a)}, ${String(p?.b)})`;
    if (typeof p !== "object" || p === null || typeof p.a !== "string" || typeof p.b !== "string") {
      problems.push(`pair gap ${i}: the entry has no string ids a and b`);
      return;
    }
    for (const id of [p.a, p.b]) if (!ids.has(id)) problems.push(`${at}: the box ${id} is not in the input`);
    if (p.a === p.b) problems.push(`${at}: the two ids are the same box`);
    if (typeof p.gap !== "number" || !Number.isFinite(p.gap) || p.gap < 0) problems.push(`${at}: the gap ${String(p.gap)} is not a finite number of 0 or more`);
    if (p.lanes !== undefined && (typeof p.lanes !== "number" || !Number.isInteger(p.lanes) || p.lanes < 0))
      problems.push(`${at}: the lanes value ${String(p.lanes)} is not a whole number of 0 or more`);
    const key = JSON.stringify(p.a < p.b ? [p.a, p.b] : [p.b, p.a]);
    const first = seen.get(key);
    if (first !== undefined) problems.push(`${at}: the pair is also pair gap ${first}`);
    else seen.set(key, i);
  });
  return problems;
}
