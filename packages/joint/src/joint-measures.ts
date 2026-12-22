// The joint measures of `docs/JOINT-MEASURES.md`. They score a pack and a route of one input together.
import { boxArea, countLinksThroughShapes, marginSides, segmentsCross, type LayoutBox, type LayoutEdge } from "@mark1russell7/layout-contract";
import { spearman as rankCorrelation } from "@mark1russell7/rigor-statistics";
import { THROUGH_SHAPE } from "./pass-through.ts";

/** A point of a route. */
export interface JointPoint {
  readonly x: number;
  readonly y: number;
}

/** The route of one edge: a polyline in the coordinates of the board. */
export interface JointRoute {
  readonly edge: string;
  readonly points: readonly JointPoint[];
}

/** A rectangle with its top-left corner, its width and its height. */
export interface JointRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** The facts of the placement alone. The routes do not change them. Thus a runner calculates them one time for each pack. */
export interface PlacementFacts {
  /** The value `S`: the square root of `area`. */
  readonly scale: number;
  /** The sum of the areas of the placed boxes, by their true shapes (`shapeArea`). */
  readonly area: number;
  /** The bounding box of the placed boxes with their margins, or `undefined` without boxes. */
  readonly bounds: JointRect | undefined;
  /** The Manhattan length of the straight segment of each edge, by the edge id. */
  readonly straight: ReadonlyMap<string, number>;
  /** The value of `joint.straight.crossings`. */
  readonly crossings: number;
  /** The placed boxes and the end boxes of each edge, only on a board with a circle. `routesThroughShapes` reads them. */
  readonly shapes?: { readonly boxes: readonly LayoutBox[]; readonly ends: ReadonlyMap<string, LayoutEdge> };
}

/** A placed box: a box with its position. */
type Placed = LayoutBox & { readonly x: number; readonly y: number };

/** This function tells if a box has a position. */
function isPlaced(box: LayoutBox): box is Placed {
  return box.x !== undefined && box.y !== undefined;
}

/** This function gives the bounding box of rectangles, or `undefined` for an empty list. */
export function rectHull(rects: readonly JointRect[]): JointRect | undefined {
  if (rects.length === 0) return undefined;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const r of rects) {
    left = Math.min(left, r.x);
    top = Math.min(top, r.y);
    right = Math.max(right, r.x + r.w);
    bottom = Math.max(bottom, r.y + r.h);
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** This function gives the area of a box: its exact area (`boxArea` of the contract), or `w` by `h` for a shape with no exact area. A rectangle keeps the product `w` by `h`. */
export function shapeArea(box: LayoutBox): number {
  return boxArea(box) ?? box.w * box.h;
}

/**
 * This function counts the routes that go through the true shape of a box that is not one of their ends (`countLinksThroughShapes` of the contract).
 * A board with no circle gives `undefined`, because the count of the router is exact there.
 */
export function routesThroughShapes(facts: Pick<PlacementFacts, "shapes">, routes: readonly JointRoute[]): number | undefined {
  if (facts.shapes === undefined) return undefined;
  const { boxes, ends } = facts.shapes;
  return countLinksThroughShapes(
    boxes,
    routes.flatMap((r) => {
      const edge = ends.get(r.edge);
      return edge === undefined ? [] : [{ source: edge.source, target: edge.target, points: r.points }];
    }),
  );
}

/** This function gives the box with its margin. */
function withMargin(box: Placed): JointRect {
  const m = marginSides(box.margin);
  return { x: box.x - m.left, y: box.y - m.top, w: box.w + m.left + m.right, h: box.h + m.top + m.bottom };
}

/**
 * This function gives the facts of a placement. The straight segment of an edge goes from the center of its source box to the center of its target box.
 * An edge with an end that has no position does not count. Two edges with a shared end box do not cross.
 */
export function placementFacts(boxes: readonly LayoutBox[], edges: readonly LayoutEdge[]): PlacementFacts {
  const placed = boxes.filter(isPlaced);
  const area = placed.reduce((sum, b) => sum + shapeArea(b), 0);
  const center = new Map(placed.map((b) => [b.id, { x: b.x + b.w / 2, y: b.y + b.h / 2 }]));
  const segments: StraightSegment[] = [];
  const straight = new Map<string, number>();
  for (const edge of edges) {
    const a = center.get(edge.source);
    const b = center.get(edge.target);
    if (a === undefined || b === undefined) continue;
    segments.push({ source: edge.source, target: edge.target, a, b });
    straight.set(edge.id, Math.abs(a.x - b.x) + Math.abs(a.y - b.y));
  }
  const shapes = placed.some((b) => b.shape?.kind === "circle") ? { boxes: placed, ends: new Map(edges.map((e) => [e.id, e])) } : undefined;
  return { scale: Math.sqrt(area), area, bounds: rectHull(placed.map(withMargin)), straight, crossings: straightCrossings(segments), ...(shapes === undefined ? {} : { shapes }) };
}

/** The straight segment of one edge: the ids of its end boxes, and the centers of the two boxes. */
export interface StraightSegment {
  readonly source: string;
  readonly target: string;
  readonly a: JointPoint;
  readonly b: JointPoint;
}

/**
 * This function counts the pairs of segments that cross (`segmentsCross` of the contract, with exact signs). A pair with a shared end box does not count.
 * It examines each pair that has no shared end box and whose bounding boxes meet. Two segments with disjoint bounding boxes cannot cross, and the comparison of two coordinates is exact.
 * It keeps the ids and the bounding boxes in typed arrays and gives each box id a number. Thus its count is equal to the count of `segmentsCross` for each input.
 */
export function straightCrossings(segments: readonly StraightSegment[]): number {
  const n = segments.length;
  const ids = new Map<string, number>();
  const idOf = (id: string): number => {
    let k = ids.get(id);
    if (k === undefined) {
      k = ids.size;
      ids.set(id, k);
    }
    return k;
  };
  const src = new Int32Array(n);
  const dst = new Int32Array(n);
  const minX = new Float64Array(n);
  const maxX = new Float64Array(n);
  const minY = new Float64Array(n);
  const maxY = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const s = segments[i]!;
    src[i] = idOf(s.source);
    dst[i] = idOf(s.target);
    minX[i] = Math.min(s.a.x, s.b.x);
    maxX[i] = Math.max(s.a.x, s.b.x);
    minY[i] = Math.min(s.a.y, s.b.y);
    maxY[i] = Math.max(s.a.y, s.b.y);
  }
  let crossings = 0;
  for (let i = 0; i < n; i++) {
    const si = src[i]!;
    const ti = dst[i]!;
    const { a, b } = segments[i]!;
    for (let j = i + 1; j < n; j++) {
      const sj = src[j]!;
      const tj = dst[j]!;
      if (si === sj || si === tj || ti === sj || ti === tj) continue;
      // A NaN coordinate makes each comparison false, so the pair goes to `segmentsCross`, which gives false for it.
      if (maxX[j]! < minX[i]! || maxX[i]! < minX[j]! || maxY[j]! < minY[i]! || maxY[i]! < minY[j]!) continue;
      const t = segments[j]!;
      if (segmentsCross(a, b, t.a, t.b)) crossings += 1;
    }
  }
  return crossings;
}

