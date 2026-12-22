// The two joint stability measures on change pairs (`docs/JOINT-MEASURES.md`).
// A change pair is a base input and its variant with one box more. The config packs and routes the two inputs, and the measures read the moves of all that stays.
import { frechet } from "@mark1russell7/highways";
import type { LayoutInput, StrategyConfig } from "@mark1russell7/layout-contract";
import { deriveSeed, random } from "@mark1russell7/rigor-generators";
import { mean } from "@mark1russell7/rigor-statistics";
import { hashOf } from "./corpus.ts";
import { placementFacts, type JointRoute } from "./joint-measures.ts";
import { pairRuns, type PairRun, type RunOptions } from "./runner.ts";
import { configRun } from "./space.ts";

/** A layout of the joint bench: the packed input and its routes. */
export interface JointLayout {
  readonly input: LayoutInput;
  readonly routes: readonly JointRoute[];
}

/** The values of the two joint stability measures, and the count of the boxes and routes that stay. */
export interface JointStability {
  readonly mean: number;
  readonly moved: number;
  readonly stays: number;
}

/** The value of `joint.stability.movedMin`: the smallest move of a moved box or edge, in the unit `W`. */
export const MOVED_MIN = 0.01;

/** A change pair: the base input, and its variant with one box more. */
export interface ChangePair {
  readonly base: LayoutInput;
  readonly variant: LayoutInput;
  /** The id of the box that only the variant has. */
  readonly box: string;
}

/**
 * This function gives the change pair of an input. The variant is the input itself, and the base is the input without one box.
 * A seeded draw chooses the box from the boxes with no children. The edges and the pair gaps of the box go with it.
 * An input with fewer than 2 boxes gives `undefined`.
 */
export function changePair(input: LayoutInput, seed: number = 1): ChangePair | undefined {
  if (input.boxes.length < 2) return undefined;
  const parents = new Set(input.boxes.map((b) => b.parent));
  const box = random(deriveSeed(seed, `change ${input.id}`)).pick(input.boxes.filter((b) => !parents.has(b.id))).id;
  const { hash: _hash, ...rest } = input;
  const file: LayoutInput = {
    ...rest,
    id: `${input.id}/without-${box}`,
    boxes: input.boxes.filter((b) => b.id !== box),
    ...(input.edges === undefined ? {} : { edges: input.edges.filter((e) => e.source !== box && e.target !== box) }),
    ...(input.pairGaps === undefined ? {} : { pairGaps: input.pairGaps.filter((g) => g.a !== box && g.b !== box) }),
  };
  const base = { ...file, hash: hashOf(file) };
  return { base, variant: { ...input, base: base.id, change: "add" }, box };
}

/**
 * This function gives the two joint stability measures of a base layout and its variant.
 * The move of a box is the distance of its position. The move of a route is its discrete Fréchet distance. The unit is the width `W` of the base.
 * A box or an edge that only one layout has does not count. The result is `undefined` when nothing stays, or when the base has no width.
 */
export function jointStability(base: JointLayout, variant: JointLayout): JointStability | undefined {
  const { container, boxes } = base.input;
  const width = (container?.fixed === "width" || container?.fixed === "size" ? container.w : undefined) ?? placementFacts(boxes, []).bounds?.w ?? 0;
  if (!(width > 0)) return undefined;
  const places = new Map(boxes.map((b) => [b.id, b]));
  const paths = new Map(base.routes.map((r) => [r.edge, r.points]));
  const moves = [
    ...variant.input.boxes.flatMap((b) => {
      const old = places.get(b.id);
      return old?.x === undefined || old.y === undefined || b.x === undefined || b.y === undefined ? [] : [Math.hypot(b.x - old.x, b.y - old.y)];
    }),
    ...variant.routes.flatMap((r) => {
      const old = paths.get(r.edge);
      return old === undefined || old.length === 0 || r.points.length === 0 ? [] : [frechet(old, r.points)];
    }),
  ].map((m) => m / width);
  if (moves.length === 0) return undefined;
  return { mean: mean(moves), moved: moves.filter((m) => m > MOVED_MIN).length / moves.length, stays: moves.length };
}

/** This function gives the layout of a run, or `undefined` for a skipped pair. */
function layoutOf(run: PairRun | undefined): JointLayout | undefined {
  if (run?.packed === undefined || run.result === undefined || run.record.skipped !== undefined) return undefined;
  return { input: run.packed.input, routes: run.result.routes };
}

/** This function runs configs on one input. It gives the layout of each config that has one, by the place of the config in the list. */
export function configLayouts(input: LayoutInput, configs: readonly StrategyConfig[], options: RunOptions): (JointLayout | undefined)[] {
  const runs = configs.map((c) => configRun(c));
  const byPair = new Map<string, JointLayout>();
  const pairs = runs.filter((r) => r.lane === undefined && r.iter === undefined).map((r) => r.pair);
  const lanes = runs.flatMap((r) => r.lane ?? []);
  const iterate = runs.flatMap((r) => r.iter ?? []);
  for (const run of pairRuns(input, input.cell === undefined ? undefined : { ...input.cell }, { ...options, repeat: 1, pairs, lanes, iterate })) {
    const layout = layoutOf(run);
    if (layout !== undefined) byPair.set(run.record.strategy, layout);
  }
  return runs.map((r) => byPair.get(r.pair));
}

/** This function gives the stability of each config on the change pair of an input. A config with no layout on one of the two inputs gives `undefined`. */
export function stabilityOfInput(input: LayoutInput, configs: readonly StrategyConfig[], options: RunOptions & { readonly seed?: number }): (JointStability | undefined)[] {
  const { seed, ...runOptions } = options;
  const pair = changePair(input, seed);
  if (pair === undefined) return configs.map(() => undefined);
  const base = configLayouts(pair.base, configs, runOptions);
  const variant = configLayouts(pair.variant, configs, runOptions);
  return configs.map((_, i) => (base[i] === undefined || variant[i] === undefined ? undefined : jointStability(base[i], variant[i])));
}
