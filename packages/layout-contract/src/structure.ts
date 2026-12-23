// The clarity of the structure of a drawing: the macro measures of all of it, and the micro measures of one node (`docs/OBJECTIVE-FAMILIES.md`).
import { quantile } from "@mark1russell7/rigor-statistics";
import { type Point, pointAlongPolyline, rectCenter, segmentsCross } from "@mark1russell7/layout-geometry";
import type { LayoutInput } from "./input.ts";
import { type InteractionState, type MeasureEntry, measureEntry, measureKey, NO_UNIT, SHARE_UNIT } from "./measure-registry.ts";
import type { MeasureSpec } from "./measures.ts";
import { type OrbitBox, orbitIntrusion } from "./orbit.ts";
import { type Objective, OBJECTIVE_SCHEMA } from "./objective.ts";
import { SHAPE_KIND_IDS } from "./shapes.ts";

/** A box of a drawing, with its orbit and its declared group, for example its collection or its schema. */
export interface DrawnBox extends OrbitBox {
  /** The id of the group of the box. */
  readonly group?: string;
}

/** A line of a drawing: an edge and its points, from the source to the target. */
export interface DrawnEdge {
  /** The id of the edge. */
  readonly id: string;
  /** The id of the box at the start of the edge. */
  readonly source: string;
  /** The id of the box at the end of the edge. */
  readonly target: string;
  /** The points of the drawn line, from the source to the target. */
  readonly points: readonly Point[];
}

/** A finished drawing: the placed boxes and the lines. The structure measures read only this. */
export interface Drawing {
  /** The drawn boxes. */
  readonly boxes: readonly DrawnBox[];
  /** The drawn edges. */
  readonly edges: readonly DrawnEdge[];
}

/** The id of a structure measure. */
export type StructureMeasureId =
  | "structure.groups.silhouette"
  | "structure.neighbors.kept"
  | "structure.bundle.purity"
  | "structure.node.crossings"
  | "structure.node.ink"
  | "structure.node.angle"
  | "structure.node.shared"
  | "structure.orbit.boxes"
  | "structure.orbit.lines";

/** The values of one node: what a reader sees of the node and its edges. */
export interface NodeReading {
  /** The id of the node. */
  readonly id: string;
  /** The count of the lines with an end on the node. */
  readonly degree: number;
  /** The count of the crossings on the lines of the node. */
  readonly crossings: number;
  /** The drawn length of the lines of the node, in layout units. A stretch that two of them share counts one time. */
  readonly ink: number;
  /** The smallest angle between two lines at the node, as a share of the ideal angle `360 / degree`. A node with fewer than 2 lines has none. */
  readonly angle: number | undefined;
  /** The share of `ink` where a line of another node lies on a line of the node. */
  readonly shared: number;
  /** The two values when only the lines of the node light up. The ink and the angle do not change, because they read only these lines. */
  readonly highlight: { readonly crossings: number; readonly shared: number };
}

/** The npm name of the package of the contract, as the source of its own measures. */
export const CONTRACT_SOURCE = "@mark1russell7/layout-contract";

/** The quantile over the nodes for a micro measure with the direction `lower`. A measure with the direction `higher` uses one minus this value. */
export const NODE_QUANTILE = 0.95;

/** The shortest stretch that counts, in layout units. A shorter stretch is float noise. */
const STRETCH_EPS = 1e-6;

/**
 * This function makes the drawing of an input with positions. An edge without a route is not in the drawing, because nothing shows it.
 * Without `routes`, each edge is the straight line between the centers of its two boxes. A box without a position is not in the drawing.
 */
