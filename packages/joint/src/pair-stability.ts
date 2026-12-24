// The joint stability of `docs/JOINT-MEASURES.md`: a small change of an input, the two stages again on the base and on the change, and the move of what stays.
// It does not use Node, so the site can use it in a Web Worker.
import { JOINT_MOVED_MIN, randomInt, stepRandom, type LayoutBox, type LayoutCell, type LayoutEdge, type LayoutInput, type PackOutput } from "@mark1russell7/layout-contract";
import { frechet } from "@mark1russell7/highways";
import { stabilityUnitOf } from "@mark1russell7/packing";
import type { JointRoute } from "./joint-measures.ts";
import { packInputOf, pairRuns, type PackEntry, type PairRun, type RouterEntry, type RunOptions } from "./runner.ts";

/** The kind of change of a change pair. Each name is a value of the field `change` of an input. */
export type StabilityChange = "add" | "remove" | "resize";

/** The kinds of change of a change pair, in the order of `pairStability`. */
export const STABILITY_CHANGES: readonly StabilityChange[] = Object.freeze(["add", "remove", "resize"] as const);

/** The factor of the two sides of the box that the change `resize` takes. */
export const STABILITY_RESIZE = 1.5;

/** The placed boxes and the routes of one joint output. */
export interface StabilityOutput {
  readonly boxes: readonly LayoutBox[];
  readonly routes: readonly JointRoute[];
}

/** The two stability measures, and the counts that they read. */
export interface StabilityMeasures {
  /** The mean move of the boxes and the routes that stay, in widths `W` of the base. */
  readonly "joint.stability.mean": number;
  /** The share of the boxes and the routes that stay and move more than `JOINT_MOVED_MIN` widths `W`. */
  readonly "joint.stability.moved": number;
}

/**
 * This function gives the base input with one small change. The same input, change and seed give the same variant.
 *
 * - `add` adds one box with the size of a box of the input, and one edge between the two boxes. The new box comes last.
 * - `remove` removes one box and each edge with an end on it.
 * - `resize` multiplies the two sides of one box by `STABILITY_RESIZE`.
 *
 * The change does not take a box with a position, a lock, a group or a child. Such a change breaks another rule of the input.
 * For the same reason, `resize` does not take a box with a shape, ports or bounds of its size.
 * An input without a free box gives `undefined`, and so does `remove` for an input with one box.
 */
export function changeInput(input: LayoutInput, change: StabilityChange, seed: number = input.seed ?? 0): LayoutInput | undefined {
  const parents = new Set(input.boxes.map((b) => b.parent));
  const free = input.boxes.filter((b) => b.x === undefined && b.y === undefined && b.locked !== true && b.group === undefined && b.parent === undefined && !parents.has(b.id) && (change !== "resize" || (b.shape === undefined && b.ports === undefined && b.resize === undefined)));
  if (free.length === 0 || (change === "remove" && input.boxes.length < 2)) return undefined;
  const chosen = free[randomInt(stepRandom(seed, `stability:${change}`), 0, free.length - 1)]!;
  const { hash: _hash, ...rest } = input;
  const edges: readonly LayoutEdge[] = input.edges ?? [];
  const variant = (boxes: readonly LayoutBox[], next: readonly LayoutEdge[]): LayoutInput => ({
    ...rest,
    id: `${input.id}~${change}`,
    base: input.id,
    change,
    boxes,
    ...(input.edges === undefined && next.length === 0 ? {} : { edges: next }),
  });
  if (change === "resize") return variant(input.boxes.map((b) => (b === chosen ? { ...b, w: b.w * STABILITY_RESIZE, h: b.h * STABILITY_RESIZE } : b)), edges);
  if (change === "remove") {
    const { pairGaps, ...out } = variant(input.boxes.filter((b) => b !== chosen), edges.filter((e) => e.source !== chosen.id && e.target !== chosen.id));
    return pairGaps === undefined ? out : { ...out, pairGaps: pairGaps.filter((g) => g.a !== chosen.id && g.b !== chosen.id) };
  }
  const box = freshId("stability-box", input.boxes);
  const { ports: _ports, anchor: _anchor, ...copy } = chosen;
  return variant([...input.boxes, { ...copy, id: box }], [...edges, { id: freshId("stability-edge", edges), source: chosen.id, target: box }]);
}

/** This function gives an id that no item of the list has. */
function freshId(name: string, items: readonly { readonly id: string }[]): string {
  const ids = new Set(items.map((i) => i.id));
  let id = name;
  for (let i = 2; ids.has(id); i++) id = `${name}-${i}`;
  return id;
}

/**
 * This function gives the move of each box and of each route that stays, in the unit of the input. The boxes come first, in the order of the base.
 * A box moves by the distance between its two top-left corners. A route moves by the discrete Fréchet distance. A route without points does not stay.
 */
