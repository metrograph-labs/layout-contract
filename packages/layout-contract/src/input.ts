import type { Margin, Point, Region, Side } from "./geometry.ts";
import type { ShapeKind } from "./shapes.ts";

/**
 * A port of a box: a place where edges go into the box.
 * With `x` and `y`, the port is fixed on the border of the box, relative to its top-left corner.
 * With `side` and `along`, the port is fixed at a fraction of its side.
 * With only a side, the router places the port on that side. Without a side, the router picks the side.
 */
export interface Port {
  readonly id: string;
  readonly side?: Side;
  readonly x?: number;
  readonly y?: number;
  /**
   * The place of the port on its `side`: a fraction from 0 to 1, from the start of the side.
   * The start of `left` and `right` is the top end. The start of `top` and `bottom` is the left end.
   * It needs a `side`. A port with `along` has no `x` and no `y`.
   */
  readonly along?: number;
}

/**
 * This function gives the point of a port on the border of its box, relative to the top-left corner of the box.
 * A port with `x` and `y` gives that point. A port with `side` and `along` gives the point at that fraction of the side.
 * Another port gives `undefined`, because the router picks its point.
 */
export function portPoint(box: Pick<LayoutBox, "w" | "h">, port: Port): Point | undefined {
  if (port.x !== undefined && port.y !== undefined) return { x: port.x, y: port.y };
  if (port.side === undefined || port.along === undefined) return undefined;
  switch (port.side) {
    case "top":
      return { x: port.along * box.w, y: 0 };
    case "bottom":
      return { x: port.along * box.w, y: box.h };
    case "left":
      return { x: 0, y: port.along * box.h };
    case "right":
      return { x: box.w, y: port.along * box.h };
  }
}

/**
 * The sizes that a packer can give a box. Each bound is in the axes of the box before a turn.
 * A bound that the value does not set is the size of the box. Thus `{ maxW: 300 }` lets the width grow from `w` to 300, and the height stays `h`.
 * With `aspect: "keep"`, the ratio of the width to the height stays the ratio of `w` to `h`. The default is `free`.
 */
export interface Resize {
  readonly minW?: number;
  readonly maxW?: number;
  readonly minH?: number;
  readonly maxH?: number;
  readonly aspect?: "keep" | "free";
  /**
   * With `true`, the placement can give the box a shape (`Placement.shape`), for example the polygon cell of a Voronoi treemap.
   * The bounds of the size also limit the bounds of that shape.
   */
  readonly reshape?: boolean;
}

/**
 * The side anchor of a box: the box touches one side of the container at a fixed place along that side.
 * The place is `at`, a share of the free length from 0 to 1, or `offset`, a distance from the start of the side. Give one of the two.
 * The start of `left` and `right` is the top end. The start of `top` and `bottom` is the left end.
 * The place reads the final size of the container, so an anchor on a free side moves with that side. `anchorPoint` gives the point.
 */
export interface BoxAnchor {
  readonly side: Side;
  readonly at?: number;
  readonly offset?: number;
}

/** A box of an input. In the packer, its name is item. */
export interface LayoutBox {
  readonly id: string;
  readonly w: number;
  readonly h: number;
  /** The packer writes the position. The router reads it. */
  readonly x?: number;
  readonly y?: number;
  /** A locked box keeps `x` and `y`. The packer reads it as an obstacle. */
  readonly locked?: boolean;
  /** The reading order. Without it, the order of the array is the rank. */
  readonly rank?: number;
  readonly parent?: string;
  readonly group?: string;
  /** A region relative to the origin of the box. Without it, the box is the rectangle `w` by `h`. */
  readonly shape?: Region;
  /**
   * The shape kind of the box (`docs/SHAPES.md`). Without it, `shapeKindOf` gives the kind of `shape`, or `rect` without a shape.
   * The kind `free` tells that the contract knows only the bounding box `w` by `h`.
   */
  readonly shapeKind?: ShapeKind;
  readonly ports?: readonly Port[];
  /** A ring around the box. No other box enters it. Only a route from a port of the box enters it, at a right angle. */
  readonly margin?: Margin;
  /**
   * The orbit: a soft ring around the box that stays mostly clear. Something can show in it, for example a notice or a panel.
   * It is a wish and not a rule. A neighbour or a route can enter it, and `structure.orbit.boxes` and `structure.orbit.lines` measure that cost.
   * An engine that does not know the field ignores it.
   */
  readonly orbit?: Margin;
  /** The packer can turn the box by 90 degrees. The output has the turned box and ports. */
  readonly turnable?: boolean;
  /** The packer can give the box another size in these bounds. The placement has the new size. Only a `rect` box without a shape can have it. */
  readonly resize?: Resize;
  /** The box touches a side of the container. The hard rule `anchor-kept` counts a break. A locked box cannot have an anchor. */
  readonly anchor?: BoxAnchor;
  /** The free data of the node. The grouping rule `keys` of `highways` reads `data.group`. */
  readonly data?: Readonly<Record<string, unknown>>;
}

