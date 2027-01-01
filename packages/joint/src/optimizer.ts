// One optimizer with pluggable energy terms, starts and moves (`docs/OPTIMIZER.md`). It improves the layout of a packer and never breaks a hard rule of the start.
// It does not use Node, so the site can use it in a Web Worker. The runner of the bench uses it, so this file imports no part of the runner.
import { applyPack, countOutside, EPS, grow, type LayoutContainer, type LayoutInput, marginSides, packHard, type PackOutput, type Point, randomInt, type Rect, stepRandom } from "@mark1russell7/layout-contract";
import { median } from "@mark1russell7/rigor-statistics";
import { CROSSINGS_TERM, type Energy, energyProblem, type EnergyProblem, holdersAbove, LENGTH_TERM, OVERLAP_TERM, overlapRead, type Places, placesOf, rectInside, STRESS_TERM, type WeightedTerm } from "./energy.ts";

/** One try of a move: the boxes that move, by index, and their new corners. */
export interface MoveTry {
  readonly items: readonly number[];
  readonly to: readonly Point[];
}

/** A plug-in that gives the next try from the places. It gives `undefined` when it has no try. It does not change the places. */
export interface EnergyMove {
  readonly id: string;
  readonly prepare: (problem: EnergyProblem, input: LayoutInput) => (places: Places, random: () => number, step: number) => MoveTry | undefined;
}

/** This function gives the corner of the box `i` when its center is `c`. */
const cornerAt = (problem: EnergyProblem, i: number, c: Point): Point => ({ x: c.x - problem.boxes[i]!.w / 2, y: c.y - problem.boxes[i]!.h / 2 });

/** The move `swap`: two boxes change their places. The corners change, so two boxes of one size always fit. */
export const SWAP_MOVE: EnergyMove = {
  id: "swap",
  prepare: ({ boxes }) => (p, random) => {
    if (boxes.length < 2) return undefined;
    const a = randomInt(random, 0, boxes.length - 1);
    const other = randomInt(random, 0, boxes.length - 2);
    const b = other >= a ? other + 1 : other;
    return { items: [a, b], to: [{ x: p.x[b]!, y: p.y[b]! }, { x: p.x[a]!, y: p.y[a]! }] };
  },
};

/** The move `shift`: a box goes a part of the way to the mean center of its graph neighbours. The part goes from 1 down to 1/16, because the whole way often ends on another box. */
export const SHIFT_MOVE: EnergyMove = {
  id: "shift",
  prepare: (problem) => (p, random) => {
    const { boxes, links, incident } = problem;
    if (links.length === 0) return undefined;
    const i = randomInt(random, 0, boxes.length - 1);
    const part = 1 / 2 ** randomInt(random, 0, 4);
    const near = incident[i]!;
    if (near.length === 0) return undefined;
    let x = 0;
    let y = 0;
    for (const k of near) {
      const l = links[k]!;
      const j = l.a === i ? l.b : l.a;
      x += p.x[j]! + boxes[j]!.w / 2;
      y += p.y[j]! + boxes[j]!.h / 2;
    }
    const to = cornerAt(problem, i, { x: x / near.length, y: y / near.length });
    return { items: [i], to: [{ x: p.x[i]! + (to.x - p.x[i]!) * part, y: p.y[i]! + (to.y - p.y[i]!) * part }] };
  },
};

/** The move `nudge`: a box moves by a random step on one axis or on two. The largest step gets smaller during the run, from 2 units to 0. */
export const NUDGE_MOVE: EnergyMove = {
  id: "nudge",
  prepare: ({ boxes, unit }) => (p, random, step) => {
    if (boxes.length === 0) return undefined;
    const i = randomInt(random, 0, boxes.length - 1);
    const axes = randomInt(random, 0, 2);
    const reach = 2 * unit * (1 - step);
    const dx = axes === 1 ? 0 : (random() * 2 - 1) * reach;
    const dy = axes === 0 ? 0 : (random() * 2 - 1) * reach;
    return { items: [i], to: [{ x: p.x[i]! + dx, y: p.y[i]! + dy }] };
  },
};

/** The moves without a strategy. They cost less than a pack. */
export const LOCAL_MOVES: readonly EnergyMove[] = Object.freeze([SWAP_MOVE, SHIFT_MOVE, NUDGE_MOVE]);

/** The default energy: short edges with few crossings, the graph distances as a weak wish, and no overlap. */
export const DEFAULT_ENERGY: readonly WeightedTerm[] = Object.freeze([
  { term: LENGTH_TERM, weight: 1 },
  { term: CROSSINGS_TERM, weight: 0.5 },
  { term: STRESS_TERM, weight: 0.25 },
  { term: OVERLAP_TERM, weight: 10 },
]);

/** The options of `optimizePack`. */
export interface OptimizeOptions {
  readonly terms?: readonly WeightedTerm[];
  readonly moves?: readonly EnergyMove[];
  /** The count of tries. The default is 200 for each box, from 1000 to 20000. */
  readonly steps?: number;
  /** The seed of the tries. The default is the seed of the input. */
  readonly seed?: number;
}