export function drawingOf(input: Pick<LayoutInput, "boxes" | "edges">, routes?: readonly { readonly edge: string; readonly points: readonly Point[] }[]): Drawing {
  const boxes = input.boxes.flatMap((b): DrawnBox[] => (b.x === undefined || b.y === undefined ? [] : [{ id: b.id, x: b.x, y: b.y, w: b.w, h: b.h, ...(b.group === undefined ? {} : { group: b.group }), ...(b.orbit === undefined ? {} : { orbit: b.orbit }) }]));
  const at = new Map(boxes.map((b) => [b.id, b]));
  const pointsOf = routes === undefined ? undefined : new Map(routes.map((r) => [r.edge, r.points]));
  const edges = (input.edges ?? []).flatMap((e): DrawnEdge[] => {
    const a = at.get(e.source);
    const b = at.get(e.target);
    if (a === undefined || b === undefined) return [];
    const points = pointsOf === undefined ? [rectCenter(a), rectCenter(b)] : (pointsOf.get(e.id) ?? []);
    return points.length < 2 ? [] : [{ id: e.id, source: e.source, target: e.target, points }];
  });
  return { boxes, edges };
}

/** One segment of a line on its infinite line `key`, from the place `from` to the place `to`. */
interface Stroke {
  readonly edge: number;
  readonly key: string;
  readonly from: number;
  readonly to: number;
}

/** This function gives the strokes of all the lines. Two segments on one infinite line get the same key. */
function strokesOf(edges: readonly DrawnEdge[]): Stroke[] {
  const out: Stroke[] = [];
  for (const [edge, { points }] of edges.entries()) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!;
      const b = points[i]!;
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (!(length > STRETCH_EPS)) continue;
      let ux = (b.x - a.x) / length;
      let uy = (b.y - a.y) / length;
      if (Math.abs(ux) < 1e-9) [ux, uy] = [0, 1];
      else if (Math.abs(uy) < 1e-9) [ux, uy] = [1, 0];
      else if (ux < 0) [ux, uy] = [-ux, -uy];
      const s = ux * a.x + uy * a.y;
      const t = ux * b.x + uy * b.y;
      const key = `${Math.round(ux * 1e6)}:${Math.round(uy * 1e6)}:${Math.round((ux * a.y - uy * a.x) * 1e3)}`;
      out.push({ edge, key, from: Math.min(s, t), to: Math.max(s, t) });
    }
  }
  return out;
}

/** The calls of `sweepStrokes` for one infinite line at a time. `active` holds each line that is on the stretch. */
interface StretchVisitor {
  readonly enter?: (edge: number) => void;
  readonly leave?: (edge: number) => void;
  readonly stretch: (length: number, active: ReadonlyMap<number, number>) => void;
}

/** This function walks along each infinite line and visits each stretch with one or more lines on it. */
function sweepStrokes(strokes: readonly Stroke[], visitor: StretchVisitor): void {
  const byKey = new Map<string, Stroke[]>();
  for (const s of strokes) {
    const list = byKey.get(s.key);
    if (list === undefined) byKey.set(s.key, [s]);
    else list.push(s);
  }
  for (const list of byKey.values()) {
    const events = list.flatMap((s) => [
      { at: s.from, edge: s.edge, step: 1 },
      { at: s.to, edge: s.edge, step: -1 },
    ]);
    events.sort((a, b) => a.at - b.at || b.step - a.step || a.edge - b.edge);
    const active = new Map<number, number>();
    let last = events[0]!.at;
    for (const e of events) {
      if (e.at - last > STRETCH_EPS) {
        if (active.size > 0) visitor.stretch(e.at - last, active);
        last = e.at;
      }
      const count = (active.get(e.edge) ?? 0) + e.step;
      if (count === 0) {
        active.delete(e.edge);
        visitor.leave?.(e.edge);
      } else {
        active.set(e.edge, count);
        if (count === 1 && e.step === 1) visitor.enter?.(e.edge);
      }
    }
  }
}

/** This function calls `visit` for each point where two lines cross inside a segment of each. */
function eachCrossing(edges: readonly DrawnEdge[], visit: (a: number, b: number) => void): void {
  const segments = edges.flatMap(({ points }, edge) =>
    points.slice(1).map((b, i) => {
      const a = points[i]!;
      return { edge, a, b, x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y) };
    }),
  );
  segments.sort((a, b) => a.x0 - b.x0);
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i]!;
    for (let j = i + 1; j < segments.length && segments[j]!.x0 <= s.x1; j++) {
      const t = segments[j]!;
      if (t.edge === s.edge || t.y0 > s.y1 || t.y1 < s.y0) continue;
      if (segmentsCross(s.a, s.b, t.a, t.b)) visit(s.edge, t.edge);
    }
  }
}

