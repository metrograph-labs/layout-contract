// The load factor of each shard of the joint bench (`docs/JOINT-BENCH.md`, "The load of a shard").
// Two runs of the same pairs differ by a factor of about 1.6, also for the router `straight`. So a time limit moves with the load of the runner.
import { controlFactor } from "@mark1russell7/rigor-bench";
import { median } from "@mark1russell7/rigor-statistics";
import { packOf, routerOfPair } from "./analysis.ts";
import { pairBudgetMs, type PairBudget } from "./pair-budget.ts";
import type { PairLine } from "./shard-run.ts";

/** The router of the control. It draws one segment for each edge, so its time has no real work that varies. */
export const CONTROL_ROUTER = "straight";
/** The form name of the file `shard-load.json`. */
export const SHARD_LOAD_FORMAT = "joint-shard-load/1";

/** The pair lines of one shard. */
export interface ShardLines {
  readonly shard: string;
  readonly lines: readonly PairLine[];
}

/** The load of one shard. A shard with too few keys has no `factor`, and it gives the reason. */
export interface ShardLoad {
  readonly shard: string;
  /** The median ratio of the control times of the shard to the usual times of the run. A factor of 1.6 is a shard that took 1.6 times as long. */
  readonly factor?: number;
  /** The quartiles of the ratios. */
  readonly low?: number;
  readonly high?: number;
  /** The count of the keys that the factor reads. */
  readonly keys: number;
  readonly reason?: string;
}

/** The comparison of the times of two runs: one factor, or the reason that the times do not compare. */
export type RunLoad = { readonly factor: number; readonly low: number; readonly high: number; readonly keys: number } | { readonly factor: undefined; readonly keys: number; readonly reason: string };

/** A pair whose result on the budget changes with the load of the runner. It is not a verdict on the pair. */
export interface NearBudget {
  readonly shard: string;
  readonly input: string;
  readonly pair: string;
  /** The time of the pair. For an overrun it is the budget, the lower bound of its time. */
  readonly wallMs: number;
  readonly budgetMs: number;
  /** The value is `true` for a pair that the budget stopped. */
  readonly overrun: boolean;
}

/** The pairs near the budget, with the counts of the pairs that the load does not change. */
export interface BudgetReading {
  readonly near: readonly NearBudget[];
  /** The overruns that stay over the budget on a runner of the usual load. */
  readonly over: number;
  /** The finished pairs that stay under the budget on a runner of the usual load. */
  readonly under: number;
  /** The pairs of the shards with no factor. */
  readonly unread: number;
}

/** The file `shard-load.json` of a run. */
export interface ShardLoadFile {
  readonly format: typeof SHARD_LOAD_FORMAT;
  /** The stamp of the run (`benchStamp`). */
  readonly stamp: string;
  readonly control: string;
  readonly shards: readonly ShardLoad[];
  readonly budget?: string;
  readonly pairs?: BudgetReading;
  /** The comparison with an earlier run, only with a base. */
  readonly base?: RunLoad;
}