/** The packer name of a box. It is the same type. */
export type Item = LayoutBox;

/** An edge between two boxes, with optional ports. */
export interface LayoutEdge {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly sourcePort?: string;
  readonly targetPort?: string;
  readonly data?: Readonly<Record<string, unknown>>;
}

/** The container. `fixed` tells which sides of the size stay. */
export interface LayoutContainer {
  readonly w?: number;
  readonly h?: number;
  readonly fixed: "size" | "width" | "height" | "none";
  /** The target aspect: the width divided by the height. The default is 1. */
  readonly aspect?: number;
  /** The weight of the aspect error in the objective. 0 gives the least area. The default is 1. */
  readonly aspectWeight?: number;
  /** The shape. Without it, the container is the rectangle from 0, 0 to `w`, `h`. */
  readonly shape?: Region;
  /** The space between the border and the boxes with their margins. */
  readonly inset?: number;
}

/** An area that boxes and routes avoid. Without `move`, it stays. With `move`, the packer can move it for `cost` times the distance. */
export interface Obstacle {
  readonly id: string;
  readonly region: Region;
  readonly move?: { readonly cost: number };
}

/** The generator of an input. The same name, version, parameters and seed give the same file, byte for byte. */
export interface LayoutGenerator {
  readonly name: string;
  readonly version: number;
  readonly params: Readonly<Record<string, unknown>>;
  readonly seed: number;
}

/**
 * One minimum distance between two boxes (`a` and `b`). It replaces the two margins of the boxes for this pair, and the global `gap`.
 * The order of `a` and `b` has no meaning. A pair without an entry keeps the margins and the `gap`.
 */
export interface PairGap {
  readonly a: string;
  readonly b: string;
  /** The minimum distance between the two boxes, in units: a finite number of 0 or more. */
  readonly gap: number;
  /** The count of the channels that the gap has space for. It is information only: a whole number of 0 or more. */
  readonly lanes?: number;
}

/** The cell of an input in the taxonomy: one value for each dimension. The dimensions are in `docs/FORMAT.md` of `packing`. */
export interface LayoutCell {
  readonly containerSize?: "fixed" | "freeHeight" | "freeWidth" | "freeAspect" | "freeArea";
  readonly containerShape?: "rect" | "convex" | "polygon" | "circle" | "ellipse" | "holes";
  readonly obstacles?: "none" | "center" | "scattered" | "wall" | "corridors" | "touching" | "edge";
  readonly sizes?: "identical" | "uniform" | "heavyTail" | "bimodal" | "extremeAspect" | "nearIdentical";
  readonly count?: "1" | "10" | "100" | "1k" | "10k";
  readonly mode?: "offline" | "online" | "incremental";
  readonly edgeDensity?: "sparse" | "medium" | "dense";
  readonly edgeShape?: "random" | "clustered" | "hubChain" | "longRange" | "tree" | "bundled";
  readonly groups?: "none" | "flat" | "nested";
  readonly ports?: "free" | "sides" | "fixed";
  /** The shape kinds of the boxes: one kind, or `mixed` for more kinds. Without it, each box is a `rect`. `itemShapeOf` gives the value. */
  readonly itemShape?: ShapeKind | "mixed";
}

/** An input of the corpus: the format `layout-input/1`. */
export interface LayoutInput {
  readonly schema: "layout-input/1";
  readonly id: string;
  readonly set?: string;
  readonly family?: string;
  readonly seed?: number;
  /** The origin: `made-up`, `published:<set>` or `known-best:<construction>`. */
  readonly source?: string;
  /** The first 16 hex characters of the SHA-256 of the canonical file without this field. */
  readonly hash?: string;
  /** The generator of the input. `null` or no value tells that a person made the input. */
  readonly generator?: LayoutGenerator | null;
  /** The steps that changed the input after its generator, in their order. `edgeStep` adds one. */
  readonly steps?: readonly LayoutGenerator[];
  readonly cell?: LayoutCell;
  /** The place of the input in a sequence of changes. */
  readonly step?: number;
  /** A router input can have no container. */
  readonly container?: LayoutContainer;
  /** The free space between two boxes with their margins. Routes use it. */
  readonly gap?: number;
  /** The distances of some pairs of boxes. An entry replaces the margins and the `gap` for its pair. `canonicalInput` sorts the list. */
  readonly pairGaps?: readonly PairGap[];
  readonly boxes: readonly LayoutBox[];
  readonly edges?: readonly LayoutEdge[];
  readonly obstacles?: readonly Obstacle[];
  /**
   * A variant names its base input and its change.
   * With `packed`, the variant is the packed output of its base input: the router routes the positions of that pack.
   */
  readonly base?: string;
  readonly change?: "add" | "remove" | "resize" | "reorder" | "packed";
  /**
   * The fields that a corpus registry removed, because a dimension value made them wrong (`CorpusDimension.invalidates`).
   * The names are sorted. An input with no removed field has no `invalidated`.
   */
  readonly invalidated?: readonly string[];
}