/** The count of the tries of one move, and of the tries that the optimizer took. */
export interface MoveCount {
  readonly tried: number;
  readonly taken: number;
}

/** The result of `optimizePack`. */
export interface Optimized {
  readonly output: PackOutput;
  readonly start: Energy;
  readonly end: Energy;
  readonly moves: Readonly<Record<string, MoveCount>>;
}

/** The share of the first temperature at the end of a run. */
const LAST_HEAT = 0.001;

/** The error of a sum of overlap areas, as a share of the area of the boxes. */
const AREA_NOISE = 1e-9;

/**
 * This function gives the check of a new place: the box `i` with its margin is inside the container of the start.
 *
 * - The frame is the size of the start, from the corner of the container, made smaller by the inset.
 * - A container with a shape also uses `countOutside` of the contract. Thus a fixed size reads the shape, and a free side reads only the frame, as in the packer.
 */
function insideOf({ boxes, size, corner }: EnergyProblem, container: LayoutContainer): (i: number, to: Point) => boolean {
  const sides = boxes.map((b) => marginSides(b.margin));
  const inset = container.inset ?? 0;
  return (i, to) => {
    const b = boxes[i]!;
    const m = sides[i]!;
    const framed = to.x - m.left >= corner.x + inset && to.y - m.top >= corner.y + inset && to.x + b.w + m.right <= corner.x + size.w - inset && to.y + b.h + m.bottom <= corner.y + size.h - inset;
    return framed && (container.shape === undefined || countOutside({ schema: "layout-input/1", id: "place", container, boxes: [{ ...b, x: to.x, y: to.y }] }, EPS) === 0);
  };
}

/** The boxes in boxes of a run: a move of a box carries the boxes that it holds. */
interface Nest {
  /** This function adds the carried boxes to a try. A carried box keeps its place in the nearest moved box that holds it. */
  readonly carry: (t: MoveTry, places: Places) => MoveTry;
  /** This function tells if each moved box is still in its holder, and each box that it holds is still in it. */
  readonly kept: (items: readonly number[], places: Places) => boolean;
}

/** This function gives the nest of a problem, or `undefined` when no box holds a box. A held box keeps its margin to the border of its holder when it has it at the start. */
function nestOf({ boxes, holder }: EnergyProblem, start: Places): Nest | undefined {
  if (holder.every((j) => j === -1)) return undefined;
  const above = boxes.map((_, i) => holdersAbove(holder, i));
  const rectAt = (i: number, p: Places): Rect => ({ x: p.x[i]!, y: p.y[i]!, w: boxes[i]!.w, h: boxes[i]!.h });
  const margins = boxes.map((b, i) => (holder[i] !== -1 && rectInside(grow(rectAt(i, start), b.margin), rectAt(holder[i]!, start)) ? b.margin : undefined));
  return {
    carry: (t, p) => {
      const to = new Map(t.items.map((i, k) => [i, t.to[k]!]));
      const items = [...t.items];
      const corners = [...t.to];
      boxes.forEach((_, i) => {
        const by = to.has(i) ? undefined : above[i]!.find((j) => to.has(j));
        if (by === undefined) return;
        items.push(i);
        corners.push({ x: p.x[i]! + to.get(by)!.x - p.x[by]!, y: p.y[i]! + to.get(by)!.y - p.y[by]! });
      });
      return { items, to: corners };
    },
    kept: (items, p) => {
      const moved = new Set(items);
      return boxes.every((_, i) => holder[i] === -1 || !(moved.has(i) || moved.has(holder[i]!)) || rectInside(grow(rectAt(i, p), margins[i]), rectAt(holder[i]!, p)));
    },
  };
}

/**
 * This function improves the layout of a packer by simulated annealing over the energy. The same input, start and options give the same output.
 *
 * - A box stays in the container of the start, with its margin. A container with a fixed size and a shape keeps the box in the shape.
 * - A locked box and a box with an anchor stay at their places. The size of the container does not change, so an anchor has one place.
 * - No try can give more overlap than the layout before it, with the margins, the gap, the `pairGaps` and the obstacles. Thus a start without an overlap stays without one.
 * - A box that is in its `parent` at the start stays in it, and it moves with it.
 * - The result is the layout with the lowest energy of the run, so its energy is at most the energy of the start.
 * - At the end, `packHard` of the contract counts the hard breaks. A layout with more breaks than the start does not come back.
 */
