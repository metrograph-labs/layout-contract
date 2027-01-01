// The energy terms of the optimizer (`docs/OPTIMIZER.md`). A term is a plug-in: it reads the placed boxes and gives one number without a unit.
// It does not use Node, so the site can use it in a Web Worker.
import { boundsOf, EPS, grow, type LayoutBox, type LayoutInput, marginSides, type PairGap, type Point, type Port, type Rect, rectInRegion, type Region, regionRectArea, segmentsCross } from "@mark1russell7/layout-contract";

/** The top-left corners of the boxes, in the order of `EnergyProblem.boxes`. A move changes them in place. */
export interface Places {
  readonly x: Float64Array;
  readonly y: Float64Array;
}

/** One pull between two boxes, with indexes into `EnergyProblem.boxes`. */
export interface EnergyLink {
  readonly a: number;
  readonly b: number;
  readonly weight: number;
  /** The ports of the edge on `a` and on `b`, with the turn of the box. A link without one leaves the place to the router. */
  readonly portA?: Port;
  readonly portB?: Port;
}

/** The facts of a placed input that do not change in a run. Each term reads them one time. */
export interface EnergyProblem {
  /** The placed boxes, with the size after the turn. */
  readonly boxes: readonly LayoutBox[];
  /** The edges between two different placed boxes. Two edges of one pair stay two links. */
  readonly links: readonly EnergyLink[];
  /** The indexes into `links` for each box. */
  readonly incident: readonly (readonly number[])[];
  /** The length unit of the terms: the mean pitch of the boxes, with their margins and the gap. */
  readonly unit: number;
  /** The size of the container. */
  readonly size: { readonly w: number; readonly h: number };
  /** The top-left corner of the container. A container with a shape starts at the corner of the bounding box of the shape. */
  readonly corner: Point;
  /** The areas of the obstacles, at their places after the pack. */
  readonly obstacles: readonly Region[];
  /** The index of the `parent` of each box that is inside its parent at the start, or -1. A packer that does not read `parent` can put the two side by side. */
  readonly holder: readonly number[];
}

/**
 * This function gives a number for the boxes at their places. With `moved`, it gives only the parts that read a box of the list.
 * The difference of two calls with one list is the difference of the full numbers, when only the boxes of the list moved.
 */
export type EnergyRead = (places: Places, moved?: readonly number[]) => number;

/** A plug-in of the optimizer. */
export interface EnergyTerm {
  readonly id: string;
  /** This function reads the problem one time and gives the reader of the term. A lower number is better. */
  readonly prepare: (problem: EnergyProblem) => EnergyRead;
}

/** A term and its weight in the energy. */
export interface WeightedTerm {
  readonly term: EnergyTerm;
  readonly weight: number;
}

/** This function gives the port of a box with an id, or `undefined`. */
function portOf(box: LayoutBox, id: string | undefined): Port | undefined {
  return id === undefined ? undefined : box.ports?.find((p) => p.id === id);
}

/** This function tells if the rectangle `inner` is inside `outer`, with an error of `EPS`. */
export function rectInside(inner: Rect, outer: Rect): boolean {
  return rectInRegion({ kind: "rect", ...grow(outer, EPS) }, inner);
}

/** This function gives the indexes of the boxes that hold the box `i`, from its parent up. A loop of parents ends at its first box. */
export function holdersAbove(holder: readonly number[], i: number): number[] {
  const above: number[] = [];
  for (let j = holder[i]!; j !== -1 && j !== i && !above.includes(j); j = holder[j]!) above.push(j);
  return above;
}