/** This function gives the two ends of a line as indexes of boxes. A line from a box to itself has one end. */
function endsOf(drawing: Drawing): number[][] {
  const at = new Map(drawing.boxes.map((b, i) => [b.id, i]));
  return drawing.edges.map((e) => [...new Set([at.get(e.source), at.get(e.target)])].filter((i) => i !== undefined));
}

/**
 * This function gives the reading of each node with a line, in the order of the boxes.
 *
 * - A crossing is a point inside a segment of each of the two lines. A crossing at a bend does not count.
 * - The direction of a line at a node starts at the center of the box. It goes to the point of the line at half a diagonal from its end.
 *   Thus lines that leave the node on one trunk have an angle of 0.
 */
export function nodeReadings(drawing: Drawing): NodeReading[] {
  const { boxes, edges } = drawing;
  const ends = endsOf(drawing);
  const crossings = boxes.map(() => 0);
  const ink = boxes.map(() => 0);
  const shared = boxes.map(() => 0);
  const ownCrossings = boxes.map(() => 0);
  const ownShared = boxes.map(() => 0);
  const degrees = boxes.map(() => 0);
  for (const list of ends) for (const v of list) degrees[v]!++;
  const angles = boxes.map((): number[] => []);
  eachCrossing(edges, (a, b) => {
    for (const v of new Set([...ends[a]!, ...ends[b]!])) crossings[v]!++;
    for (const v of ends[a]!) if (ends[b]!.includes(v)) ownCrossings[v]!++;
  });
  sweepStrokes(strokesOf(edges), {
    stretch: (length, active) => {
      const own = new Map<number, number>();
      for (const e of active.keys()) for (const v of ends[e]!) own.set(v, (own.get(v) ?? 0) + 1);
      for (const [v, count] of own) {
        ink[v]! += length;
        if (count < active.size) shared[v]! += length;
        if (count > 1) ownShared[v]! += length;
      }
    },
  });
  const at = new Map(boxes.map((b, i) => [b.id, i]));
  for (const e of edges) {
    for (const [id, points] of [
      [e.source, e.points],
      [e.target, [...e.points].reverse()],
    ] as const) {
      const v = at.get(id);
      if (v === undefined) continue;
      const box = boxes[v]!;
      const c = rectCenter(box);
      const p = pointAlongPolyline(points, Math.hypot(box.w, box.h) / 2) ?? points.at(-1)!;
      if (p.x !== c.x || p.y !== c.y) angles[v]!.push(Math.atan2(p.y - c.y, p.x - c.x));
    }
  }
  return boxes.flatMap((b, v) => {
    if (degrees[v] === 0) return [];
    const share = (part: number): number => (ink[v]! > 0 ? Math.min(1, part / ink[v]!) : 0);
    return [{ id: b.id, degree: degrees[v]!, crossings: crossings[v]!, ink: ink[v]!, angle: angleShare(angles[v]!), shared: share(shared[v]!), highlight: { crossings: ownCrossings[v]!, shared: share(ownShared[v]!) } }];
  });
}

/** This function gives the smallest angle between neighbours of a list of directions, as a share of the ideal angle. */
function angleShare(directions: readonly number[]): number | undefined {
  const n = directions.length;
  if (n < 2) return undefined;
  const sorted = [...directions].sort((a, b) => a - b);
  let least = sorted[0]! + 2 * Math.PI - sorted[n - 1]!;
  for (let i = 1; i < n; i++) least = Math.min(least, sorted[i]! - sorted[i - 1]!);
  return Math.min(1, Math.max(0, (least * n) / (2 * Math.PI)));
}

