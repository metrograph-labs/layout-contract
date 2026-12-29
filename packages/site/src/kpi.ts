// The numbers of the file `kpi.json` of the site. Each value comes from the joint data or the catalog of the build.
// So no reader copies a number from a page, and no number has a person as its source.
import { pairId, partsOfPair } from "@layout-contract/joint/pair-id";
import { spaceSize, type StrategySpace } from "@mark1russell7/layout-contract";
import { compareVersions, latestAt, MAX_MINORS_BEHIND, minorsBehind, parseVersion } from "@mark1russell7/site-pages";
import type { JointCatalog, PackSkip } from "./catalog.ts";
import { latestFull, latestJoint, newestFirst, runKind, shownAge, skippedPacks, type JointData, type RunKind } from "./data.ts";
import { explorerShown, type ResponseFile } from "./response-data.ts";

/** The npm scope of the engines of a joint run. */
export const ENGINE_SCOPE = "@mark1russell7/";

/** The name of the project in the file. */
export const KPI_PROJECT = "layout-contract";

/** One planned value of a measure, with the date for it as YYYY-MM-DD. */
export interface SiteTarget {
  readonly value: number;
  readonly by: string;
}

/** One measure of the file. Each measure has `targets` or `noTarget`, and a test holds this rule. */
export interface SiteMeasure {
  readonly id: string;
  readonly value: number;
  readonly unit?: string;
  /** The time of the data of this measure. A measure of the run and a measure of the build have different times. */
  readonly at: string;
  /** The planned values, in the order of their dates. A missed date stays in the list, so the gap stays in view. */
  targets?: SiteTarget[];
  /** The reason that the measure has no target. */
  readonly noTarget?: string;
}

/** The dates of the targets. `docs/SITE.md` gives the reason of each one ("The targets of the measures"). */
export const TARGET_DATES = Object.freeze({
  /** The date of the plan of the routers and the engines in `docs/ROADMAP.md` (L131). */
  engines: "2026-11-20",
  /** One short run on `joint-v3` gives the last packers a result. */
  packers: "2027-01-15",
  /** The first power of ten of the pairs, at 300 more pairs in each weekly run. */
  pairsFirst: "2027-01-31",
  /** Each pair of the two catalogs, at the same rate. */
  pairsAll: "2027-03-31",
  /** The page shows the coverage at each read. */
  coverage: "2026-12-31",
  /** The records of the weekly run of 2026-12-21 gave the first file of the explorer. */
  explorer: "2026-12-31",
});

/** The first power of ten of the count of the covered pairs above the 370 pairs of 2026-12-22. */
export const PAIRS_FIRST_RUNG = 1000;

/** The reasons of the measures that have no target. */
const NO_TARGET = Object.freeze({
  runSize: "This count is the size of the shown data. The plan is on pairs-covered.",
  packers: "This count follows the registry of packing. The plan is on packers-without-result.",
  denominator: "This count is the denominator of another measure. It follows the registry of each engine.",
  releases: "The plan is on engines-current. An engine with no release behind counts there.",
  configs: "This count follows the declared params of the engines. A larger space is not better by itself.",
});

/** This function gives the targets of the covered pairs: the first power of ten, then each pair. A small catalog has only the last one. */
function pairTargets(all: number): SiteTarget[] {
  const last = { value: all, by: TARGET_DATES.pairsAll };
  return all > PAIRS_FIRST_RUNG ? [{ value: PAIRS_FIRST_RUNG, by: TARGET_DATES.pairsFirst }, last] : [last];
}

/** The input of the writer of `kpi.json`. */
export interface SiteKpi {
  readonly project: string;
  /** The time of the joint data: the date of the newest joint run. It is not the time of the build. The age of the data reads it. */
  readonly at: string;
  /** The build stops for a measure with no target and no reason, and for a target list with no date to reach. */
  readonly requireTargets: true;
  measures: SiteMeasure[];
}

/** The parts of the catalog that the measures read. */
export type KpiCatalog = Pick<JointCatalog, "about">;

