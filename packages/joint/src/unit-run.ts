// The run of one unit of the sweep in batches (`docs/SWEEP.md`, "The memory of a shard").
// `pairRuns` keeps the packs, the graphs and the routes of an input until its generator ends, because later pairs can read them.
// A unit of a night has up to 48 configs, so one call for the whole unit keeps more memory with each config.
// A batch is one call of `pairRuns`. Its state is free when the batch ends, so the memory of a unit has the limit of its largest batch.
import type { LayoutInput } from "@mark1russell7/layout-contract";
import { type PairRun, pairRuns, type RunOptions } from "./runner.ts";
import { type ConfigRun, entriesOfRuns } from "./space.ts";

/** The most lane configs and iteration configs of one batch. The runner keeps their graphs and routes until the batch ends. */
export const BATCH_CONFIGS = 4;

/** One config of a unit: its id in the plan and its run. */
export interface UnitConfig {
  readonly id: string;
  readonly run: ConfigRun;
}

/** This function tells if the runner keeps the routes of a config until its call ends. A config with no lanes and no rounds keeps only its measures. */
const keepsRoutes = ({ run }: UnitConfig): boolean => run.lane !== undefined || run.iter !== undefined;

/**
 * This function gives the batches of the configs of a unit. Each config is in one batch.
 * The configs of a batch have one pack entry, so the batch makes the first pack one time.
 * A batch has `limit` lane configs and iteration configs at most. The first batch of a pack also has its plain configs.
 * The configs of one router go into one batch when they fit, because they read one base route. The iteration configs of a router come first, because they read one chain of rounds.
 */
export function unitBatches(configs: readonly UnitConfig[], limit: number = BATCH_CONFIGS): readonly (readonly UnitConfig[])[] {
  if (!(Number.isInteger(limit) && limit > 0)) throw new RangeError(`The limit of a batch is an integer above 0, not ${limit}.`);
  return [...Map.groupBy(configs, (c) => c.run.pack).values()].flatMap((mine) => {
    const kept: UnitConfig[][] = [[]];
    for (const group of Map.groupBy(mine.filter(keepsRoutes), (c) => c.run.router).values()) {
      const ordered = [...group.filter((c) => c.run.iter !== undefined), ...group.filter((c) => c.run.iter === undefined)];
      if (kept.at(-1)!.length > 0 && kept.at(-1)!.length + ordered.length > limit) kept.push([]);
      for (const c of ordered) {
        if (kept.at(-1)!.length === limit) kept.push([]);
        kept.at(-1)!.push(c);
      }
    }
    return [[...mine.filter((c) => !keepsRoutes(c)), ...kept[0]!], ...kept.slice(1)];
  });
}

/** The options of the run of a unit: the options of the runner that are the same for each config. */
export type UnitOptions = Omit<RunOptions, "packs" | "routers" | "pairs" | "lanes" | "iterate" | "skeletons" | "optimized" | "freeRoutes">;

/** The run of one config of a unit. */
export interface UnitRun extends PairRun {
  /** The id of the config in the plan. */
  readonly config: string;
}

/**
 * This function runs the configs of a unit on an input, batch after batch, and gives each record when its pair ends.
 * It frees each route after its record. A caller that keeps no result thus uses the memory of one batch.
 */
export function* unitRuns(
  input: LayoutInput,
  cell: Readonly<Record<string, unknown>> | undefined,
  configs: readonly UnitConfig[],
  options: UnitOptions = {},
  limit: number = BATCH_CONFIGS,
): Generator<UnitRun, void, undefined> {
  for (const batch of unitBatches(configs, limit)) {
    const idOf = new Map(batch.map((c) => [c.run.pair, c.id]));
    const runs = batch.map((c) => c.run);
    const pairs = runs.filter((r) => r.lane === undefined && r.iter === undefined).map((r) => r.pair);
    const lanes = runs.flatMap((r) => (r.lane === undefined ? [] : [r.lane]));
    const iterate = runs.flatMap((r) => (r.iter === undefined ? [] : [r.iter]));
    for (const run of pairRuns(input, cell, { ...options, ...entriesOfRuns(runs), pairs, lanes, iterate, freeRoutes: true })) {
      const config = idOf.get(run.record.strategy);
      if (config !== undefined) yield { ...run, config };
    }
  }
}