export function optimizePack(input: LayoutInput, start: PackOutput, options: OptimizeOptions = {}): Optimized {
  const applied = applyPack(input, start);
  const placedIds = new Set(start.placements.map((p) => p.id));
  const placed: LayoutInput = { ...applied, boxes: applied.boxes.filter((b) => placedIds.has(b.id) && b.x !== undefined && b.y !== undefined) };
  const problem = energyProblem(placed, start.size);
  const weighted = options.terms ?? DEFAULT_ENERGY;
  if (new Set(weighted.map((t) => t.term.id)).size !== weighted.length) throw new RangeError("Two terms of the energy have the same id.");
  if (weighted.some((t) => !(t.weight >= 0 && Number.isFinite(t.weight)))) throw new RangeError("A weight of the energy is not a finite number of 0 or more.");
  const reads = weighted.map(({ term, weight }) => ({ id: term.id, weight, read: term.prepare(problem) }));
  const places = placesOf(problem);
  const energyOf = (): Energy => {
    const terms = Object.fromEntries(reads.map((r) => [r.id, r.read(places)]));
    return { total: reads.reduce((s, r) => s + r.weight * terms[r.id]!, 0), terms };
  };
  const first = energyOf();
  const n = problem.boxes.length;
  const moves = options.moves ?? LOCAL_MOVES;
  const counts = new Map(moves.map((m) => [m.id, { tried: 0, taken: 0 }]));
  if (n < 2 || moves.length === 0) return { output: start, start: first, end: first, moves: Object.fromEntries(counts) };

  const steps = options.steps ?? Math.min(20_000, Math.max(1000, 200 * n));
  const random = stepRandom(options.seed ?? input.seed ?? 0, "optimize");
  const nexts = moves.map((m) => ({ id: m.id, next: m.prepare(problem, placed) }));
  const overlap = overlapRead(problem, { gap: input.gap ?? 0, ...(input.pairGaps === undefined ? {} : { pairGaps: input.pairGaps }) });
  const inside = insideOf(problem, placed.container!);
  const nest = nestOf(problem, places);
  const fixed = problem.boxes.map((b) => b.locked === true || b.anchor !== undefined);
  const partOf = (items: readonly number[]): number => reads.reduce((s, r) => (r.weight === 0 ? s : s + r.weight * r.read(places, items)), 0);
  /** This function puts the boxes at their new corners and gives the change of the energy. A try that breaks a rule gives `undefined`, and the boxes stay. */
  const apply = (asked: MoveTry): { readonly delta: number; readonly undo: () => void } | undefined => {
    const t = nest === undefined ? asked : nest.carry(asked, places);
    const changed = t.items.flatMap((i, k) => (places.x[i] === t.to[k]!.x && places.y[i] === t.to[k]!.y ? [] : [{ i, to: t.to[k]! }]));
    if (changed.length === 0 || changed.some(({ i, to }) => fixed[i]! || !inside(i, to))) return undefined;
    const items = changed.map((c) => c.i);
    const old = items.map((i) => ({ x: places.x[i]!, y: places.y[i]! }));
    const undo = (): void =>
      items.forEach((i, k) => {
        places.x[i] = old[k]!.x;
        places.y[i] = old[k]!.y;
      });
    const overlapBefore = overlap(places, items);
    const before = partOf(items);
    for (const { i, to } of changed) {
      places.x[i] = to.x;
      places.y[i] = to.y;
    }
    if ((nest !== undefined && !nest.kept(items, places)) || overlap(places, items) > overlapBefore + AREA_NOISE) {
      undo();
      return undefined;
    }
    return { delta: partOf(items) - before, undo };
  };

  // The first heat is the median size of the energy change of some tries from the start.
  const sizes: number[] = [];
  for (let k = 0; k < 20 * moves.length; k++) {
    const t = nexts[k % nexts.length]!.next(places, random, 0);
    const done = t === undefined ? undefined : apply(t);
    if (done === undefined) continue;
    done.undo();
    if (done.delta !== 0) sizes.push(Math.abs(done.delta));
  }
  const heat = sizes.length === 0 ? 0 : median(sizes);
  let energy = first.total;
  let best = energy;
  let bestPlaces = { x: places.x.slice(), y: places.y.slice() };
  for (let k = 0; k < steps; k++) {
    const at = k / steps;
    const move = nexts[randomInt(random, 0, nexts.length - 1)]!;
    const count = counts.get(move.id)!;
    count.tried++;
    const t = move.next(places, random, at);
    const done = t === undefined ? undefined : apply(t);
    if (done === undefined) continue;
    const warmth = heat * LAST_HEAT ** at;
    if (done.delta <= 0 || (warmth > 0 && random() < Math.exp(-done.delta / warmth))) {
      energy += done.delta;
      count.taken++;
      if (energy < best) {
        best = energy;
        bestPlaces = { x: places.x.slice(), y: places.y.slice() };
      }
    } else {
      done.undo();
    }
  }
  places.x.set(bestPlaces.x);
  places.y.set(bestPlaces.y);
  const end = energyOf();
  const index = new Map(problem.boxes.map((b, i) => [b.id, i]));
  const output: PackOutput = {
    ...start,
    placements: start.placements.map((p) => {
      const i = index.get(p.id);
      return i === undefined ? p : { ...p, x: places.x[i]!, y: places.y[i]! };
    }),
    trace: [...(start.trace ?? []), { id: "optimize", measures: { "optimize.steps": steps, "optimize.start": first.total, "optimize.end": end.total } }],
  };
  const breaks = (o: PackOutput): number => Object.values(packHard(input, o)).reduce((s, v) => s + v, 0);
  if (!(end.total < first.total) || breaks(output) > breaks(start)) return { output: start, start: first, end: first, moves: Object.fromEntries(counts) };
  return { output, start: first, end, moves: Object.fromEntries(counts) };
}
