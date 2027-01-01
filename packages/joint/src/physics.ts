// Node layout by physics as a joint step (`docs/CO-OPTIMIZATION.md`). The placement follows the edges and not only the free space.
// A method gives targets for the box centers. `physicsLayout` fits them into the frame of a packed start and removes the overlaps with the strategy `force` of `packing`.
// It does not use Node, so the site can use it in a Web Worker.
import { applyPack, EPS, type LayoutBox, type LayoutInput, marginSides, packHard, type PackOutput, type Point, procrustesOf } from "@mark1russell7/layout-contract";
import { packWith } from "@mark1russell7/packing";
import { mean } from "@mark1russell7/rigor-statistics";
import { type EnergyProblem, energyProblem, graphDistances, moveTerm, OVERLAP_TERM } from "./energy.ts";
import { LOCAL_MOVES, optimizePack } from "./optimizer.ts";
import { plainMiss } from "./plain-input.ts";
import { type PackEntry, packEntry, packInputOf, readsLinks } from "./runner.ts";
import { changePair } from "./stability.ts";

/** The centers of the boxes, in the order of `EnergyProblem.boxes`. */
export interface Centers {
  readonly x: Float64Array;
  readonly y: Float64Array;
}

/** The parts of a problem that a method reads. The springs of a link have the length `unit`. */
export type PhysicsProblem = Pick<EnergyProblem, "boxes" | "links" | "incident" | "unit">;

/** One physical method. It moves the centers in place. A box with `held` true does not move. */
export interface PhysicsMethod {
  readonly id: string;
  /** What the method does, in one sentence. */
  readonly does: string;
  readonly run: (problem: PhysicsProblem, at: Centers, held: readonly boolean[]) => void;
}

/** The wanted distance of each pair of boxes: the count of the steps in the graph times the unit. Two boxes with no way between them get one step more than the longest way. */
function wantedDistances(problem: PhysicsProblem): readonly Float64Array[] {
  const steps = graphDistances(problem);
  const far = steps.reduce((m, row) => row.reduce((a, b) => Math.max(a, b), m), 0) + 1;
  return steps.map((row) => Float64Array.from(row, (d) => (d < 0 ? far : d) * problem.unit));
}

/** The unit vector from the box `j` to the box `i`, and their distance. Two centers at one point get the direction of their indexes, so the result does not change between runs. */
function away(at: Centers, i: number, j: number): readonly [ux: number, uy: number, length: number] {
  const dx = at.x[i]! - at.x[j]!;
  const dy = at.y[i]! - at.y[j]!;
  const length = Math.hypot(dx, dy);
  if (length > EPS) return [dx / length, dy / length, length];
  const turn = (i - j) * 2.399963229728653;
  return [Math.cos(turn), Math.sin(turn), 0];
}

/**
 * This function does `sweeps` sweeps of stress majorization with the weight `1 / distance²` (Gansner, Koren and North 2004).
 * Each box moves to the weighted mean of the places that the other boxes want for it. A sweep does not make the stress larger.
 */
function majorize(wanted: readonly Float64Array[], at: Centers, held: readonly boolean[], sweeps: number, after?: () => void): void {
  const n = at.x.length;
  for (let s = 0; s < sweeps; s++) {
    for (let i = 0; i < n; i++) {
      if (held[i] === true) continue;
      let x = 0;
      let y = 0;
      let weight = 0;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const d = wanted[i]![j]!;
        const w = 1 / (d * d);
        const [ux, uy] = away(at, i, j);
        x += w * (at.x[j]! + d * ux);
        y += w * (at.y[j]! + d * uy);
        weight += w;
      }
      if (weight === 0) continue;
      at.x[i] = x / weight;
      at.y[i] = y / weight;
    }
    after?.();
  }
}

/** The sweeps of `stress` and of `constrained`. */
const STRESS_SWEEPS = 60;

