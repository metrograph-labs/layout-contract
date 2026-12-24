// The counts of the compare page, at build time. The counts come from the rows of the runs, and the denominators come from the registries of the pinned engines.
// No list of the site is a source.
import { PACK_NEEDS, type PackSkip } from "./catalog.ts";
import type { CompareCounts, EngineCount } from "./compare-counts.ts";
import { type JointData, skippedPacks } from "./data.ts";
import { coverageRun, type CountSources } from "./kpi.ts";

/** The names of the registry of each pinned engine, and the version of each engine. */
export interface PinnedEngines {
  readonly names: { readonly packing: readonly string[]; readonly highways: readonly string[] };
  readonly versions: Readonly<Record<string, string>>;
}

/**
 * This function tells why a strategy of the pinned registry has no result.
 * A packer that the run skipped on each input has rows, so its reason is the skip and the inputs that it needs.
 * A run of another engine version says so, because the strategy can be newer than the run.
 */
function reasonOf(engine: string, name: string, skipped: boolean, used: string, pinned: string): string {
  if (skipped) return `The run skipped each of its inputs. ${PACK_NEEDS[name] ?? "It does not support an input of this run."}`;
  return used === pinned ? `The run has the same version of ${engine}, and it has no row of this strategy.` : `The run used ${engine} ${used}, and this site uses ${pinned}. The run has no row of this strategy.`;
}

/**
 * This function gives the counts of the compare. It gives undefined when no joint run exists.
 *
 * @param files - The data files of `data/joint/`.
 * @param sources - The names with a result, from `countSources`.
 * @param pinned - The registries and the versions of the engines in the build.
 */
export function compareCounts(files: readonly JointData[], sources: CountSources, pinned: PinnedEngines): CompareCounts | undefined {
  const run = coverageRun(files);
  if (run === undefined) return undefined;
  const count = (engine: EngineCount["engine"], noun: string, found: CountSources["packers"]): EngineCount => {
    const measured = new Set(found.map((source) => source.name));
    const names = [...new Set(pinned.names[engine])];
    const [used, version] = [run.versions[engine] ?? "?", pinned.versions[engine] ?? "?"];
    const skipped = new Set(engine === "packing" ? skippedPacks(run) : []);
    const excluded = names.filter((name) => !measured.has(name)).map((name) => ({ name, reason: reasonOf(engine, name, skipped.has(name), used, version) }));
    return { engine, noun, measured: names.length - excluded.length, of: names.length, pinned: version, used, excluded };
  };
  return { run: run.run, date: run.date, pairs: run.pairs, engines: [count("packing", "packers", sources.packers), count("highways", "routers", sources.routers)] };
}

/**
 * This function gives the exceptions of the coverage: the packers of `PACK_NEEDS` that still have no result at the engines of the newest full run.
 * A shape run gives them a result. Then they are no exception, and the data of that run can land with no change to a list.
 *
 * @param skips - The entries that the newest full run skipped on each input, from `packSkips`.
 */
export function shapeExceptions(skips: readonly PackSkip[]): Record<string, string> {
  const waits = new Set(skips.filter((skip) => skip.last?.current !== true).map((skip) => skip.id));
  return Object.fromEntries(Object.entries(PACK_NEEDS).filter(([id]) => waits.has(id)));
}

/**
 * This function gives the faults of the coverage of the runs, as text. An empty list tells that the data can land.
 *
 * - A strategy of the registry with no result is a fault, but for a named exception.
 * - An exception with a result is a fault too, so the list of the exceptions stays short.
 * - An engine whose run has another version gives no fault, because the registry of the pinned version can hold newer strategies.
 *
 * @param counts - The counts of the compare, from `compareCounts`.
 * @param exceptions - The reason of each named exception, by the id of the strategy.
 */
export function coverageFaults(counts: CompareCounts, exceptions: Readonly<Record<string, string>>): string[] {
  const out: string[] = [];
  for (const e of counts.engines) {
    if (e.used !== e.pinned) continue;
    const lost = e.excluded.map((x) => x.name);
    for (const name of lost) if (!Object.hasOwn(exceptions, name)) out.push(`${name} of ${e.engine} ${e.used} has no result, and no exception names it`);
  }
  // An exception that no engine lacks has a result now, or it is not a strategy. A run of another version tells nothing about it.
  if (counts.engines.some((e) => e.used !== e.pinned)) return out;
  const lacking = new Set(counts.engines.flatMap((e) => e.excluded.map((x) => x.name)));
  for (const name of Object.keys(exceptions)) if (!lacking.has(name)) out.push(`the exception ${name} has a result, or no engine has it`);
  return out;
}