/** One bench entry: its id in the run, and the strategy of `packing` that it uses. */
export interface BenchEntry {
  readonly id: string;
  readonly strategy: string;
}

/** One engine of a run beside its newest stable version on npm. */
export interface EngineOnNpm {
  /** The name of the engine in the run, for example `packing`. */
  readonly engine: string;
  /** The version that the run used. */
  readonly used: string;
  /** The newest stable version on npm. */
  readonly latest: string;
  /** The number of stable versions on npm after the version that the run used. */
  readonly behind: number;
  /** The number of minor versions from the version of the run to the newest one (`minorsBehind`). */
  readonly minors: number;
}

/** One version of a package on npm, with the time of its publication, from `npmPublishTimes`. */
export interface NpmVersion {
  readonly name: string;
  readonly version: string;
  readonly date: string;
}

/** The engines of a run beside npm at the start of that run. A later release does not change this read. */
export interface StartRead {
  /** The start of the run. */
  readonly at: string;
  /** Each engine with the newest stable version that npm had at the start. */
  readonly engines: readonly { readonly engine: string; readonly used: string; readonly latest: string }[];
  /** The count of the engines that were at most `MAX_MINORS_BEHIND` minor versions behind at the start, as the freshness gate counts them. */
  readonly within: number;
}

/**
 * The read of the sweep coverage of one build, from the branch `sweep-data`.
 * `shown` is true when the page shows a week view with its engine steps (`weekShown`). `night` is the latest night of the trend.
 */
export interface SweepRead {
  readonly shown: boolean;
  readonly night: string;
}

/** The read of npm of one build, with its time. */
export interface NpmRead {
  readonly at: string;
  readonly engines: readonly EngineOnNpm[];
  /** The read of the start of the run. It is undefined for a run before `START_MEASURE_FROM`. */
  readonly start?: StartRead;
}

/** The measure `engines-current-at-start` reads only the runs that started at this time or later. The stated hold of the engine versions ended then. */
export const START_MEASURE_FROM = "2026-11-17T00:00:00Z";

/**
 * This function puts the engines of a run beside npm at the start of the run.
 * It gives undefined for a run that started before `START_MEASURE_FROM`, and when npm had no version of an engine at the start. No other value takes its place.
 *
 * @param run - The start of the run and the version of each engine.
 * @param times - The versions on npm with their times.
 */
export function startRead(run: { readonly at: string; readonly versions: Readonly<Record<string, string>> }, times: readonly NpmVersion[]): StartRead | undefined {
  if (!(Date.parse(run.at) >= Date.parse(START_MEASURE_FROM))) return undefined;
  const engines: { engine: string; used: string; latest: string }[] = [];
  for (const [engine, used] of Object.entries(run.versions)) {
    const latest = latestAt(times, `${ENGINE_SCOPE}${engine}`, run.at);
    if (latest === undefined) return undefined;
    engines.push({ engine, used, latest });
  }
  return { at: run.at, engines, within: engines.filter((e) => minorsBehind(e.used, e.latest) <= MAX_MINORS_BEHIND).length };
}

/**
 * This function puts each engine of a run beside npm. An engine with no stable version on npm stops the build, because the engines are published packages.
 *
 * @param run - The version of each engine in the run.
 * @param times - The versions on npm, from `npmPublishTimes`.
 */
export function enginesOnNpm(run: Readonly<Record<string, string>>, times: readonly { readonly name: string; readonly version: string }[]): EngineOnNpm[] {
  return Object.entries(run).map(([engine, used]) => {
    const stable = times.filter((t) => t.name === `${ENGINE_SCOPE}${engine}` && parseVersion(t.version)?.prerelease.length === 0).map((t) => t.version);
    const latest = [...stable].sort(compareVersions).at(-1);
    if (latest === undefined) throw new RangeError(`npm has no stable version of ${ENGINE_SCOPE}${engine}.`);
    return { engine, used, latest, behind: stable.filter((version) => compareVersions(version, used) > 0).length, minors: minorsBehind(used, latest) };
  });
}