/** Stress majorization: the distance of two boxes follows the count of the steps between them. */
export const STRESS_METHOD: PhysicsMethod = {
  id: "stress",
  does: "It makes the distance of two boxes follow the count of the steps between them, by majorization.",
  run: (problem, at, held) => majorize(wantedDistances(problem), at, held, STRESS_SWEEPS),
};

/** This function pushes each pair of boxes with an overlap apart, on the axis with the smaller overlap. A held box does not move, so its partner gets the full push. */
function pushApart(boxes: PhysicsProblem["boxes"], at: Centers, held: readonly boolean[]): void {
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const free = (held[i] === true ? 0 : 1) + (held[j] === true ? 0 : 1);
      const ox = (boxes[i]!.w + boxes[j]!.w) / 2 - Math.abs(at.x[i]! - at.x[j]!);
      const oy = (boxes[i]!.h + boxes[j]!.h) / 2 - Math.abs(at.y[i]! - at.y[j]!);
      if (free === 0 || ox <= 0 || oy <= 0) continue;
      const line = ox <= oy ? at.x : at.y;
      const push = (Math.min(ox, oy) / free) * (line[i]! < line[j]! ? -1 : 1);
      if (held[i] !== true) line[i] = line[i]! + push;
      if (held[j] !== true) line[j] = line[j]! - push;
    }
  }
}

/** Stress with no overlap: a step of the majorization, then a projection that pushes the overlaps apart (after IPSep-CoLa, Dwyer, Koren and Marriott 2006). */
export const CONSTRAINED_METHOD: PhysicsMethod = {
  id: "constrained",
  does: "It is `stress`, and after each sweep it pushes the boxes with an overlap apart.",
  run: (problem, at, held) => majorize(wantedDistances(problem), at, held, STRESS_SWEEPS, () => pushApart(problem.boxes, at, held)),
};

/** The Newton steps of one box, and the moves for each box, of `kamada-kawai`. */
const KK_STEPS = 5;
const KK_MOVES = 20;

/**
 * Kamada and Kawai 1989: a spring for each pair with the length of its graph distance and the strength `1 / distance²`.
 * The box with the largest force moves to the rest of its springs by Newton steps, until all the forces are small.
 */
export const KAMADA_KAWAI_METHOD: PhysicsMethod = {
  id: "kamada-kawai",
  does: "It moves the box with the largest spring force to its rest, one box at a time.",
  run: (problem, at, held) => {
    const wanted = wantedDistances(problem);
    const n = at.x.length;
    const pull = (i: number, j: number): readonly [number, number] => {
      const [ux, uy, length] = away(at, i, j);
      const d = wanted[i]![j]!;
      return [((length - d) * ux) / (d * d), ((length - d) * uy) / (d * d)];
    };
    const gx = new Float64Array(n);
    const gy = new Float64Array(n);
    const force = (i: number): void => {
      gx[i] = 0;
      gy[i] = 0;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const [x, y] = pull(i, j);
        gx[i] = gx[i]! + x;
        gy[i] = gy[i]! + y;
      }
    };
    for (let i = 0; i < n; i++) force(i);
    const small = 1e-4 / problem.unit;
    for (let move = 0; move < KK_MOVES * n; move++) {
      let m = -1;
      for (let i = 0; i < n; i++) if (held[i] !== true && (m < 0 || Math.hypot(gx[i]!, gy[i]!) > Math.hypot(gx[m]!, gy[m]!))) m = i;
      if (m < 0 || Math.hypot(gx[m]!, gy[m]!) <= small) return;
      for (let j = 0; j < n; j++) {
        if (j === m) continue;
        const [x, y] = pull(j, m);
        gx[j] = gx[j]! - x;
        gy[j] = gy[j]! - y;
      }
      for (let s = 0; s < KK_STEPS && Math.hypot(gx[m]!, gy[m]!) > small; s++) {
        let [xx, xy, yy, total] = [0, 0, 0, 0];
        for (let j = 0; j < n; j++) {
          if (j === m) continue;
          const [ux, uy, length] = away(at, m, j);
          const d = wanted[m]![j]!;
          const bend = length > EPS ? d / length : 0;
          xx += (1 - bend * uy * uy) / (d * d);
          yy += (1 - bend * ux * ux) / (d * d);
          xy += (bend * ux * uy) / (d * d);
          total += 1 / (d * d);
        }
        const det = xx * yy - xy * xy;
        // The Newton step goes up when the matrix is not positive definite. The step of the majorization then replaces it.
        const good = det > 1e-12 * total * total && xx > 0;
        at.x[m] = at.x[m]! - (good ? (yy * gx[m]! - xy * gy[m]!) / det : gx[m]! / total);
        at.y[m] = at.y[m]! - (good ? (xx * gy[m]! - xy * gx[m]!) / det : gy[m]! / total);
        force(m);
      }
      for (let j = 0; j < n; j++) {
        if (j === m) continue;
        const [x, y] = pull(j, m);
        gx[j] = gx[j]! + x;
        gy[j] = gy[j]! + y;
      }
    }
  },
};