/**
 * This function gives the mean silhouette of the declared groups over the distances of the box centers, from -1 to 1.
 * A value near 1 tells that each group is one tight cluster. A value below 0 tells that boxes are nearer to another group than to their own group.
 * A box alone in its group counts as 0, and a box without a group does not count. Fewer than 2 groups give `undefined`.
 */
export function groupSilhouette(boxes: readonly DrawnBox[]): number | undefined {
  const members = boxes.filter((b) => b.group !== undefined);
  const names = [...new Set(members.map((b) => b.group!))];
  if (names.length < 2) return undefined;
  const index = new Map(names.map((g, i) => [g, i]));
  const group = members.map((b) => index.get(b.group!)!);
  const sizes = names.map(() => 0);
  for (const g of group) sizes[g]!++;
  const centers = members.map(rectCenter);
  let total = 0;
  for (let i = 0; i < members.length; i++) {
    const own = group[i]!;
    if (sizes[own] === 1) continue;
    const sums = names.map(() => 0);
    for (let j = 0; j < members.length; j++) if (j !== i) sums[group[j]!]! += Math.hypot(centers[i]!.x - centers[j]!.x, centers[i]!.y - centers[j]!.y);
    const inside = sums[own]! / (sizes[own]! - 1);
    let other = Infinity;
    for (let g = 0; g < names.length; g++) if (g !== own) other = Math.min(other, sums[g]! / sizes[g]!);
    const larger = Math.max(inside, other);
    if (larger > 0) total += (other - inside) / larger;
  }
  return total / members.length;
}

/**
 * This function gives the share of the graph neighbours that are also the nearest boxes, as the mean over the nodes with a line.
 * A node with `k` neighbours compares them with its `k` nearest boxes. Its value is the count in the two sets divided by the count in one or the other.
 * The nearest box has the smallest gap. The distance of the centers decides between equal gaps. A drawing with no edge gives `undefined`.
 */
export function neighborsKept(drawing: Drawing): number | undefined {
  const { boxes } = drawing;
  const next = boxes.map(() => new Set<number>());
  for (const [a, b] of endsOf(drawing)) {
    if (a === undefined || b === undefined) continue;
    next[a]!.add(b);
    next[b]!.add(a);
  }
  let total = 0;
  let count = 0;
  for (const [i, wanted] of next.entries()) {
    const k = wanted.size;
    if (k === 0) continue;
    const a = boxes[i]!;
    const ca = rectCenter(a);
    const near = boxes.flatMap((b, j) => {
      if (j === i) return [];
      const c = rectCenter(b);
      return [{ j, gap: Math.hypot(Math.max(0, b.x - a.x - a.w, a.x - b.x - b.w), Math.max(0, b.y - a.y - a.h, a.y - b.y - b.h)), far: Math.hypot(c.x - ca.x, c.y - ca.y) }];
    });
    near.sort((p, q) => p.gap - q.gap || p.far - q.far || p.j - q.j);
    const both = near.slice(0, k).filter((x) => wanted.has(x.j)).length;
    total += both / (2 * k - both);
    count++;
  }
  return count === 0 ? undefined : total / count;
}

/**
 * This function gives the purity of the shared lines, from 0 to 1. On each stretch with two or more lines, it counts the pairs of lines that have an end in one common group.
 * The value is the share of these pairs, as the mean over the shared length. A drawing without a shared stretch gives 1.
 * Without a declared group, a box is its own group. Thus two lines are related when they have a box in common.
 */
