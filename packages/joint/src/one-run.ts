// The plan of the slow stages with one timed run (`docs/JOINT-BENCH.md`, "One timed run for a slow stage"). A pack or a route over the limit has no second run.
// The sentinel pairs keep their second run, so each run prints the first time against the second time. This module has no file access.
import { firstAgainstSecond, firstAgainstSecondLine, sentinelCases, type Sentinel, type TimedCase } from "@mark1russell7/rigor-bench";
import type { LayoutRecord } from "@mark1russell7/layout-contract";
import type { SecondRunRule } from "./runner.ts";
import { sentinelRows, type SentinelRow } from "./same-twice.ts";
import { doneKey } from "./shard-run.ts";
import type { ConfigRun } from "./space.ts";

/** The limit of the first run of a pack or of a route, in milliseconds: 60 s. */
export const ONE_RUN_LIMIT_MS = 60_000;

/** The name of the format of the plan. */
export const ONE_RUN_SCHEMA = "joint-one-run/1";

/** The plan of a run with a limit: the limit, the seed of the rotation, and the sentinel pairs. The key of a sentinel is the `doneKey` of its input and strategy. */
export interface OneRunPlan {
  readonly schema: typeof ONE_RUN_SCHEMA;
  readonly limitMs: number;
  readonly seed: string;
  readonly sentinels: readonly Sentinel[];
}

/** The minutes that a plan saves at most, from the times of an earlier run. */
export interface OneRunSaving {
  /** The records with a stage over the limit. */
  readonly rows: number;
  /** The packs and the routes over the limit that lose their second run. */
  readonly stages: number;
  readonly minutes: number;
}

/** This function gives the id of the pack entry of a record. A record with no such option gives its strategy. */
function packerOf(record: LayoutRecord): string {
  return typeof record.options["pack"] === "string" ? record.options["pack"] : record.strategy;
}

/** This function tells if a record is a measured record of a plain pair. The lane pairs, the iteration pairs, the skeleton pairs and the optimizer pairs have no sentinel, because their time holds more than one pack. */
function isPlain(record: LayoutRecord): boolean {
  return record.skipped === undefined && record.options["lanes"] === undefined && record.options["iterate"] === undefined && record.options["skeleton"] === undefined && record.options["optimize"] === undefined;
}

/** This function makes the plan from timed cases. `stablePick` of the seed chooses the rotating sentinel of each group. */
export function oneRunPlan(cases: readonly TimedCase[], options: { readonly limitMs: number; readonly seed: string }): OneRunPlan {
  if (!(Number.isFinite(options.limitMs) && options.limitMs > 0)) throw new RangeError(`The limit of the first run is a number above 0, not ${options.limitMs}.`);
  return { schema: ONE_RUN_SCHEMA, limitMs: options.limitMs, seed: options.seed, sentinels: sentinelCases(cases, options) };
}

/** This function gives the timed cases of the records of an earlier run. The time of a case is the time of its slower stage, and its group is its pack entry. */
export function casesOfRecords(records: Iterable<LayoutRecord>): TimedCase[] {
  const cases = new Map<string, TimedCase>();
  for (const r of records) {
    if (!isPlain(r)) continue;
    const key = doneKey(r.input, r.strategy);
    cases.set(key, { key, group: packerOf(r), ms: Math.max(r.measures["pack.ms"] ?? 0, r.measures["route.ms"] ?? 0) });
  }
  return [...cases.values()];
}

/**
 * This function gives the timed cases of the plan of a sweep round. A new config has no earlier record, so half of the planned time of its pair stands for its first run.
 * A sentinel under the limit in the real run costs nothing, because each pair under the limit has two runs.
 */
export function casesOfUnits(
  units: readonly { readonly input: string; readonly configs: readonly string[] }[],
  runs: Readonly<Record<string, ConfigRun>>,
  costMs: (config: string, input: string) => number,
): TimedCase[] {
  const cases: TimedCase[] = [];
  for (const unit of units)
    for (const config of unit.configs) {
      const run = runs[config];
      if (run === undefined || run.lane !== undefined || run.iter !== undefined) continue;
      cases.push({ key: doneKey(unit.input, config), group: run.pack, ms: costMs(config, unit.input) / 2 });
    }
  return cases;
}

/** This function reads a plan from its parsed JSON. It refuses each other form. */
export function readOneRunPlan(value: unknown): OneRunPlan {
  const plan = value as Partial<OneRunPlan> | null;
  const good =
    typeof plan === "object" &&
    plan !== null &&
    plan.schema === ONE_RUN_SCHEMA &&
    typeof plan.limitMs === "number" &&
    plan.limitMs > 0 &&
    Array.isArray(plan.sentinels) &&
    plan.sentinels.every((s: Partial<Sentinel> | null) => typeof s?.key === "string");
  if (!good) throw new RangeError(`The file is not a plan of the format ${ONE_RUN_SCHEMA}. Write it with the command sentinels.`);
  return plan as OneRunPlan;
}

/** This function gives the rule of one input for `RunOptions.secondRun`. `pairs` holds the pair id of each strategy of the input that can be a sentinel. */
export function secondRunRule(plan: OneRunPlan, input: string, pairs: ReadonlyMap<string, string>): SecondRunRule {
  const keys = new Set(plan.sentinels.map((s) => s.key));
  return { limitMs: plan.limitMs, sentinels: new Set([...pairs].filter(([strategy]) => keys.has(doneKey(input, strategy))).map(([, pair]) => pair)) };
}

/**
 * This function gives the most minutes that a plan saves, from the records of a run with two runs of each stage.
 * One pack serves each router of its input, so a pack counts once. A route that two pack entries share counts for each, so the result is an upper limit.
 */
export function oneRunSaving(records: Iterable<LayoutRecord>, plan: OneRunPlan): OneRunSaving {
  const keys = new Set(plan.sentinels.map((s) => s.key));
  const packs = new Map<string, number>();
  const kept = new Set<string>();
  let rows = 0;
  let stages = 0;
  let ms = 0;
  for (const r of records) {
    if (!isPlain(r) || r.oneRun === true) continue;
    const pack = r.measures["pack.ms"] ?? 0;
    const route = r.measures["route.ms"] ?? 0;
    const sentinel = keys.has(doneKey(r.input, r.strategy));
    const packKey = doneKey(r.input, packerOf(r));
    if (pack > plan.limitMs || route > plan.limitMs) rows++;
    if (pack > plan.limitMs) packs.set(packKey, pack);
    if (sentinel) kept.add(packKey);
    else if (route > plan.limitMs) {
      stages++;
      ms += route;
    }
  }
  for (const [key, pack] of packs) {
    if (kept.has(key)) continue;
    stages++;
    ms += pack;
  }
  return { rows, stages, minutes: ms / 60_000 };
}

/** This function gives the first time against the second time of the sentinels, per packer, in one line. Without a sentinel over the limit, it gives `undefined`. */
export function secondRunLine(rows: readonly SentinelRow[]): string | undefined {
  if (rows.length === 0) return undefined;
  return `The second run of the ${rows.length} sentinel pairs over the limit, per packer: ${firstAgainstSecondLine(firstAgainstSecond(rows))}`;
}

/** This function gives `secondRunLine` for records. */
export function secondRunLineOf(records: Iterable<LayoutRecord>): string | undefined {
  return secondRunLine(sentinelRows(records));
}