/** The steps of `spring-electrical` and of `forceatlas2`. */
const FORCE_STEPS = 150;

/** The forces on the boxes of one step. */
interface Forces {
  readonly x: Float64Array;
  readonly y: Float64Array;
}

/** This function adds the force `size` to the box `i`, along the unit vector `(ux, uy)`, and its opposite to the box `j`. */
function addPair(f: Forces, i: number, j: number, ux: number, uy: number, size: number): void {
  f.x[i] = f.x[i]! + ux * size;
  f.y[i] = f.y[i]! + uy * size;
  f.x[j] = f.x[j]! - ux * size;
  f.y[j] = f.y[j]! - uy * size;
}

/** This function does the steps of Fruchterman and Reingold 1991 from the heat `heat`. The heat is the longest step, and it goes down to 0. */
function springSteps(problem: PhysicsProblem, at: Centers, held: readonly boolean[], steps: number, heat: number): void {
  const n = at.x.length;
  const k = problem.unit;
  for (let s = 0; s < steps; s++) {
    const f: Forces = { x: new Float64Array(n), y: new Float64Array(n) };
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const [ux, uy, length] = away(at, i, j);
        addPair(f, i, j, ux, uy, (k * k) / Math.max(length, k / 100));
      }
    for (const l of problem.links) {
      const [ux, uy, length] = away(at, l.a, l.b);
      addPair(f, l.a, l.b, ux, uy, (-l.weight * length * length) / k);
    }
    const reach = heat * (1 - s / steps);
    for (let i = 0; i < n; i++) {
      const size = Math.hypot(f.x[i]!, f.y[i]!);
      if (held[i] === true || size <= EPS) continue;
      const step = Math.min(size, reach) / size;
      at.x[i] = at.x[i]! + f.x[i]! * step;
      at.y[i] = at.y[i]! + f.y[i]! * step;
    }
  }
}

/** The spring-electrical method: each pair repels, and each edge pulls. */
export const SPRING_METHOD: PhysicsMethod = {
  id: "spring-electrical",
  does: "It makes each pair of boxes repel and each edge pull, with steps that get shorter.",
  run: (problem, at, held) => springSteps(problem, at, held, FORCE_STEPS, problem.unit * Math.sqrt(at.x.length) * 0.1),
};

/** The gravity of `forceatlas2`. Without it, the parts of a graph with no way between them go apart without an end. */
const GRAVITY = 1;

/**
 * ForceAtlas2 (Jacomy, Venturini, Heymann and Bastian 2014): the repulsion of a pair grows with the edges of its two boxes, and the pull of an edge is linear.
 * Each box has its own speed. A box that swings between two directions gets a lower speed.
 */