/** This function gives the problem of a placed input. Each box must have a position. */
export function energyProblem(input: LayoutInput, size: { readonly w: number; readonly h: number }): EnergyProblem {
  const { boxes } = input;
  const index = new Map(boxes.map((b, i) => [b.id, i]));
  const links: EnergyLink[] = [];
  const incident: number[][] = boxes.map(() => []);
  for (const e of input.edges ?? []) {
    const a = index.get(e.source);
    const b = index.get(e.target);
    if (a === undefined || b === undefined || a === b) continue;
    incident[a]!.push(links.length);
    incident[b]!.push(links.length);
    const portA = portOf(boxes[a]!, e.sourcePort);
    const portB = portOf(boxes[b]!, e.targetPort);
    links.push({ a, b, weight: 1, ...(portA === undefined ? {} : { portA }), ...(portB === undefined ? {} : { portB }) });
  }
  let area = 0;
  const gap = input.gap ?? 0;
  for (const b of boxes) {
    const m = marginSides(b.margin);
    area += (b.w + m.left + m.right + gap) * (b.h + m.top + m.bottom + gap);
  }
  const rectOf = (b: LayoutBox): Rect => ({ x: b.x ?? 0, y: b.y ?? 0, w: b.w, h: b.h });
  const holder = boxes.map((b) => {
    const j = b.parent === undefined ? undefined : index.get(b.parent);
    return j !== undefined && boxes[j] !== b && rectInside(rectOf(b), rectOf(boxes[j]!)) ? j : -1;
  });
  const shape = input.container?.shape;
  const { x, y } = shape === undefined ? { x: 0, y: 0 } : boundsOf(shape);
  return { boxes, links, incident, unit: boxes.length === 0 ? 1 : Math.sqrt(area / boxes.length), size, corner: { x, y }, obstacles: (input.obstacles ?? []).map((o) => o.region), holder };
}

/** This function gives the places of the boxes of a problem. */
export function placesOf(problem: EnergyProblem): Places {
  return { x: Float64Array.from(problem.boxes, (b) => b.x ?? 0), y: Float64Array.from(problem.boxes, (b) => b.y ?? 0) };
}

/** This function gives the distance between the centers of two boxes. */
function centerDistance(boxes: readonly LayoutBox[], p: Places, a: number, b: number): number {
  return Math.hypot(p.x[a]! + boxes[a]!.w / 2 - p.x[b]! - boxes[b]!.w / 2, p.y[a]! + boxes[a]!.h / 2 - p.y[b]! - boxes[b]!.h / 2);
}

/** This function calls `see` for each pair of boxes, or for each pair with a moved box. Each pair comes one time, with the lower index first. */
function eachPair(n: number, moved: readonly number[] | undefined, see: (a: number, b: number) => void): void {
  if (moved === undefined) {
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) see(a, b);
    return;
  }
  const done = new Uint8Array(n);
  for (const i of moved) {
    done[i] = 1;
    for (let j = 0; j < n; j++) if (done[j] === 0) see(Math.min(i, j), Math.max(i, j));
  }
}

/** This function gives the indexes of the links that read a moved box, each one time. */
function linksOf(problem: EnergyProblem, moved: readonly number[]): readonly number[] {
  return moved.length === 1 ? problem.incident[moved[0]!]! : [...new Set(moved.flatMap((i) => problem.incident[i]!))];
}

/** This function gives the overlap area of two boxes with the corners `ax`, `ay` and `bx`, `by`. */
function sharedArea(a: LayoutBox, ax: number, ay: number, b: LayoutBox, bx: number, by: number): number {
  const w = Math.min(ax + a.w, bx + b.w) - Math.max(ax, bx);
  const h = Math.min(ay + a.h, by + b.h) - Math.max(ay, by);
  return w > 0 && h > 0 ? w * h : 0;
}

/** This function gives the count of steps from each box to each other box in the graph. A box that is not reached has -1. */
export function graphDistances(problem: Pick<EnergyProblem, "boxes" | "links" | "incident">): Int32Array[] {
  const { boxes, links, incident } = problem;
  return boxes.map((_, start) => {
    const at = new Int32Array(boxes.length).fill(-1);
    at[start] = 0;
    const queue = [start];
    for (const i of queue) {
      for (const k of incident[i]!) {
        const l = links[k]!;
        const j = l.a === i ? l.b : l.a;
        if (at[j] === -1) {
          at[j] = at[i]! + 1;
          queue.push(j);
        }
      }
    }
    return at;
  });
}