/** This function counts the engines of the run that have the newest version on npm. So the count falls when an engine has a release after the run. */
export function enginesCurrent(engines: readonly EngineOnNpm[]): number {
  return engines.filter((engine) => engine.used === engine.latest).length;
}

/**
 * This function tells if a failed read of npm stops a build. A scheduled build stops when the file of the last deploy also has no read of npm.
 * So one fault of the registry passes, and a read that stays broken does not stay hidden.
 * A last file that did not load or does not parse tells nothing, so it passes.
 *
 * @param event - The event of the build, from `GITHUB_EVENT_NAME`.
 * @param lastKpi - The bytes of `kpi.json` of the last deploy, or `undefined` when they did not load.
 */
export function failedReadStops(event: string | undefined, lastKpi: string | undefined): boolean {
  if (event !== "schedule" || lastKpi === undefined) return false;
  try {
    const file = JSON.parse(lastKpi) as { readonly measures?: readonly { readonly id: string }[] };
    return Array.isArray(file.measures) && !file.measures.some((m) => m.id === "engines-current");
  } catch {
    return false;
  }
}

/**
 * This function gives the measures that read npm. Each one has the time of the read, because npm can change with no commit here.
 * The measure `engines-current-at-start` has the time of the start of the run, because no later release changes it.
 */
function npmMeasures(npm: NpmRead): SiteMeasure[] {
  return [
    { id: "engines-current", value: enginesCurrent(npm.engines), unit: "engines", at: npm.at, targets: [{ value: npm.engines.length, by: TARGET_DATES.engines }] },
    ...npm.engines.map((engine) => ({ id: `engine-releases-behind-${engine.engine}`, value: engine.behind, unit: "releases", at: npm.at, noTarget: NO_TARGET.releases })),
    ...(npm.start === undefined ? [] : [{ id: "engines-current-at-start", value: npm.start.within, unit: "engines", at: npm.start.at, targets: [{ value: npm.start.engines.length, by: TARGET_DATES.engines }] }]),
  ];
}

/** This function counts the strategies of the catalog with a result in the run. One bench entry with a result is enough for its strategy. */
export function packersMeasured(run: JointData, catalog: KpiCatalog, entries: readonly BenchEntry[]): number {
  return packersOf(run, catalog, entries).length;
}

/** This function gives the strategies of the catalog with a result in the run. A packer that skipped each input has a row, but no result. */
function packersOf(run: JointData, catalog: KpiCatalog, entries: readonly BenchEntry[]): string[] {
  const strategyOf = new Map(entries.map((entry) => [entry.id, entry.strategy]));
  const skipped = new Set(skippedPacks(run));
  const measured = new Set(run.stress.byPacker.filter((packer) => !skipped.has(packer.id)).map((packer) => strategyOf.get(packer.id)));
  return Object.keys(catalog.about.packing).filter((strategy) => measured.has(strategy));
}

/**
 * This function counts the routers with a row in the run that are entries of the registry of `highways`.
 * A router in a list of the site with no row does not count, because a list is not a comparison.
 * A row of a router outside the registry, for example a member form of the portfolio, does not count.
 *
 * @param run - The joint run. Its rows are the routers of `stress.byRouter`.
 * @param keyed - The names of the router and highway entries of the registry of the pinned `highways`.
 */
export function routersOnCompare(run: JointData, keyed: readonly string[]): number {
  return routersOf(run, keyed).length;
}

/** This function gives the routers with a row in the run that are entries of the registry of `highways`, each one time. */
function routersOf(run: JointData, keyed: readonly string[]): string[] {
  const names = new Set(keyed);
  return [...new Set(run.stress.byRouter.map((router) => router.id).filter((id) => names.has(id)))];
}

/**
 * This function gives the pairs of a strategy and a router with a result in the run, as `<strategy>+<router>`.
 * A pair with two entries of one strategy counts one time. A packer that skipped each input gives no pair, and a router outside the registry gives no pair.
 */