export const FORCE_ATLAS_METHOD: PhysicsMethod = {
  id: "forceatlas2",
  does: "It makes a box with many edges repel more, and it slows a box that swings.",
  run: (problem, at, held) => {
    const n = at.x.length;
    const mass = problem.incident.map((e) => e.length + 1);
    const scale = problem.unit * problem.unit;
    let old: Forces = { x: new Float64Array(n), y: new Float64Array(n) };
    let speed = 1;
    for (let s = 0; s < FORCE_STEPS; s++) {
      const f: Forces = { x: new Float64Array(n), y: new Float64Array(n) };
      let cx = 0;
      let cy = 0;
      for (let i = 0; i < n; i++) {
        cx += at.x[i]! / n;
        cy += at.y[i]! / n;
      }
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const [ux, uy, length] = away(at, i, j);
          addPair(f, i, j, ux, uy, (scale * mass[i]! * mass[j]!) / Math.max(length, problem.unit / 100) / problem.unit);
        }
        const [dx, dy] = [cx - at.x[i]!, cy - at.y[i]!];
        const length = Math.hypot(dx, dy);
        if (length > EPS) {
          f.x[i] = f.x[i]! + (GRAVITY * problem.unit * mass[i]! * dx) / length;
          f.y[i] = f.y[i]! + (GRAVITY * problem.unit * mass[i]! * dy) / length;
        }
      }
      for (const l of problem.links) {
        const [ux, uy, length] = away(at, l.a, l.b);
        addPair(f, l.a, l.b, ux, uy, -l.weight * length);
      }
      let swings = 0;
      let traction = 0;
      const swing = Float64Array.from({ length: n }, (_, i) => Math.hypot(f.x[i]! - old.x[i]!, f.y[i]! - old.y[i]!));
      for (let i = 0; i < n; i++) {
        swings += mass[i]! * swing[i]!;
        traction += (mass[i]! * Math.hypot(f.x[i]! + old.x[i]!, f.y[i]! + old.y[i]!)) / 2;
      }
      speed = Math.min(swings > 0 ? traction / swings : speed, speed * 1.5);
      for (let i = 0; i < n; i++) {
        const size = Math.hypot(f.x[i]!, f.y[i]!);
        if (held[i] === true || size <= EPS) continue;
        // The step is at most one unit for each box, so a first step from a dense start does not throw a box away.
        const step = Math.min((0.1 * speed) / (1 + speed * Math.sqrt(swing[i]! / problem.unit)), problem.unit / size);
        at.x[i] = at.x[i]! + f.x[i]! * step;
        at.y[i] = at.y[i]! + f.y[i]! * step;
      }
      old = f;
    }
  },
};

/** The count of the boxes that `multilevel` lays out without a coarser graph. */
const COARSEST = 8;

/** This function joins pairs of linked boxes, the heaviest link first. It gives the group of each box, and the count of the groups. A held box stays alone. */
function matching(problem: PhysicsProblem, held: readonly boolean[]): { readonly group: Int32Array; readonly count: number } {
  const n = problem.boxes.length;
  const group = new Int32Array(n).fill(-1);
  let count = 0;
  const order = problem.links.map((_, k) => k).sort((a, b) => problem.links[b]!.weight - problem.links[a]!.weight || a - b);
  for (const k of order) {
    const { a, b } = problem.links[k]!;
    if (group[a] !== -1 || group[b] !== -1 || held[a] === true || held[b] === true) continue;
    group[a] = count;
    group[b] = count++;
  }
  for (let i = 0; i < n; i++) if (group[i] === -1) group[i] = count++;
  return { group, count };
}