/** This function gives the length of a polyline. */
export function polylineLength(points: readonly JointPoint[]): number {
  let sum = 0;
  for (let i = 1; i < points.length; i++) sum += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
  return sum;
}

/** This function gives the length of the part of the segment from `a` to `b` inside the rectangle `r`. It clips the segment by the method of Liang and Barsky. */
export function insideLength(a: JointPoint, b: JointPoint, r: JointRect): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let lo = 0;
  let hi = 1;
  const sides: readonly (readonly [number, number])[] = [
    [-dx, a.x - r.x],
    [dx, r.x + r.w - a.x],
    [-dy, a.y - r.y],
    [dy, r.y + r.h - a.y],
  ];
  for (const [p, q] of sides) {
    if (p === 0) {
      if (q < 0) return 0;
      continue;
    }
    const t = q / p;
    if (p < 0) lo = Math.max(lo, t);
    else hi = Math.min(hi, t);
    if (lo > hi) return 0;
  }
  return (hi - lo) * Math.hypot(dx, dy);
}

/**
 * This function gives the Spearman rank correlation of two lists of one length. It gives `undefined` when a list has no spread or fewer than 2 values.
 * The correlation is `spearman` of `@mark1russell7/rigor-statistics`. That function gives 0 for a list with no spread, thus this function examines the spread first.
 */
export function spearman(xs: readonly number[], ys: readonly number[]): number | undefined {
  if (xs.length !== ys.length || xs.length < 2) return undefined;
  if (xs.every((v) => v === xs[0]) || ys.every((v) => v === ys[0])) return undefined;
  return rankCorrelation(xs, ys);
}

/**
 * This function gives the `joint.*` measures of one pack and one route, without the time.
 * An input without edges has no `joint.straight.*`, `joint.spill`, `joint.route.length` or `joint.proxy.rank` values.
 * An input with a circle and with edges also has `THROUGH_SHAPE`.
 * A board without boxes has `joint.fill` 1 and `joint.aspectError` 0, as `pack.fill` and `pack.aspectError` of `packing`.
 */
export function jointMeasures(facts: PlacementFacts, routes: readonly JointRoute[], edgeCount: number, targetAspect = 1): Record<string, number> {
  const points = routes.flatMap((r) => r.points);
  const pointBox = points.length === 0 ? [] : [{ ...rectHull(points.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 })))! }];
  const hull = rectHull([...(facts.bounds === undefined ? [] : [facts.bounds]), ...pointBox]);
  const out: Record<string, number> = {};
  const hullArea = hull === undefined ? 0 : hull.w * hull.h;
  out["joint.fill"] = facts.area > 0 && hullArea > 0 ? facts.area / hullArea : 1;
  out["joint.aspectError"] = hull !== undefined && hull.w > 0 && hull.h > 0 ? Math.abs(Math.log(hull.w / hull.h) - Math.log(targetAspect)) : 0;
  if (edgeCount === 0 || facts.straight.size === 0) return out;

  const through = routesThroughShapes(facts, routes);
  if (through !== undefined) out[THROUGH_SHAPE] = through;
  let total = 0;
  let inside = 0;
  const routeLength = new Map<string, number>();
  for (const r of routes) {
    const length = polylineLength(r.points);
    routeLength.set(r.edge, length);
    total += length;
    if (facts.bounds !== undefined) for (let i = 1; i < r.points.length; i++) inside += insideLength(r.points[i - 1]!, r.points[i]!, facts.bounds);
  }
  out["joint.spill"] = total > 0 ? Math.max(0, total - inside) / total : 0;
  out["joint.route.length"] = routes.length > 0 ? total / routes.length : 0;
  out["joint.straight.crossings"] = facts.crossings;
  const straightSum = [...facts.straight.values()].reduce((s, v) => s + v, 0);
  out["joint.straight.length"] = facts.scale > 0 ? straightSum / facts.scale / facts.straight.size : 0;

  const xs: number[] = [];
  const ys: number[] = [];
  for (const [edge, s] of facts.straight) {
    const l = routeLength.get(edge);
    if (l === undefined) continue;
    xs.push(s);
    ys.push(l);
  }
  const rank = spearman(xs, ys);
  if (rank !== undefined) out["joint.proxy.rank"] = rank;
  return out;
}