export function stabilityMoves(base: StabilityOutput, changed: StabilityOutput): number[] {
  const boxes = new Map(changed.boxes.map((b) => [b.id, b]));
  const routes = new Map(changed.routes.map((r) => [r.edge, r]));
  const moves: number[] = [];
  for (const a of base.boxes) {
    const b = boxes.get(a.id);
    if (b?.x === undefined || b.y === undefined || a.x === undefined || a.y === undefined) continue;
    moves.push(Math.hypot(a.x - b.x, a.y - b.y));
  }
  for (const a of base.routes) {
    const b = routes.get(a.edge);
    if (b === undefined || a.points.length === 0 || b.points.length === 0) continue;
    moves.push(frechet(a.points, b.points));
  }
  return moves;
}

/**
 * This function gives the joint stability measures between the output of a base input and the output of its variant. `unit` is the width `W` of the base.
 * A box stays when the two outputs place it, and it moves by the distance between its two top-left corners.
 * An edge stays when the two outputs route it, and it moves by the discrete Fréchet distance between its two routes. A route without points does not stay.
 * With no box and no edge that stays, the two values are 0.
 */
export function stabilityMeasures(base: StabilityOutput, changed: StabilityOutput, unit: number): StabilityMeasures {
  if (!(unit > 0 && Number.isFinite(unit))) throw new RangeError(`stabilityMeasures: the unit is a finite number above 0, not ${unit}.`);
  const moves = stabilityMoves(base, changed).map((m) => m / unit);
  const count = Math.max(1, moves.length);
  return {
    "joint.stability.mean": moves.reduce((s, v) => s + v, 0) / count,
    "joint.stability.moved": moves.filter((v) => v > JOINT_MOVED_MIN).length / count,
  };
}

/** The options of `pairStability`. */
export interface PairStabilityOptions {
  /** The changes. The default is each change of `STABILITY_CHANGES`. */
  readonly changes?: readonly StabilityChange[];
  /** The seed that picks the box of each change. The default is the seed of the input. */
  readonly seed?: number;
  /** The options of the runs. The pack entry and the router of the call replace their lists. */
  readonly run?: Omit<RunOptions, "packs" | "routers" | "pairs" | "lanes" | "iterate" | "skeletons" | "optimized" | "freeRoutes">;
}

/** The stability of one pair on one input. */
export interface PairStability {
  /** The mean of the values of the changes. An objective reads them with the other measures of the base. No change gives an empty record. */
  readonly measures: Partial<StabilityMeasures>;
  /** The values of each change that the two stages finished. */
  readonly byChange: Readonly<Partial<Record<StabilityChange, StabilityMeasures>>>;
  /** The reason of each change without a value. */
  readonly skipped: Readonly<Partial<Record<StabilityChange, string>>>;
}

/** This function gives the placed boxes and the routes of a run, or the reason of its skip. */
function outputOf(run: PairRun): (StabilityOutput & { readonly pack: PackOutput }) | string {
  if (run.record.skipped !== undefined) return run.record.skipped;
  return { boxes: run.packed!.input.boxes, routes: run.result!.routes, pack: run.pack! };
}

/**
 * This function runs one pair of a pack entry and a router on an input and on its variants, and gives the joint stability measures.
 * The base runs one time for all the changes. Each run starts from its input alone: no run gets the output of another run.
 */
export function pairStability(input: LayoutInput, cell: LayoutCell | undefined, pack: PackEntry, router: string | RouterEntry, options: PairStabilityOptions = {}): PairStability {
  const run = (x: LayoutInput): ReturnType<typeof outputOf> => outputOf([...pairRuns(x, cell as Readonly<Record<string, unknown>> | undefined, { ...options.run, packs: [pack], routers: [router] })][0]!);
  const changes = options.changes ?? STABILITY_CHANGES;
  const byChange: Partial<Record<StabilityChange, StabilityMeasures>> = {};
  const skipped: Partial<Record<StabilityChange, string>> = {};
  const base = run(input);
  for (const change of changes) {
    if (typeof base === "string") {
      skipped[change] = base;
      continue;
    }
    const variant = changeInput(input, change, options.seed ?? input.seed ?? 0);
    const next = variant === undefined ? "The input has no free box for the change." : run(variant);
    if (typeof next === "string") skipped[change] = next;
    else byChange[change] = stabilityMeasures(base, next, stabilityUnitOf(packInputOf(input), base.pack));
  }
  const values = Object.values(byChange);
  const mean = (id: keyof StabilityMeasures): number => values.reduce((s, v) => s + v[id], 0) / values.length;
  const measures = values.length === 0 ? {} : { "joint.stability.mean": mean("joint.stability.mean"), "joint.stability.moved": mean("joint.stability.moved") };
  return { measures, byChange, skipped };
}