/** This function lays out the groups of a problem first, then puts each box at its group and does spring steps. */
function multilevel(problem: PhysicsProblem, at: Centers, held: readonly boolean[]): void {
  const n = at.x.length;
  const { group, count } = matching(problem, held);
  // Each level needs a graph with one tenth fewer boxes. A graph without links between free boxes does not get smaller.
  if (n <= COARSEST || count > 0.9 * n) {
    STRESS_METHOD.run(problem, at, held);
    return;
  }
  const size = new Float64Array(count);
  const center: Centers = { x: new Float64Array(count), y: new Float64Array(count) };
  const groupHeld = Array.from({ length: count }, () => false);
  for (let i = 0; i < n; i++) size[group[i]!] = size[group[i]!]! + 1;
  for (let i = 0; i < n; i++) {
    const g = group[i]!;
    center.x[g] = center.x[g]! + at.x[i]! / size[g]!;
    center.y[g] = center.y[g]! + at.y[i]! / size[g]!;
    if (held[i] === true) groupHeld[g] = true;
  }
  const joined = new Map<string, { a: number; b: number; weight: number }>();
  for (const l of problem.links) {
    const [a, b] = [Math.min(group[l.a]!, group[l.b]!), Math.max(group[l.a]!, group[l.b]!)];
    if (a === b) continue;
    const key = `${a} ${b}`;
    const found = joined.get(key);
    if (found === undefined) joined.set(key, { a, b, weight: l.weight });
    else found.weight += l.weight;
  }
  const links = [...joined.values()];
  const incident: number[][] = Array.from({ length: count }, () => []);
  links.forEach((l, k) => {
    incident[l.a]!.push(k);
    incident[l.b]!.push(k);
  });
  // A group of two boxes needs the area of two, so the unit of the next graph grows with the mean group.
  const boxes = Array.from({ length: count }, (_, g) => problem.boxes[group.indexOf(g)]!);
  multilevel({ boxes, links, incident, unit: problem.unit * Math.sqrt(n / count) }, center, groupHeld);
  const old: Centers = { x: at.x.slice(), y: at.y.slice() };
  for (let i = 0; i < n; i++) {
    if (held[i] === true) continue;
    const g = group[i]!;
    // Two boxes of one group start a quarter of a unit apart, on the line of their old places.
    const [ux, uy] = size[g]! > 1 ? away(old, i, group.indexOf(g) === i ? group.indexOf(g, i + 1) : group.indexOf(g)) : [0, 0];
    at.x[i] = center.x[g]! + (ux * problem.unit) / 4;
    at.y[i] = center.y[g]! + (uy * problem.unit) / 4;
  }
  springSteps(problem, at, held, 50, problem.unit / 2);
}

/** The multilevel method: it joins linked boxes, lays out the small graph, and opens the groups again (after Walshaw 2003 and Hu 2005). */
export const MULTILEVEL_METHOD: PhysicsMethod = {
  id: "multilevel",
  does: "It joins linked boxes to a small graph, lays that graph out, and opens the groups again with spring steps.",
  run: multilevel,
};

/** The physical methods, in the order of the read. */
export const PHYSICS_METHODS: readonly PhysicsMethod[] = Object.freeze([STRESS_METHOD, CONSTRAINED_METHOD, KAMADA_KAWAI_METHOD, SPRING_METHOD, FORCE_ATLAS_METHOD, MULTILEVEL_METHOD]);

/** The steps of the power iteration of `spectralStart`. */
const POWER_STEPS = 100;

/**
 * This function gives the spectral start: the two strongest axes of the squared graph distances (classical scaling, Torgerson 1952).
 * It reads only the graph, so two runs and two packers give the same start.
 */