function pairsOf(run: JointData, catalog: KpiCatalog, entries: readonly BenchEntry[], keyed: readonly string[]): string[] {
  const strategyOf = new Map(entries.map((entry) => [entry.id, entry.strategy]));
  const measured = new Set(packersOf(run, catalog, entries));
  const skipped = new Set(skippedPacks(run));
  const names = new Set(keyed);
  const pairs = run.stress.ranking.flatMap((row) => row.members).flatMap((member) => {
    const { pack, router } = partsOfPair(member);
    const strategy = strategyOf.get(pack);
    return strategy === undefined || skipped.has(pack) || !measured.has(strategy) || !names.has(router) ? [] : [pairId(strategy, router)];
  });
  return [...new Set(pairs)];
}

/**
 * This function gives the newest cover run of the files, or the newest run when no file is a cover run.
 * A cover run has each strategy and each open router. So a default run after it does not lower the counts of the coverage.
 *
 * @param files - The data files of `data/joint/`.
 */
export function coverageRun(files: readonly JointData[]): JointData | undefined {
  return latestJoint(files.filter((file) => file.cover === true)) ?? latestFull(files);
}

/** The engines whose versions tell if two runs measure the same code. */
export const COVERAGE_ENGINES: readonly string[] = Object.freeze(["packing", "highways"]);

/**
 * This function gives the runs that the coverage counts: `coverageRun` and each other run with its versions of `COVERAGE_ENGINES`.
 * A run of some pairs of the cover is not a cover run. But its strategies run on the same code, so they count (L94).
 * A run of other versions does not count, because its results are of other code.
 *
 * @param files - The data files of `data/joint/`.
 */
export function coverageRuns(files: readonly JointData[]): JointData[] {
  const cover = coverageRun(files);
  if (cover === undefined) return [];
  return files.filter((file) => COVERAGE_ENGINES.every((engine) => file.versions[engine] === cover.versions[engine]));
}

/**
 * This function gives the pack entries that the newest full run skipped on each input, with the newest run that has a result of each.
 * That run can have older engines. The field `current` tells if its engines are the engines of the newest full run.
 *
 * @param files - The data files of `data/joint/`.
 */
export function packSkips(files: readonly JointData[]): PackSkip[] {
  const full = latestFull(files);
  if (full === undefined) return [];
  return skippedPacks(full).map((id) => {
    const last = latestJoint(files.filter((file) => file.stress.byPacker.some((packer) => packer.id === id) && !skippedPacks(file).includes(id)));
    if (last === undefined) return { id };
    const current = COVERAGE_ENGINES.every((engine) => last.versions[engine] === full.versions[engine]);
    return { id, last: { run: last.run, date: last.date, corpus: last.corpus, versions: last.versions, current } };
  });
}

/** The run that gives one counted name: the newest run of the count with a result of the name. */
export interface CountSource {
  readonly name: string;
  readonly run: string;
  readonly corpus: string;
  readonly date: string;
  /** The kind of the run, so a name of a short run does not read as a result of the full run (L132). */
  readonly kind: RunKind;
}

/** A count over some runs, with the time of its oldest part. */
export interface CoverageCount {
  readonly value: number;
  readonly at: string;
  /** One source for each counted name, in the order of the names. So a name of another corpus shows its corpus (L140). */
  readonly sources: readonly CountSource[];
}

/**
 * This function counts the names that each run gives, each name one time. The time is the date of the oldest part of the count.
 * The part of a name is the newest run that gives it. So the time shows the age of the oldest result in the count.
 *
 * @param runs - The runs of `coverageRuns`.
 * @param namesOf - The names that a run gives.
 * @param fallback - The time of a count with no name.
 */