export function bundlePurity(drawing: Drawing): number {
  const names = new Map<string, number>();
  const groupOf = drawing.boxes.map((b) => {
    const name = b.group === undefined ? `box ${b.id}` : `group ${b.group}`;
    if (!names.has(name)) names.set(name, names.size);
    return names.get(name)!;
  });
  const groups = endsOf(drawing).map((list) => [...new Set(list.map((v) => groupOf[v]!))].sort((a, b) => a - b));
  // `related` holds the count of the related pairs of active lines. A pair with two common groups is in the sums two times, so `twins` takes one away.
  const byGroup = new Map<number, number>();
  const twins = new Map<string, number>();
  let related = 0;
  const change = (edge: number, step: 1 | -1): void => {
    const own = groups[edge]!;
    if (step === -1) for (const g of own) byGroup.set(g, byGroup.get(g)! - 1);
    const twin = own.length === 2 ? `${own[0]}:${own[1]}` : undefined;
    if (twin !== undefined && step === -1) twins.set(twin, twins.get(twin)! - 1);
    related += step * (own.reduce((s, g) => s + (byGroup.get(g) ?? 0), 0) - (twin === undefined ? 0 : (twins.get(twin) ?? 0)));
    if (step === 1) {
      for (const g of own) byGroup.set(g, (byGroup.get(g) ?? 0) + 1);
      if (twin !== undefined) twins.set(twin, (twins.get(twin) ?? 0) + 1);
    }
  };
  let length = 0;
  let pure = 0;
  sweepStrokes(strokesOf(drawing.edges), {
    enter: (edge) => change(edge, 1),
    leave: (edge) => change(edge, -1),
    stretch: (l, active) => {
      if (active.size < 2) return;
      length += l;
      pure += (l * related) / ((active.size * (active.size - 1)) / 2);
    },
  });
  return length === 0 ? 1 : Math.min(1, pure / length);
}

/** This function gives the structure measures of the node readings, at `NODE_QUANTILE` over the nodes. */
function nodeMeasures(readings: readonly NodeReading[]): Partial<Record<StructureMeasureId, number>> {
  if (readings.length === 0) return {};
  const high = (key: "crossings" | "ink" | "shared"): number => quantile(readings.map((r) => r[key]), NODE_QUANTILE);
  const angles = readings.flatMap((r) => (r.angle === undefined ? [] : [r.angle]));
  return {
    "structure.node.crossings": high("crossings"),
    "structure.node.ink": high("ink"),
    ...(angles.length === 0 ? {} : { "structure.node.angle": quantile(angles, 1 - NODE_QUANTILE) }),
    "structure.node.shared": high("shared"),
  };
}

/**
 * This function gives the values of the structure measures when the reader presses the node `node`. The keys are those of `measureKey`.
 * Without a node, the value is P95 over the nodes with a line: a hard node. A node without a line gives no value.
 */
export function highlightMeasures(drawing: Drawing, node?: string): Record<string, number> {
  const readings = nodeReadings(drawing).filter((r) => node === undefined || r.id === node);
  if (readings.length === 0) return {};
  const high = (key: "crossings" | "shared"): number => quantile(readings.map((r) => r.highlight[key]), NODE_QUANTILE);
  return { [measureKey("structure.node.crossings", "highlight")]: high("crossings"), [measureKey("structure.node.shared", "highlight")]: high("shared") };
}

/** This function gives the structure measures of a drawing. A measure that the drawing cannot have is not in the result, for example the silhouette without groups. */
export function structureMeasures(drawing: Drawing): Partial<Record<StructureMeasureId, number>> {
  const silhouette = groupSilhouette(drawing.boxes);
  const kept = neighborsKept(drawing);
  const orbit = orbitIntrusion(drawing.boxes, drawing.edges);
  return {
    ...(silhouette === undefined ? {} : { "structure.groups.silhouette": silhouette }),
    ...(kept === undefined ? {} : { "structure.neighbors.kept": kept }),
    ...(drawing.edges.length === 0 ? {} : { "structure.bundle.purity": bundlePurity(drawing) }),
    ...nodeMeasures(nodeReadings(drawing)),
    ...(orbit === undefined ? {} : { "structure.orbit.boxes": orbit.boxes, "structure.orbit.lines": orbit.lines }),
  };
}

/** This function gives a spec of the structure family. */
const spec = <Id extends StructureMeasureId>(id: Id, unit: string, direction: "lower" | "higher", min: number, max: number, minEffect?: number): MeasureSpec<Id> => ({
  id,
  unit,
  direction,
  min,
  max,
  ...(minEffect === undefined ? {} : { minEffect }),
  family: "structure",
  shapes: SHAPE_KIND_IDS,
});