export function spectralStart(problem: PhysicsProblem): Centers {
  const n = problem.boxes.length;
  const wanted = wantedDistances(problem);
  const square = wanted.map((row) => row.map((d) => d * d));
  const means = square.map((row) => mean([...row]));
  const all = mean(means);
  const centered = square.map((row, i) => row.map((v, j) => (means[i]! + means[j]! - v - all) / 2));
  const axes: Float64Array[] = [];
  for (const axis of [1, 2]) {
    let v = Float64Array.from({ length: n }, (_, i) => Math.cos((i + 1) * axis * 2.399963229728653));
    let value = 0;
    for (let s = 0; s < POWER_STEPS; s++) {
      for (const done of axes) {
        const norm = done.reduce((t, d) => t + d * d, 0);
        const part = norm === 0 ? 0 : v.reduce((t, d, i) => t + d * done[i]!, 0) / norm;
        v = v.map((d, i) => d - part * done[i]!);
      }
      const length = Math.hypot(...v);
      if (length === 0) break;
      const unit = v.map((d) => d / length);
      v = Float64Array.from(centered, (row) => row.reduce((t, d, i) => t + d * unit[i]!, 0));
      value = Math.hypot(...v);
    }
    axes.push(value === 0 ? new Float64Array(n) : v.map((d) => d / Math.sqrt(value)));
  }
  return { x: axes[0]!, y: axes[1]! };
}

/** The options of `physicsLayout`. */
export interface PhysicsOptions {
  /**
   * The start of the method. The default is `spectral`, which reads only the graph. `pack` starts at the places of the packer.
   * An earlier layout is the warm start: its boxes keep their places, and a new box starts at the mean of its linked boxes.
   */
  readonly from?: "spectral" | "pack" | PackOutput;
  /** The length of each free side of the container, as a share of the length of the packed start. The default is 1. */
  readonly room?: number;
  /** The count of the tries of the optimizer, for a start that is too dense for `force`. The default is the default of `optimizePack`. */
  readonly steps?: number;
}

/** The result of `physicsLayout`. */
export interface PhysicsResult {
  readonly output: PackOutput;
  /**
   * The step that removed the overlaps. `force` pushes the boxes apart from their targets.
   * `moves` starts at the packed layout and moves the boxes toward their targets, because the frame has no room for `force`.
   */
  readonly settledBy?: "force" | "moves";
  /** The reason that the start came back. */
  readonly skipped?: string;
}

/** The weight of the overlap in the step `moves`. The optimizer also refuses each new overlap. */
const OVERLAP_WEIGHT = 10;

/** This function fits the centers into a frame and gives the corners. An axis that is longer than the frame gets a smaller scale, and no axis gets a larger one. The held boxes keep their places. */
function fit(problem: EnergyProblem, at: Centers, held: readonly boolean[], size: EnergyProblem["size"], turn: boolean): Point[] {
  const [across, down] = turn ? [at.y, at.x] : [at.x, at.y];
  const axis = (values: Float64Array, span: number, sizeOf: (i: number) => number): number[] => {
    const low = Math.min(...values.map((v, i) => v - sizeOf(i) / 2));
    const long = Math.max(...values.map((v, i) => v + sizeOf(i) / 2)) - low;
    const scale = long > span ? span / long : 1;
    return Array.from(values, (v, i) => Math.min(Math.max((v - low) * scale - sizeOf(i) / 2, 0), Math.max(0, span - sizeOf(i))));
  };
  const xs = axis(across, size.w, (i) => problem.boxes[i]!.w);
  const ys = axis(down, size.h, (i) => problem.boxes[i]!.h);
  return problem.boxes.map((b, i) => (held[i] === true ? { x: b.x ?? 0, y: b.y ?? 0 } : { x: xs[i]!, y: ys[i]! }));
}

/** This function gives the centers of an earlier layout. A box that it does not have starts at the mean of its linked boxes, or at the center of the layout. */
function warmStart(problem: EnergyProblem, from: PackOutput): Centers {
  const { boxes, links, incident } = problem;
  const old = new Map(from.placements.map((p) => [p.id, p]));
  const at: Centers = { x: new Float64Array(boxes.length), y: new Float64Array(boxes.length) };
  boxes.forEach((b, i) => {
    const p = old.get(b.id);
    at.x[i] = p === undefined ? from.size.w / 2 : p.x + b.w / 2;
    at.y[i] = p === undefined ? from.size.h / 2 : p.y + b.h / 2;
  });
  boxes.forEach((b, i) => {
    if (old.has(b.id)) return;
    const near = incident[i]!.map((k) => (links[k]!.a === i ? links[k]!.b : links[k]!.a)).filter((j) => old.has(boxes[j]!.id));
    if (near.length === 0) return;
    at.x[i] = mean(near.map((j) => at.x[j]!));
    at.y[i] = mean(near.map((j) => at.y[j]!));
  });
  return at;
}

