// The measures of a finished drawing that take a mean, a median or a quantile. They are the entry `/drawing-measures`.
// The statistics come from `@mark1russell7/rigor-statistics`. The root entry does not import it, so a page that reads only the records does not load it.
import { mean as meanOf, median, quantile } from "@mark1russell7/rigor-statistics";
import { type Balance, BALANCE_SIDE_DEPTH, nearestGaps } from "./balance.ts";
import { type Rect, type Side, SIDES } from "@mark1russell7/layout-geometry/plane";
import { measureKey } from "./measure-registry.ts";
import { orbitIntrusion } from "./orbit.ts";
import { bundlePurity, type Drawing, groupSilhouette, neighborsKept, NODE_QUANTILE, type NodeReading, nodeReadings, type StructureMeasureId } from "./structure.ts";

/** This function gives the area of the overlap of two rectangles. */
function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * This function gives the balance of the placed boxes in the container: the evenness of the gaps and the place of the free space.
 * The boxes do not overlap, as in the output of a packer. The area of a box outside the container does not count.
 * `docs/BALANCE.md` gives the definitions and the reasons.
 */
export function balanceOf(boxes: readonly Rect[], container: Rect): Balance {
  const gaps = boxes.length < 2 ? [] : nearestGaps(boxes);
  const mean = gaps.length === 0 ? 0 : meanOf(gaps);
  // The gaps are the whole population of the layout. So the deviation is the root of the mean square, and not `sd` of `rigor-statistics`, which has the divisor n - 1.
  const sd = gaps.length === 0 ? 0 : Math.sqrt(meanOf(gaps.map((g) => (g - mean) ** 2)));
  const gapCv = mean > 0 ? sd / mean : 0;

  const area = container.w * container.h;
  const cx = container.x + container.w / 2;
  const cy = container.y + container.h / 2;
  let used = 0;
  let mx = 0;
  let my = 0;
  for (const b of boxes) {
    const x0 = Math.max(b.x, container.x);
    const y0 = Math.max(b.y, container.y);
    const x1 = Math.min(b.x + b.w, container.x + container.w);
    const y1 = Math.min(b.y + b.h, container.y + container.h);
    if (x1 <= x0 || y1 <= y0) continue;
    const a = (x1 - x0) * (y1 - y0);
    used += a;
    mx += a * (x0 + x1) / 2;
    my += a * (y0 + y1) / 2;
  }
  const free = area - used;
  const half = Math.hypot(container.w, container.h) / 2;
  let centroidOffset = 0;
  if (free > 0 && half > 0) {
    const fx = (area * cx - mx) / free;
    const fy = (area * cy - my) / free;
    centroidOffset = Math.min(1, Math.hypot(fx - cx, fy - cy) / half);
  }

  const dh = container.h * BALANCE_SIDE_DEPTH;
  const dw = container.w * BALANCE_SIDE_DEPTH;
  const strips: Record<Side, Rect> = {
    top: { x: container.x, y: container.y, w: container.w, h: dh },
    right: { x: container.x + container.w - dw, y: container.y, w: dw, h: container.h },
    bottom: { x: container.x, y: container.y + container.h - dh, w: container.w, h: dh },
    left: { x: container.x, y: container.y, w: dw, h: container.h },
  };
  const side = {} as Record<Side, number>;
  for (const s of SIDES) {
    const strip = strips[s];
    const stripArea = strip.w * strip.h;
    const filled = boxes.reduce((sum, b) => sum + overlapArea(b, strip), 0);
    side[s] = stripArea > 0 ? Math.min(1, Math.max(0, 1 - filled / stripArea)) : 0;
  }
  const values = SIDES.map((s) => side[s]);
  return { gapCv, gapMean: mean, centroidOffset, side, sideRange: Math.max(...values) - Math.min(...values) };
}

/** This function gives the median gap between a box and its nearest box, as a scale for an orbit. Fewer than 2 boxes give 0. */
export function medianGap(boxes: readonly Rect[]): number {
  return boxes.length < 2 ? 0 : median(nearestGaps(boxes));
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