/**
 * A link between two items of a packer input. A graph order of the packer reads the links.
 * `a` and `b` are indexes into `PackInput.items`. The weight is 1 when it has no value.
 */
export interface PackLink {
  readonly a: number;
  readonly b: number;
  readonly weight?: number;
}

/** The input of a packer: a `layout-input/1` file without the edges. */
export interface PackInput {
  readonly container: LayoutContainer;
  readonly items: readonly Item[];
  readonly obstacles?: readonly Obstacle[];
  readonly gap?: number;
  readonly pairGaps?: readonly PairGap[];
  /** The links between the items. An input without `links` has no graph, and the links have no effect on an order that does not read them. */
  readonly links?: readonly PackLink[];
}

/** The options of `toPackInput`. */
export interface PackInputOptions {
  /** With `true`, the packer input gets the links of `packLinks`. The default is `false`, so the input has no `links`. */
  readonly links?: boolean;
}

/**
 * This function gives the packer input of a file. An input without a container gets `{ fixed: "none" }`, so the packer picks the size.
 * The edges are not in the packer input. With the option `links`, their links are in it.
 */
export function toPackInput(input: LayoutInput, options: PackInputOptions = {}): PackInput {
  return {
    container: input.container ?? { fixed: "none" },
    items: input.boxes,
    ...(input.obstacles === undefined ? {} : { obstacles: input.obstacles }),
    ...(input.gap === undefined ? {} : { gap: input.gap }),
    ...(input.pairGaps === undefined ? {} : { pairGaps: input.pairGaps }),
    ...(options.links === true ? { links: packLinks(input) } : {}),
  };
}

/**
 * This function gives the links of the edges of a file, with indexes into `input.boxes`.
 * - Each link has `a` below `b`. The list is sorted by `a` and then by `b`.
 * - The edges of one pair of boxes make one link. Its weight is the count of the edges, and a link of one edge has no weight.
 * - The function does not use an edge to a box that is not in `input.boxes`, or an edge from a box to the same box.
 */
export function packLinks(input: LayoutInput): PackLink[] {
  const index = new Map<string, number>();
  input.boxes.forEach((box, i) => {
    if (!index.has(box.id)) index.set(box.id, i);
  });
  const count = new Map<string, { a: number; b: number; n: number }>();
  for (const edge of input.edges ?? []) {
    const s = index.get(edge.source);
    const t = index.get(edge.target);
    if (s === undefined || t === undefined || s === t) continue;
    const a = Math.min(s, t);
    const b = Math.max(s, t);
    const key = `${a} ${b}`;
    const c = count.get(key);
    if (c === undefined) count.set(key, { a, b, n: 1 });
    else c.n += 1;
  }
  return [...count.values()].sort((x, y) => x.a - y.a || x.b - y.b).map(({ a, b, n }) => (n === 1 ? { a, b } : { a, b, weight: n }));
}

/** This function compares two strings by their UTF-16 code units, as `Array.prototype.sort` does without a compare function. */
const byCode = (x: string, y: string): number => (x < y ? -1 : x > y ? 1 : 0);

/**
 * This function gives the canonical form of an input. `documentHash` uses it for each `layout-input/1` document.
 * Each pair of `pairGaps` gets `a` before `b`, and the list is sorted by `a` and then by `b`.
 * An input without `pairGaps` is the same object, so its hash does not change.
 */
export function canonicalInput<T extends LayoutInput>(input: T): T {
  if (!Array.isArray(input.pairGaps)) return input;
  const pairGaps = input.pairGaps
    .map((p): PairGap => (byCode(p.a, p.b) > 0 ? { ...p, a: p.b, b: p.a } : p))
    .sort((x, y) => byCode(x.a, y.a) || byCode(x.b, y.b));
  return { ...input, pairGaps };
}
