// The reference line of the pairs on the small inputs of `exactFamily` (`docs/JOINT-BENCH.md`, "The exact reference on small inputs"). It does not use Node.
import { median } from "@mark1russell7/rigor-statistics";
import { exactCost, EXACT_CELL, EXACT_COUNT, exactFamily, EXACT_GAP, exactLayout, exactLayoutInput, EXACT_SEED, solveExact } from "./exact.ts";
import { pairRuns, type RunOptions } from "./runner.ts";

/** One input of the reference: its size, and the cost of the best layout on the grid. */
export interface ReferenceInput {
  readonly id: string;
  readonly boxes: number;
  readonly edges: number;
  /** The cost of the best layout on the grid (`exactCost`), in units. */
  readonly cost: number;
  /** The count of the nodes of the search. */
  readonly nodes: number;
  /** The least cost of a pair on this input, divided by `cost`. An input without a good layout of a pair has none. */
  readonly best?: number;
}

/** One pair of the reference. Each ratio is the cost of the pair divided by the cost of the best layout on the grid. */
export interface ReferencePair {
  readonly pair: string;
  /** The count of the inputs with a layout of the pair that breaks no hard rule. */
  readonly inputs: number;
  /** The count of the inputs with a skip, or with a break of a hard rule. They have no ratio. */
  readonly misses: number;
  readonly median: number;
  readonly least: number;
  readonly most: number;
  /** The count of the inputs where the pair has a lower cost than the grid. A route of a pair can be diagonal, so this is possible. */
  readonly below: number;
}

/** The reference of a run: the inputs with their best cost, and the pairs. The pairs with the fewest misses are first, then the pairs with the lowest median ratio. */
export interface ExactReference {
  readonly schema: "joint-exact/1";
  readonly seed: string;
  readonly cell: number;
  readonly gap: number;
  readonly inputs: readonly ReferenceInput[];
  /** The ratios of the best pair of each input. A reference without a good layout has none. */
  readonly best?: { readonly median: number; readonly least: number; readonly most: number };
  readonly pairs: readonly ReferencePair[];
  /** The pairs with a miss on each input. They have no ratio. */
  readonly none: readonly string[];
}

/** This function rounds a ratio to 4 digits, so that the data file is small. */
const round = (v: number): number => Number(v.toFixed(4));

/**
 * This function solves the inputs of `exactFamily` and runs each pair on them. It compares the cost of each layout with the best cost on the grid.
 *
 * - A layout with a break of a hard rule, or without a box or a route, has no ratio. It counts as a miss of its pair.
 * - An input that the search does not solve to the end causes an `Error`, because it has no reference.
 * - The reference holds for the grid only. A layout off the grid can have a lower cost, so the ratio of a pair can be below 1.
 */
export function exactReference(options: Pick<RunOptions, "packs" | "routers" | "pairs"> & { readonly count?: number } = {}): ExactReference {
  const { count = EXACT_COUNT, ...run } = options;
  const ratios = new Map<string, number[]>();
  const misses = new Map<string, number>();
  const inputs = exactFamily(count).map((small): ReferenceInput => {
    const solution = solveExact(small);
    if (!solution.exact) throw new Error(`The search stopped on ${small.id}, so the input has no exact reference.`);
    const cost = exactCost(exactLayout(small, solution));
    let best = Infinity;
    for (const { record, packed, result } of pairRuns(exactLayoutInput(small), undefined, { ...run, repeat: 2 })) {
      const list = ratios.get(record.strategy) ?? [];
      ratios.set(record.strategy, list);
      const whole = packed?.input.boxes.length === small.boxes.length && result?.routes.length === small.edges.length;
      if (record.skipped !== undefined || !whole || Object.values(record.hard).some((n) => n > 0)) {
        misses.set(record.strategy, (misses.get(record.strategy) ?? 0) + 1);
        continue;
      }
      const ratio = exactCost({ input: packed.input, result }) / cost;
      list.push(ratio);
      best = Math.min(best, ratio);
    }
    return { id: small.id, boxes: small.boxes.length, edges: small.edges.length, cost, nodes: solution.nodes, ...(best === Infinity ? {} : { best: round(best) }) };
  });
  const pairs = [...ratios].filter(([, list]) => list.length > 0).map(([pair, list]): ReferencePair => ({
    pair,
    inputs: list.length,
    misses: misses.get(pair) ?? 0,
    median: round(median(list)),
    least: round(Math.min(...list)),
    most: round(Math.max(...list)),
    below: list.filter((v) => v < 1 - 1e-9).length,
  }));
  pairs.sort((a, b) => a.misses - b.misses || a.median - b.median || (a.pair < b.pair ? -1 : 1));
  const best = inputs.flatMap((i) => (i.best === undefined ? [] : [i.best]));
  return { schema: "joint-exact/1", seed: EXACT_SEED, cell: EXACT_CELL, gap: EXACT_GAP, inputs, ...(best.length === 0 ? {} : { best: { median: round(median(best)), least: Math.min(...best), most: Math.max(...best) } }), pairs, none: [...ratios].filter(([, list]) => list.length === 0).map(([pair]) => pair).sort() };
}
