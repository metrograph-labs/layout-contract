// The staleness read of a full run (`docs/JOINT-BENCH.md`, "The staleness read"): the list of its cases, and their runner.
// The draw of the sample, the compare and the verdict are `stalenessSample` and `stalenessVerdict` of `rigor-bench`.
import type { LayoutInput, LayoutRecord } from "@mark1russell7/layout-contract";
import { stalenessVerdict, type StalenessVerdict } from "@mark1russell7/rigor-bench";
import { auditHash, BUDGET_SKIPS } from "./carry.ts";
import { PACK_ENTRIES, pairId, pairRuns, type PackEntry, ROUTERS, type RunOptions } from "./runner.ts";
import { doneKey } from "./shard-run.ts";

/** The schema of the file `data/staleness-sample.json`. */
export const STALENESS_SCHEMA = "staleness-sample/1";

/** The time limit of a case in milliseconds. The sample counts a pair over this limit, and does not compare it. */
export const STALENESS_CASE_MS = 60_000;

/** One case of the sample, in the form of `SampleCase` of `rigor-bench`: a pack entry (`row`), a router (`column`) and an input. */
export interface StalenessCase {
  readonly case: string;
  readonly row: string;
  readonly column: string;
  readonly family: string;
  readonly input: string;
}

/** The fixed sample: its cases, the corpus of its inputs, and the seed of its draw. */
export interface StalenessSampleFile {
  readonly schema: typeof STALENESS_SCHEMA;
  readonly corpus: string;
  readonly seed: string;
  readonly cases: readonly StalenessCase[];
}

/** The result of one case in one run: the hash of its record (`auditHash`), the hash of its layout, and its time. */
export interface StalenessResult {
  readonly case: string;
  readonly hash: string;
  /** The hash of the placement and the routes (`outputHash`). A skipped case has none. */
  readonly output?: string;
  /** The reason of a skip. A case that the pack entry or the router does not support gives the same skip in each run. */
  readonly skipped?: string;
  readonly ms: number;
  /** The value `true` tells that the case is over the limit, so its hash does not count. */
  readonly over?: true;
}

/** One read for `stalenessVerdict` of `rigor-bench`, in the form of its `StalenessRead`. */
export interface StalenessCaseRead {
  readonly case: string;
  readonly base?: string;
  readonly runs?: readonly [string, string];
  readonly over?: true;
}

/** The reads of the sample, with two counts that the verdict does not have. */
export interface StalenessReads {
  readonly reads: readonly StalenessCaseRead[];
  /** The cases with a skip in the full run and in the new run. They show only that the skip stays. */
  readonly skips: readonly string[];
  /** The cases with another record hash and the same layout hash. Only their measures moved, not a box or a route. */
  readonly measuresOnly: readonly string[];
}

/** This function gives the key of a case in the records of a run (`doneKey`). */
export function stalenessKey(item: Pick<StalenessCase, "row" | "column" | "input">): string {
  return doneKey(item.input, pairId(item.row, item.column));
}

/** This function gives the result of a record. A skip for its time budget, and a time over `STALENESS_CASE_MS`, are over the limit. */
export function stalenessResult(name: string, record: LayoutRecord): StalenessResult {
  const over = record.ms > STALENESS_CASE_MS || (record.skipped !== undefined && BUDGET_SKIPS.includes(record.skipped));
  return {
    case: name,
    hash: auditHash(record),
    ...(record.outputHash === undefined ? {} : { output: record.outputHash }),
    ...(record.skipped === undefined ? {} : { skipped: record.skipped }),
    ms: record.ms,
    ...(over ? { over: true as const } : {}),
  };
}

/** This function gives the results of the full run for the cases of the sample. A record of another pair is not in the result. */
export function stalenessBase(sample: StalenessSampleFile, records: Iterable<LayoutRecord>): StalenessResult[] {
  const byKey = new Map(sample.cases.map((item) => [stalenessKey(item), item.case]));
  const out = new Map<string, StalenessResult>();
  for (const record of records) {
    const name = byKey.get(doneKey(record.input, record.strategy));
    if (name !== undefined) out.set(name, stalenessResult(name, record));
  }
  return [...out.values()];
}

/** The input of a case with its cell in the corpus. */
export interface StalenessInput {
  readonly input: LayoutInput;
  readonly cell?: Readonly<Record<string, unknown>> | undefined;
}

/** This function runs one case on the installed engines. `options.packs` can replace the pack entries. */
export function runStalenessCase(item: StalenessCase, { input, cell }: StalenessInput, options: { readonly corpus: string; readonly packs?: readonly PackEntry[] } & Pick<RunOptions, "env" | "commit">): StalenessResult {
  const pair = pairId(item.row, item.column);
  for (const { record } of pairRuns(input, cell, { ...options, pairs: [pair] })) if (record.strategy === pair) return stalenessResult(item.case, record);
  throw new RangeError(`The runner has no pair ${pair}.`);
}

/**
 * This function joins the results of the full run and of two runs on the new engine into the reads of `stalenessVerdict`.
 * A case that is over the limit in one of the three has `over: true`. A case without a result in one of the two runs has no `runs`, so the verdict counts it as missing.
 */
export function stalenessReads(sample: StalenessSampleFile, base: readonly StalenessResult[], runs: readonly [readonly StalenessResult[], readonly StalenessResult[]]): StalenessReads {
  const [old, first, second] = [base, ...runs].map((results) => new Map(results.map((r) => [r.case, r])));
  const skips: string[] = [];
  const measuresOnly: string[] = [];
  const reads = sample.cases.map(({ case: name }): StalenessCaseRead => {
    const b = old!.get(name);
    const one = first!.get(name);
    const two = second!.get(name);
    const hash = b === undefined ? {} : { base: b.hash };
    if (b?.over === true || one?.over === true || two?.over === true) return { case: name, ...hash, over: true };
    if (one === undefined || two === undefined) return { case: name, ...hash };
    if (b?.skipped !== undefined && one.skipped !== undefined) skips.push(name);
    if (b?.output !== undefined && b.hash !== one.hash && b.output === one.output) measuresOnly.push(name);
    return { case: name, ...hash, runs: [one.hash, two.hash] };
  });
  return { reads, skips, measuresOnly };
}

/** This function gives the verdict of the reads. It also names each pack entry and each router of the bench that the sample does not have. */
export function stalenessAnswer(sample: StalenessSampleFile, found: Pick<StalenessReads, "reads">): StalenessVerdict {
  return stalenessVerdict(sample.cases, found.reads, { rows: PACK_ENTRIES.map((p) => p.id), columns: ROUTERS });
}

/** This function gives the minor line of a version: the version without its patch number. For example, `0.20.3` gives `0.20`. */
const minorOf = (version: string): string => version.split(".").slice(0, 2).join(".");

/** This function gives the engines with another minor version than in the full run, each with the two versions. An empty list tells that no read is due. */
export function stalenessDue(from: Readonly<Record<string, string>>, to: Readonly<Record<string, string>>): string[] {
  return Object.keys({ ...from, ...to })
    .sort()
    .filter((name) => minorOf(from[name] ?? "") !== minorOf(to[name] ?? ""))
    .map((name) => `${name} ${from[name] ?? "none"} to ${to[name] ?? "none"}`);
}