/**
 * This function removes the overlaps of the targets with the strategy `force` of `packing`. It gives `undefined` when the boxes do not settle in the frame.
 * The packer gets only the placed boxes with their turned sizes, so it turns none and drops none. Its frame has a free height, so each box has a place.
 */
function settle(input: LayoutInput, boxes: readonly LayoutBox[], size: EnergyProblem["size"], targets: readonly Point[]): { readonly at: ReadonlyMap<string, Point>; readonly size: EnergyProblem["size"] } | undefined {
  const { aspect: _aspect, aspectWeight: _weight, ...container } = input.container ?? { fixed: "none" as const };
  const free: LayoutInput = {
    ...input,
    container: { ...container, fixed: "width", w: size.w },
    boxes: boxes.map(({ x, y, turnable: _turnable, ...b }) => (b.locked === true ? { ...b, x: x!, y: y! } : b)),
  };
  const placements = boxes.map((b, i) => ({ id: b.id, x: targets[i]!.x, y: targets[i]!.y }));
  const out = packWith("force", packInputOf(free), {}, input.seed ?? 0, { start: { size, placements, overflow: [], moved: [] } });
  const started = out.trace?.find((t) => t.id === "force")?.measures?.["force.start"] === 1;
  if (!started || out.placements.length !== boxes.length) return undefined;
  const at = new Map(out.placements.map((p) => [p.id, p]));
  const inset = container.inset ?? 0;
  const used = { w: 0, h: 0 };
  for (const b of boxes) {
    const m = marginSides(b.margin);
    used.w = Math.max(used.w, at.get(b.id)!.x + b.w + m.right + inset);
    used.h = Math.max(used.h, at.get(b.id)!.y + b.h + m.bottom + inset);
  }
  return used.h > size.h + EPS ? undefined : { at, size: used };
}

/**
 * This function places the boxes of a packed start by a physical method. The same input, start and options give the same output.
 *
 * - The method gives the targets, and the fit puts them into the frame of the start. A free side of the frame has `room` times its length.
 * - The strategy `force` of `packing` then removes the overlaps. A frame without room for that gets the step `moves` from the packed start.
 * - The output has the boxes, the turns and the overflow of the start. A locked box stays at its place, and the count of the hard breaks does not grow.
 * - The start comes back when `plainMiss` refuses the input.
 */