/** The states of the two measures that change when the reader presses a node. */
const HIGHLIGHT: readonly InteractionState[] = /* @__PURE__ */ Object.freeze(["highlight"] as const);

/** The registry entries of the structure measures. `docs/OBJECTIVE-FAMILIES.md` gives the reason of each one. */
export const STRUCTURE_MEASURES: readonly MeasureEntry<StructureMeasureId>[] = /* @__PURE__ */ Object.freeze(
  /* @__PURE__ */ ((): MeasureEntry<StructureMeasureId>[] => [
    measureEntry(spec("structure.groups.silhouette", NO_UNIT, "higher", -1, 1, 0.02), { source: CONTRACT_SOURCE, cost: "n^2" }),
    measureEntry(spec("structure.neighbors.kept", SHARE_UNIT, "higher", 0, 1, 0.01), { source: CONTRACT_SOURCE, cost: "e + n^2 log n" }),
    measureEntry(spec("structure.bundle.purity", SHARE_UNIT, "higher", 0, 1, 0.01), { source: CONTRACT_SOURCE, cost: "p log p" }),
    measureEntry(spec("structure.node.crossings", "count", "lower", 0, Infinity), { source: CONTRACT_SOURCE, cost: "p^2", states: HIGHLIGHT, normalize: { kind: "none", reason: "A count of crossings has no agreed scale." } }),
    measureEntry(spec("structure.node.ink", "layout units", "lower", 0, Infinity), { source: CONTRACT_SOURCE, cost: "p log p", normalize: { kind: "none", reason: "A length in layout units has no agreed scale." } }),
    measureEntry(spec("structure.node.angle", SHARE_UNIT, "higher", 0, 1, 0.01), { source: CONTRACT_SOURCE, cost: "p + e log e" }),
    measureEntry(spec("structure.node.shared", SHARE_UNIT, "lower", 0, 1, 0.01), { source: CONTRACT_SOURCE, cost: "p^2", states: HIGHLIGHT }),
    measureEntry(spec("structure.orbit.boxes", SHARE_UNIT, "lower", 0, 1, 0.01), { source: CONTRACT_SOURCE, cost: "n^2" }),
    measureEntry(spec("structure.orbit.lines", SHARE_UNIT, "lower", 0, 1, 0.01), { source: CONTRACT_SOURCE, cost: "n^2 + p^2" }),
  ])(),
);

/**
 * The objective of a clear structure. The macro measures come first as one mix, in a band. Then the micro measures decide.
 * It stands next to the neat objectives: a neat drawing can hide which lines belong together.
 */
export const CLARITY_OBJECTIVE: Objective = /* @__PURE__ */ Object.freeze({
  schema: OBJECTIVE_SCHEMA,
  id: "clarity",
  tiers: [
    { terms: [{ measure: "pack.overflow" }] },
    { terms: [{ measure: "structure.groups.silhouette" }, { measure: "structure.neighbors.kept" }, { measure: "structure.bundle.purity" }], tolerance: 0.05 },
    { terms: [{ measure: "structure.node.crossings" }, { measure: "structure.node.shared" }, { measure: "structure.node.angle" }] },
  ],
});

/**
 * The objective of a drawing where the reader presses one node: the lines of that node are easy to follow. The other lines do not count.
 * The leader can differ from the leader of a neat objective. Thus it tells if the neatest layout is also the best one to press a node in.
 */
export const HIGHLIGHT_OBJECTIVE: Objective = /* @__PURE__ */ Object.freeze({
  schema: OBJECTIVE_SCHEMA,
  id: "highlight",
  state: "highlight",
  tiers: [
    { terms: [{ measure: "pack.overflow" }] },
    { terms: [{ measure: "structure.node.crossings" }, { measure: "structure.node.shared" }, { measure: "structure.node.angle" }] },
  ],
});