/**
 * The stress of the drawing: the distance of two boxes follows the count of steps between them in the graph.
 * The value is the mean of `(distance / (steps * unit) - 1)²` over the connected pairs. It is the usual weight `1 / steps²`.
 */
export const STRESS_TERM: EnergyTerm = {
  id: "stress",
  prepare: (problem) => {
    const { boxes, unit } = problem;
    const steps = graphDistances(problem);
    let pairs = 0;
    eachPair(boxes.length, undefined, (a, b) => {
      if (steps[a]![b]! > 0) pairs++;
    });
    return (p, moved) => {
      let sum = 0;
      eachPair(boxes.length, moved, (a, b) => {
        const d = steps[a]![b]!;
        if (d > 0) sum += (centerDistance(boxes, p, a, b) / (d * unit) - 1) ** 2;
      });
      return pairs === 0 ? 0 : sum / pairs;
    };
  },
};

/** The free space that the boxes keep: their margins, the gap, and the own distance of some pairs. */
export interface BoxSpace {
  readonly gap: number;
  readonly pairGaps?: readonly PairGap[];
}

/**
 * This function gives the reader of the overlap: the area that two boxes share, and the area that a box shares with an obstacle. It is a share of the area of all the boxes.
 *
 * - With `space`, each box has its margin and half of the gap around it. At an obstacle it has the full gap, as in the packer.
 * - A pair of `pairGaps` reads its own distance in place of the two margins and the gap. The first entry of a pair wins, as in the contract.
 * - A box and a box that holds it do not overlap.
 */
export function overlapRead(problem: EnergyProblem, space?: BoxSpace): EnergyRead {
  const { boxes, obstacles, holder } = problem;
  const n = boxes.length;
  const gap = space?.gap ?? 0;
  const sides = boxes.map((b) => marginSides(space === undefined ? undefined : b.margin));
  const solid = boxes.map((b, i) => ({ ...b, w: b.w + sides[i]!.left + sides[i]!.right + gap, h: b.h + sides[i]!.top + sides[i]!.bottom + gap }));
  const area = solid.reduce((s, b) => s + b.w * b.h, 0);
  const keyOf = (a: number, b: number): number => Math.min(a, b) * n + Math.max(a, b);
  const index = new Map(boxes.map((b, i) => [b.id, i]));
  /** The own distance of some pairs. The value -1 tells that one box holds the other. */
  const own = new Map<number, number>();
  for (const { a, b, gap: d } of space?.pairGaps ?? []) {
    const [i, j] = [index.get(a), index.get(b)];
    if (i !== undefined && j !== undefined && i !== j && !own.has(keyOf(i, j))) own.set(keyOf(i, j), d);
  }
  boxes.forEach((_, i) => holdersAbove(holder, i).forEach((j) => own.set(keyOf(i, j), -1)));
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const all = boxes.map((_, i) => i);
  return (p, moved) => {
    for (let i = 0; i < n; i++) {
      x[i] = p.x[i]! - sides[i]!.left - gap / 2;
      y[i] = p.y[i]! - sides[i]!.top - gap / 2;
    }
    let sum = 0;
    eachPair(n, moved, (a, b) => {
      const d = own.size === 0 ? undefined : own.get(keyOf(a, b));
      if (d === undefined) sum += sharedArea(solid[a]!, x[a]!, y[a]!, solid[b]!, x[b]!, y[b]!);
      else if (d >= 0) sum += sharedArea({ ...boxes[a]!, w: boxes[a]!.w + 2 * d, h: boxes[a]!.h + 2 * d }, p.x[a]! - d, p.y[a]! - d, boxes[b]!, p.x[b]!, p.y[b]!);
    });
    for (const region of obstacles) for (const i of moved ?? all) sum += regionRectArea(region, { x: x[i]! - gap / 2, y: y[i]! - gap / 2, w: solid[i]!.w + gap, h: solid[i]!.h + gap });
    return area === 0 ? 0 : sum / area;
  };
}

