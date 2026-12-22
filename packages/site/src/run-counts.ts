// The counts of the compare page, at build time. The counts come from the rows of the runs, and the denominators come from the registries of the pinned engines.
// No list of the site is a source.
import type { CompareCounts, EngineCount } from "./compare-counts.ts";
import type { JointData } from "./data.ts";
import { coverageRun, type CountSources } from "./kpi.ts";

/** The names of the registry of each pinned engine, and the version of each engine. */
export interface PinnedEngines {
  readonly names: { readonly packing: readonly string[]; readonly highways: readonly string[] };
  readonly versions: Readonly<Record<string, string>>;
}

/**
 * This function tells why a strategy of the pinned registry has no result.
 * A run of another engine version says so, because the strategy can be newer than the run.
 */
function reasonOf(engine: string, used: string, pinned: string): string {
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
    const excluded = names.filter((name) => !measured.has(name)).map((name) => ({ name, reason: reasonOf(engine, used, version) }));
    return { engine, noun, measured: names.length - excluded.length, of: names.length, pinned: version, used, excluded };
  };
  return { run: run.run, date: run.date, pairs: run.pairs, engines: [count("packing", "packers", sources.packers), count("highways", "routers", sources.routers)] };
}