/** This function gives the stamp of the most lines, or `undefined` without lines. An analysis of an older run reads the records of another code, so its own stamp does not name them. */
export function commonStamp(lines: readonly Pick<PairLine, "stamp">[]): string | undefined {
  const counts = new Map<string, number>();
  for (const line of lines) counts.set(line.stamp, (counts.get(line.stamp) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** This function gives the median control time of each key. A shard can hold two inputs of one key, and `controlFactor` refuses a second row of a key. */
function controlTimes(lines: readonly PairLine[], keyOf: (line: PairLine) => string | undefined): Map<string, number> {
  const times = new Map<string, number[]>();
  for (const line of lines) {
    if (line.tag !== undefined || !(line.wallMs > 0) || routerOfPair(line.strategy) !== CONTROL_ROUTER) continue;
    const key = keyOf(line);
    if (key === undefined) continue;
    times.set(key, [...(times.get(key) ?? []), line.wallMs]);
  }
  return new Map([...times].map(([key, values]) => [key, median(values)]));
}

const controlRows = (group: string, times: ReadonlyMap<string, number>) => [...times].map(([key, value]) => ({ group, key, value }));

/**
 * This function gives the load of each shard of one run, from the times of `CONTROL_ROUTER` (`controlFactor` of `@mark1russell7/rigor-bench`).
 *
 * - The key of a time is the pack entry and the count of the boxes. The time compares with the median of its key over the shards.
 * - `boxes` gives the count of the boxes of each input. A line of another input does not count.
 * - A tagged line has no measured time, so it does not count.
 */
export function shardLoads(shards: readonly ShardLines[], boxes: ReadonlyMap<string, number>): ShardLoad[] {
  const times = shards.map(({ shard, lines }) => ({
    shard,
    times: controlTimes(lines, (line) => (boxes.has(line.input) ? `${packOf(line.strategy)} ${boxes.get(line.input)}` : undefined)),
  }));
  const none = (reason: string): ShardLoad[] => times.map(({ shard, times: own }) => ({ shard, keys: own.size, reason }));
  const rows = times.flatMap(({ shard, times: own }) => controlRows(shard, own));
  if (rows.length === 0) return none(`The run has no time of the router ${CONTROL_ROUTER}.`);
  let found: ReturnType<typeof controlFactor>;
  try {
    found = controlFactor(rows);
  } catch (error) {
    return none(messageOf(error));
  }
  const byShard = new Map(found.factors.map((f) => [f.group, f]));
  return times.map(({ shard }) => {
    const f = byShard.get(shard);
    if (f === undefined) return { shard, keys: 0, reason: `The shard has no time of the router ${CONTROL_ROUTER}.` };
    return f.factor === undefined ? { shard, keys: f.pairs, reason: f.reason } : { shard, factor: f.factor, low: f.low, high: f.high, keys: f.pairs };
  });
}

/**
 * This function gives the factor of the times of a run over the times of a base run.
 * The key is the hash of the input and the pack entry, so a time compares only with a time of the same work.
 * With too few shared keys, the result has no factor. Then no reader compares a time of the two runs.
 */
export function runLoad(base: readonly PairLine[], run: readonly PairLine[]): RunLoad {
  const keyOf = (line: PairLine): string | undefined => (line.inputHash === "" ? undefined : `${line.inputHash} ${packOf(line.strategy)}`);
  const before = controlTimes(base, keyOf);
  const after = controlTimes(run, keyOf);
  const keys = [...after.keys()].filter((key) => before.has(key)).length;
  try {
    const f = controlFactor([...controlRows("base", before), ...controlRows("run", after)], { base: "base" }).factors.find((x) => x.group === "run");
    if (f?.factor !== undefined) return { factor: f.factor, low: f.low, high: f.high, keys: f.pairs };
    return { factor: undefined, keys, reason: f?.reason ?? "The run has no time of the control." };
  } catch (error) {
    return { factor: undefined, keys, reason: messageOf(error) };
  }
}

/**
 * This function tells which pairs are near the budget: a runner of the usual load can give them the other result.
 *
 * - The time of a pair on the usual load is its wall time divided by the factor of its shard. The quartiles of the factor give its range.
 * - An overrun has only a lower bound of its time, the budget. It stays over the budget when the upper quartile is 1 or less. On a slower shard, it is near the budget.
 * - A finished pair is near the budget when its longest time on the usual load is the budget or more. Its wall time holds all its stages, so this test is an upper bound.
 * - A pair that ended its process has a fault of memory and not of time, so it does not count.
 * - A pair with the tag `not-run` has no time, so it does not count. A pair of a shard with no factor counts in `unread`.
 */
export function budgetReading(shards: readonly ShardLines[], loads: readonly ShardLoad[], budget: PairBudget, boxes: ReadonlyMap<string, number>): BudgetReading {
  const loadOf = new Map(loads.map((l) => [l.shard, l]));
  const near: NearBudget[] = [];
  let over = 0;
  let under = 0;
  let unread = 0;
  for (const { shard, lines } of shards) {
    const load = loadOf.get(shard);
    for (const line of lines) {
      const size = boxes.get(line.input);
      if (line.tag === "not-run" || line.cause !== undefined || size === undefined) continue;
      if (load?.low === undefined || load.high === undefined) {
        unread += 1;
        continue;
      }
      const budgetMs = pairBudgetMs(budget, size);
      const overrun = line.tag === "over-budget";
      if (overrun ? load.high > 1 : line.wallMs / load.low >= budgetMs) near.push({ shard, input: line.input, pair: line.strategy, wallMs: line.wallMs, budgetMs, overrun });
      else if (overrun) over += 1;
      else under += 1;
    }
  }
  return { near, over, under, unread };
}

/** This function gives the text of the load for the report. It names each shard with no factor, and it tells when the times of two runs do not compare. */
export function shardLoadMarkdown(file: ShardLoadFile, top = 20): string {
  const lines = ["## The load of each shard", "", `The control is the router \`${file.control}\`. A factor of 1.6 is a shard that took 1.6 times the usual time of the run.`, "", "| Shard | Factor | Quartiles | Keys |", "|---:|---:|---|---:|"];
  for (const s of file.shards) lines.push(`| ${s.shard} | ${s.factor?.toFixed(2) ?? "none"} | ${s.low === undefined || s.high === undefined ? (s.reason ?? "") : `${s.low.toFixed(2)} to ${s.high.toFixed(2)}`} | ${s.keys} |`);
  if (file.pairs !== undefined) {
    const { near, over, under, unread } = file.pairs;
    lines.push("", `With the budget \`${file.budget}\`, ${near.length} pairs are near the budget, so their result is not a verdict. ${over} overruns and ${under} finished pairs keep their result on the usual load. ${unread} pairs are in a shard with no factor.`);
    if (near.length > 0) {
      lines.push("", "| Shard | Input | Pair | Time (s) | Budget (s) |", "|---:|---|---|---:|---:|");
      for (const p of near.slice(0, top)) lines.push(`| ${p.shard} | ${p.input} | ${p.pair} | ${p.overrun ? "at least " : ""}${(p.wallMs / 1000).toFixed(0)} | ${(p.budgetMs / 1000).toFixed(0)} |`);
      if (near.length > top) lines.push("", `The file \`shard-load.json\` has the other ${near.length - top} pairs.`);
    }
  }
  if (file.base !== undefined) {
    lines.push("", file.base.factor === undefined
      ? `The times of this run and of the base run do not compare: ${file.base.reason}`
      : `This run took ${file.base.factor.toFixed(2)} times the time of the base run (quartiles ${file.base.low.toFixed(2)} to ${file.base.high.toFixed(2)}, ${file.base.keys} keys). Divide a time of this run by the factor before you compare it.`);
  }
  return lines.join("\n") + "\n";
}

/** This function gives the file `shard-load.json` of a run from its pair lines. */
export function shardLoadFile(run: { readonly stamp: string; readonly shards: readonly ShardLines[]; readonly boxes: ReadonlyMap<string, number>; readonly budget?: PairBudget; readonly base?: readonly PairLine[] }): ShardLoadFile {
  const shards = shardLoads(run.shards, run.boxes);
  return {
    format: SHARD_LOAD_FORMAT,
    stamp: run.stamp,
    control: CONTROL_ROUTER,
    shards,
    ...(run.budget === undefined ? {} : { budget: run.budget.text, pairs: budgetReading(run.shards, shards, run.budget, run.boxes) }),
    ...(run.base === undefined ? {} : { base: runLoad(run.base, run.shards.flatMap((s) => s.lines)) }),
  };
}