/** The overlap of the boxes with the other boxes and with the obstacles, as a share of the area of all the boxes. The optimizer also refuses more overlap than its start has. */
export const OVERLAP_TERM: EnergyTerm = { id: "overlap", prepare: (problem) => overlapRead(problem) };

/** The balance: the distance between the center of mass and the center of the container, as a share of half its diagonal. */
export const BALANCE_TERM: EnergyTerm = {
  id: "balance",
  prepare: ({ boxes, size, corner }) => {
    const mass = boxes.reduce((s, b) => s + b.w * b.h, 0);
    const half = Math.hypot(size.w, size.h) / 2;
    return (p) => {
      if (mass === 0 || half === 0) return 0;
      let x = 0;
      let y = 0;
      boxes.forEach((b, i) => {
        x += b.w * b.h * (p.x[i]! + b.w / 2);
        y += b.w * b.h * (p.y[i]! + b.h / 2);
      });
      return Math.hypot(x / mass - corner.x - size.w / 2, y / mass - corner.y - size.h / 2) / half;
    };
  },
};

/**
 * This function gives a term that pulls boxes together: the weighted mean distance between the two ends of each link, in length units.
 * `linksFor` gives the links of a problem, so a rule can add links that are not edges.
 */
export function pullTerm(id: string, linksFor: (problem: EnergyProblem) => readonly EnergyLink[]): EnergyTerm {
  return {
    id,
    prepare: (problem) => {
      const links = linksFor(problem);
      const total = links.reduce((s, l) => s + l.weight, 0);
      const at: number[][] = problem.boxes.map(() => []);
      links.forEach((l, k) => {
        at[l.a]!.push(k);
        at[l.b]!.push(k);
      });
      const all = links.map((_, k) => k);
      return (p, moved) => {
        let sum = 0;
        for (const k of moved === undefined ? all : new Set(moved.flatMap((i) => at[i]!))) {
          const l = links[k]!;
          sum += l.weight * centerDistance(problem.boxes, p, l.a, l.b);
        }
        return total === 0 ? 0 : sum / (total * problem.unit);
      };
    },
  };
}

/** The mean length of the edges between the centers of their boxes, in length units. */
export const LENGTH_TERM: EnergyTerm = pullTerm("length", (problem) => problem.links);

/** The crossings of the straight lines between the centers, for each edge. Two edges with a common box do not cross. */
export const CROSSINGS_TERM: EnergyTerm = {
  id: "crossings",
  prepare: (problem) => {
    const { boxes, links } = problem;
    return (p, moved) => {
      const at = (i: number): Point => ({ x: p.x[i]! + boxes[i]!.w / 2, y: p.y[i]! + boxes[i]!.h / 2 });
      const centers = boxes.map((_, i) => at(i));
      const chosen = moved === undefined ? links.map((_, k) => k) : linksOf(problem, moved);
      const seen = new Uint8Array(links.length);
      let count = 0;
      for (const k of chosen) {
        seen[k] = 1;
        const l = links[k]!;
        for (let m = 0; m < links.length; m++) {
          if (seen[m] === 1) continue;
          const o = links[m]!;
          if (l.a === o.a || l.a === o.b || l.b === o.a || l.b === o.b) continue;
          if (segmentsCross(centers[l.a]!, centers[l.b]!, centers[o.a]!, centers[o.b]!)) count++;
        }
      }
      return links.length === 0 ? 0 : count / links.length;
    };
  },
};

/**
 * This function gives the term of the move from a previous layout: the mean distance of each box from its old corner, in length units.
 * `previous` holds the old corners by box id. A box that is not in it does not count.
 */