export function physicsLayout(input: LayoutInput, start: PackOutput, method: PhysicsMethod, options: PhysicsOptions = {}): PhysicsResult {
  const { from = "spectral", room = 1, steps } = options;
  if (!(Number.isFinite(room) && room >= 1)) throw new RangeError(`The room of physicsLayout is a number of 1 or more, not ${room}.`);
  const miss = plainMiss(input);
  if (miss !== undefined) return { output: start, skipped: miss };
  const applied = applyPack(input, start);
  const placedIds = new Set(start.placements.map((p) => p.id));
  const boxes = applied.boxes.filter((b) => placedIds.has(b.id) && b.x !== undefined && b.y !== undefined);
  if (boxes.length < 2) return { output: start, skipped: "The layout has fewer than 2 boxes." };
  const fixed = input.container?.fixed ?? "none";
  const [freeW, freeH] = [fixed === "height" || fixed === "none", fixed === "width" || fixed === "none"];
  const size = { w: start.size.w * (freeW ? room : 1), h: start.size.h * (freeH ? room : 1) };
  const problem = energyProblem({ ...applied, boxes }, start.size);
  const held = boxes.map((b) => b.locked === true);
  const hasHeld = held.includes(true);
  const packed: Centers = { x: Float64Array.from(boxes, (b) => b.x! + b.w / 2), y: Float64Array.from(boxes, (b) => b.y! + b.h / 2) };
  // A held box is at its place in the frame, so the spectral start, which has no frame, does not go with it.
  const at = typeof from === "object" ? warmStart(problem, from) : from === "pack" || hasHeld ? packed : spectralStart(problem);
  method.run(problem, at, held);
  // A spectral start has no direction, so its longer side goes along the longer side of the frame.
  const spanOf = (v: Float64Array): number => Math.max(...v) - Math.min(...v);
  const turn = from === "spectral" && !hasHeld && spanOf(at.x) >= spanOf(at.y) !== size.w >= size.h;
  const breaks = (o: PackOutput): number => Object.values(packHard(input, o)).reduce((s, v) => s + v, 0);
  const settled = settle(input, boxes, size, fit(problem, at, held, size, turn));
  if (settled !== undefined) {
    const output: PackOutput = {
      ...start,
      size: { w: freeW ? settled.size.w : start.size.w, h: freeH ? settled.size.h : start.size.h },
      placements: start.placements.map((p) => ({ ...p, x: settled.at.get(p.id)!.x, y: settled.at.get(p.id)!.y })),
      trace: [...(start.trace ?? []), { id: "physics", measures: { "physics.force": 1 } }],
    };
    if (breaks(output) <= breaks(start)) return { output, settledBy: "force" };
  }
  const targets = fit(problem, at, held, start.size, turn);
  const terms = [
    { term: moveTerm(new Map(boxes.map((b, i) => [b.id, targets[i]!]))), weight: 1 },
    { term: OVERLAP_TERM, weight: OVERLAP_WEIGHT },
  ];
  const moved = optimizePack(input, start, { terms, moves: LOCAL_MOVES, ...(steps === undefined ? {} : { steps }) }).output;
  return { output: { ...moved, trace: [...(moved.trace ?? []), { id: "physics", measures: { "physics.force": 0 } }] }, settledBy: "moves" };
}

/** The moves of the boxes after a change of the input: `procrustesOf` in units of the width of the old layout. */
export interface PhysicsStability {
  /** The move when the method starts again from the graph. */
  readonly cold: number;
  /** The move when the method starts from the old layout. */
  readonly warm: number;
}

/**
 * This function gives the moves of the boxes that stay when the input gets one box more (`changePair`).
 * It lays out the smaller input, and then the full input two times: from the spectral start and from the old layout.
 * An input with no change pair, or with a side that `physicsLayout` refuses, gives `undefined`.
 */
export function physicsStability(input: LayoutInput, pack: PackEntry, method: PhysicsMethod, options: Omit<PhysicsOptions, "from"> = {}): PhysicsStability | undefined {
  const pair = changePair(input, input.seed ?? 1);
  if (pair === undefined) return undefined;
  const layout = (of: LayoutInput, from: PhysicsOptions["from"]): PhysicsResult => {
    const start = packEntry(pack, packInputOf(of, { links: readsLinks(pack) }), of.seed ?? 0);
    return physicsLayout(of, start, method, { ...options, ...(from === undefined ? {} : { from }) });
  };
  const old = layout(pair.base, undefined);
  const [cold, warm] = [layout(pair.variant, undefined), layout(pair.variant, old.output)];
  if (old.skipped !== undefined || cold.skipped !== undefined || warm.skipped !== undefined) return undefined;
  const rects = (of: LayoutInput, output: PackOutput) => applyPack(of, output).boxes.flatMap((b) => (b.x === undefined || b.y === undefined ? [] : [{ id: b.id, x: b.x, y: b.y, w: b.w, h: b.h }]));
  const before = rects(pair.base, old.output);
  const move = (next: PhysicsResult): number => procrustesOf(before, rects(pair.variant, next.output), { unit: old.output.size.w });
  return { cold: move(cold), warm: move(warm) };
}