export function countOverRuns(runs: readonly JointData[], namesOf: (run: JointData) => readonly string[], fallback: string): CoverageCount {
  const newest = new Map<string, JointData>();
  for (const run of newestFirst(runs)) {
    for (const name of namesOf(run)) if (!newest.has(name)) newest.set(name, run);
  }
  if (newest.size === 0) return { value: 0, at: fallback, sources: [] };
  const sources = [...newest.entries()]
    .map(([name, run]): CountSource => ({ name, run: run.run, corpus: run.corpus, date: run.date, kind: runKind(run) }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { value: newest.size, at: `${sources.map((source) => source.date).sort()[0]!}T00:00:00Z`, sources };
}

/** The format of the file `kpi-sources.json`. */
export const COUNT_SOURCES_SCHEMA = "kpi-sources/1";

/** The sources of the measures packers-measured and routers-on-compare: for each counted name, its run and its corpus (L140). */
export interface CountSources {
  readonly schema: typeof COUNT_SOURCES_SCHEMA;
  readonly packers: readonly CountSource[];
  readonly routers: readonly CountSource[];
}

/**
 * This function gives the source of each name that packers-measured and routers-on-compare count.
 * The file `kpi-sources.json` and the joint section of the home page show them. So a join of runs of two corpora is shown, not implied.
 *
 * @param files - The data files of `data/joint/`.
 * @param catalog - The catalog of the build.
 * @param entries - The bench entries of the joint package.
 * @param keyed - The names of the router and highway entries of the registry of the pinned `highways`.
 */
export function countSources(files: readonly JointData[], catalog: KpiCatalog, entries: readonly BenchEntry[], keyed: readonly string[]): CountSources {
  const runs = coverageRuns(files);
  return {
    schema: COUNT_SOURCES_SCHEMA,
    packers: countOverRuns(runs, (r) => packersOf(r, catalog, entries), "").sources,
    routers: countOverRuns(runs, (r) => routersOf(r, keyed), "").sources,
  };
}

/**
 * This function gives the input of the writer. It gives undefined when no joint run exists, because the time of the data is then not known.
 * The time of the file is the date of the oldest pair that the page shows (`shownAge`, L132). So a short run does not make old pairs read as new.
 * The measure pairs-shown counts those pairs, with the date of the median pair. The pairs come from `coverageRun`, with its date.
 * The packers and the routers count each run of `coverageRuns`, with the date of the oldest part of the count.
 * So a new date beside old coverage does not read as new coverage.
 * The measure packers-without-result counts the other strategies of the registry of the build. Its target is 0.
 * The measure pairs-covered counts the pairs of a strategy and a keyed router with a result in these runs. The measure pairs-keyed is the count of all such pairs.
 *
 * @param files - The data files of `data/joint/`.
 * @param catalog - The catalog of the build.
 * @param npm - The read of npm of this build. Without it, the file has no measure that reads npm, because an old value is not a measure.
 * @param entries - The bench entries of the joint package.
 * @param commitAt - The time of the commit of the build, in UTC. The registry of the build has this time, so an old run does not age it.
 * @param keyed - The names of the router and highway entries of the registry of the pinned `highways`, from `keyedRouterNames`.
 */
export function siteKpiInput(
  files: readonly JointData[],
  catalog: KpiCatalog,
  npm: NpmRead | undefined,
  entries: readonly BenchEntry[],
  commitAt: string,
  keyed: readonly string[],
  sweep?: SweepRead,
): SiteKpi | undefined {
  const run = latestFull(files);
  const age = shownAge(files);
  if (run === undefined || age === undefined) return undefined;
  const cover = coverageRun(files) ?? run;
  const coverAt = `${cover.date}T00:00:00Z`;
  const runs = coverageRuns(files);
  const packers = countOverRuns(runs, (r) => packersOf(r, catalog, entries), coverAt);
  const routers = countOverRuns(runs, (r) => routersOf(r, keyed), coverAt);
  const pairs = countOverRuns(runs, (r) => pairsOf(r, catalog, entries, keyed), coverAt);
  const keyedRouters = new Set(keyed).size;
  const keyedPairs = Object.keys(catalog.about.packing).length * keyedRouters;
  return {
    project: KPI_PROJECT,
    at: `${age.oldest}T00:00:00Z`,
    requireTargets: true,
    measures: [
      { id: "pairs-in-run", value: cover.pairs, unit: "pairs", at: coverAt, noTarget: NO_TARGET.runSize },
      { id: "pairs-shown", value: age.pairs, unit: "pairs", at: `${age.median}T00:00:00Z`, noTarget: NO_TARGET.runSize },
      { id: "packers-measured", value: packers.value, unit: "packers", at: packers.at, noTarget: NO_TARGET.packers },
      { id: "packers-without-result", value: Object.keys(catalog.about.packing).length - packers.value, unit: "packers", at: commitAt, targets: [{ value: 0, by: TARGET_DATES.packers }] },
      { id: "routers-on-compare", value: routers.value, unit: "routers", at: routers.at, targets: [{ value: keyedRouters, by: TARGET_DATES.engines }] },
      { id: "routers-keyed", value: keyedRouters, unit: "routers", at: commitAt, noTarget: NO_TARGET.denominator },
      { id: "pairs-covered", value: pairs.value, unit: "pairs", at: pairs.at, targets: pairTargets(keyedPairs) },
      { id: "pairs-keyed", value: keyedPairs, unit: "pairs", at: commitAt, noTarget: NO_TARGET.denominator },
      ...(npm === undefined ? [] : npmMeasures(npm)),
      ...(sweep === undefined ? [] : [{ id: "coverage-shown", value: sweep.shown ? 1 : 0, at: `${sweep.night}T00:00:00Z`, targets: [{ value: 1, by: TARGET_DATES.coverage }] }]),
    ],
  };
}

/**
 * This function gives the measure `explorer-live`. It is 1 when the response explorer shows points, a fit and its held-out error, and 0 when it does not.
 *
 * @param newest - The newest file of `data/response/`, or `undefined` before the first file.
 * @param commitAt - The time of the commit of the build. It is the time of the measure before the first file.
 */
export function explorerMeasure(newest: Pick<ResponseFile, "record" | "date"> | undefined, commitAt: string): SiteMeasure {
  return { id: "explorer-live", value: explorerShown(newest) ? 1 : 0, at: newest === undefined ? commitAt : `${newest.date}T00:00:00Z`, targets: [{ value: 1, by: TARGET_DATES.explorer }] };
}

/** One data file of `data/spaces/`, with the schema `site-space/1`: the strategy space of an engine, its source and its date. */
export interface SpaceFile {
  readonly schema: "site-space/1";
  /** The package and the version of the space, for example `packing 0.10.2`. */
  readonly source: string;
  readonly date: string;
  readonly space: StrategySpace;
}

/** The count of the levels of each numeric param in the config counts. The examples of `docs/STRATEGY-SPACE.md` use 3 levels. */
export const SPACE_LEVELS = 3;

/**
 * This function gives the config counts of the stored engine spaces (L148). No count has a target.
 * The measure `space-configs-<engine>` counts the configs of a grid without a meta option, with `SPACE_LEVELS` levels.
 * The measure `space-configs-product` counts the pairs of the two spaces, with the date of the older file.
 * A count above `Number.MAX_SAFE_INTEGER` is the nearest number.
 */
export function spaceConfigMeasures(files: readonly SpaceFile[]): SiteMeasure[] {
  const counts = files.map((f) => ({ engine: f.space.engine, base: spaceSize(f.space, { levels: SPACE_LEVELS }).base, at: `${f.date}T00:00:00Z` }));
  const measures: SiteMeasure[] = counts.map((c) => ({ id: `space-configs-${c.engine}`, value: Number(c.base), unit: "configs", at: c.at, noTarget: NO_TARGET.configs }));
  if (counts.length >= 2) {
    const product = counts.reduce((p, c) => p * c.base, 1n);
    measures.push({ id: "space-configs-product", value: Number(product), unit: "configs", at: counts.map((c) => c.at).sort()[0]!, noTarget: NO_TARGET.configs });
  }
  return measures;
}