export function moveTerm(previous: ReadonlyMap<string, Point>): EnergyTerm {
  return {
    id: "move",
    prepare: ({ boxes, unit }) => {
      const old = boxes.map((b) => previous.get(b.id));
      const count = old.filter((o) => o !== undefined).length;
      const all = boxes.map((_, i) => i);
      return (p, moved) => {
        let sum = 0;
        for (const i of moved ?? all) {
          const o = old[i];
          if (o !== undefined) sum += Math.hypot(p.x[i]! - o.x, p.y[i]! - o.y);
        }
        return count === 0 ? 0 : sum / (count * unit);
      };
    },
  };
}

/** The share of the orbits of the boxes that other boxes cover (`orbitIntrusion` of the contract). A box without `orbit` has none. */
export const ORBIT_TERM: EnergyTerm = {
  id: "orbit",
  prepare: ({ boxes }) => {
    const sides = boxes.map((b) => (b.orbit === undefined ? undefined : marginSides(b.orbit)));
    const area = boxes.reduce((s, b) => {
      const ring = grow({ x: 0, y: 0, w: b.w, h: b.h }, b.orbit);
      return s + ring.w * ring.h - b.w * b.h;
    }, 0);
    const covered = (p: Places, a: number, b: number): number => {
      const s = sides[a];
      if (s === undefined) return 0;
      const box = boxes[a]!;
      const other = boxes[b]!;
      const ring = { ...box, w: box.w + s.left + s.right, h: box.h + s.top + s.bottom };
      return sharedArea(ring, p.x[a]! - s.left, p.y[a]! - s.top, other, p.x[b]!, p.y[b]!) - sharedArea(box, p.x[a]!, p.y[a]!, other, p.x[b]!, p.y[b]!);
    };
    return (p, moved) => {
      if (area === 0) return 0;
      let sum = 0;
      eachPair(boxes.length, moved, (a, b) => {
        sum += covered(p, a, b) + covered(p, b, a);
      });
      return sum / area;
    };
  },
};

/**
 * The group force: the mean distance of a box from the mean center of its declared group, in length units. A group of one box does not count.
 * It is a second form of the rule "same group". The ghost edges join each pair of a group, and this term needs only one center.
 */
export const GROUP_TERM: EnergyTerm = {
  id: "group",
  prepare: ({ boxes, unit }) => {
    const sets = new Map<string, number[]>();
    boxes.forEach((b, i) => {
      if (b.group !== undefined) sets.set(b.group, [...(sets.get(b.group) ?? []), i]);
    });
    const groups = [...sets.values()].filter((g) => g.length > 1);
    const count = groups.reduce((s, g) => s + g.length, 0);
    return (p, moved) => {
      let sum = 0;
      for (const g of groups) {
        if (moved !== undefined && !moved.some((i) => g.includes(i))) continue;
        const centers = g.map((i) => ({ x: p.x[i]! + boxes[i]!.w / 2, y: p.y[i]! + boxes[i]!.h / 2 }));
        const x = centers.reduce((s, c) => s + c.x, 0) / g.length;
        const y = centers.reduce((s, c) => s + c.y, 0) / g.length;
        for (const c of centers) sum += Math.hypot(c.x - x, c.y - y);
      }
      return count === 0 ? 0 : sum / (count * unit);
    };
  },
};

/** The terms that need only the problem, by id. The term `move` needs a previous layout, so `moveTerm` makes it. */
export const ENERGY_TERMS: readonly EnergyTerm[] = Object.freeze([STRESS_TERM, OVERLAP_TERM, BALANCE_TERM, LENGTH_TERM, CROSSINGS_TERM, ORBIT_TERM, GROUP_TERM]);

/** The energy of one layout: the weighted sum, and the number of each term without its weight. */
export interface Energy {
  readonly total: number;
  readonly terms: Readonly<Record<string, number>>;
}
