/**
 * The choice of the weekly run of the joint benchmark whose data the site shows, and the stamps of that run (L162).
 * The script `scripts/weekly-data.ts` reads GitHub and writes the files. This file has no I/O.
 */

import type { DataStamps } from "@mark1russell7/site-pages";
import type { JointData } from "./data.ts";
import { FIRST_RUNS } from "./first-runs.ts";
import { ENGINE_SCOPE } from "./kpi.ts";
import { FULL_TITLE } from "./release-run.ts";

/** The engines whose versions the site shows with a run. */
const ENGINES = ["highways", "packing"] as const;

/** The age in days at which the committed run is near the end of its CI artifacts. GitHub keeps them for 90 days. */
export const SOURCE_DAYS = 60;

/** The most runs that one start of the script reads. A run with no good report leaves its place to the run before it. */
export const WEEKLY_LOOK = 3;

const DAY = 24 * 60 * 60 * 1000;

/** One finished run of the workflow, as `gh run list --json databaseId,createdAt,headSha,url` gives it. */
export interface WeeklyRun {
  readonly databaseId: number;
  /** The start of the run. */
  readonly createdAt: string;
  /** The commit of the run. */
  readonly headSha: string;
  readonly url: string;
}

/** One run of the list of all runs, with the fields that tell its kind. */
export interface ListedRun extends WeeklyRun {
  readonly event: string;
  readonly displayTitle: string;
}

/** The titles of the manual runs that measure as the weekly run does: the release run, and each first run with the input `weekly`. */
const WEEKLY_TITLES: ReadonlySet<string> = new Set([FULL_TITLE, ...FIRST_RUNS.filter((run) => run.inputs["weekly"] === "true").map((run) => run.title)]);

/**
 * This function tells if a run has the report and the carry of a weekly run. The schedule starts such a run each week, and the daily check starts one after a release of an engine.
 * A run of some pairs, an analysis, a confirmation and a run of a pull request are not such runs.
 */
export function isWeekly(run: Pick<ListedRun, "event" | "displayTitle">): boolean {
  return run.event === "schedule" || (run.event === "workflow_dispatch" && WEEKLY_TITLES.has(run.displayTitle));
}

/** This function gives the newest run of the stamps: the run that the pages show, and the run that the next weekly run carries from. */
export function stampedRun(stamps: DataStamps): DataStamps["pages"][number]["runs"][number] {
  const newest = stamps.pages.flatMap((p) => p.runs).sort((a, b) => Date.parse(b.date) - Date.parse(a.date))[0];
  if (newest === undefined) throw new RangeError("The stamps name no run.");
  return newest;
}

/** This function gives the weekly runs and the release runs that started after the run of the stamps, the newest run first, at most `WEEKLY_LOOK`. */
export function newerRuns(runs: readonly ListedRun[], stamps: DataStamps): ListedRun[] {
  const shown = stampedRun(stamps);
  return runs
    .filter((r) => isWeekly(r) && String(r.databaseId) !== shown.id && Date.parse(r.createdAt) > Date.parse(shown.date))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, WEEKLY_LOOK);
}

/** This function gives the versions of the engines of a run, from the field `to` of its `carry.json`. */
export function enginesOf(carry: unknown): Record<string, string> {
  const to = (carry as { readonly to?: Readonly<Record<string, unknown>> } | null)?.to;
  return Object.fromEntries(
    ENGINES.map((name) => {
      const version = to?.[name];
      if (typeof version !== "string") throw new RangeError(`The file carry.json has no version of ${name}.`);
      return [name, version];
    }),
  );
}

/**
 * This function gives the run that measured the oldest kept records of a weekly run, and its date.
 * A weekly run carries from the run `source`. When the source kept records too, the records are as old as the run before it.
 *
 * @param source - The run of the stamps at the commit of the weekly run.
 * @param data - The data file of the source, or `undefined` when the site has none.
 */
export function measuredRun(source: { readonly id: string; readonly date: string }, data: Pick<JointData, "carry"> | undefined): { readonly run: string; readonly date: string } {
  if (data?.carry !== undefined && data.carry.kept > 0) return { run: data.carry.run, date: data.carry.date };
  return { run: source.id, date: source.date.slice(0, 10) };
}

/**
 * This function puts a run in the stamp of each page, in place of the run before it.
 * It removes a run in flight that started before the new run, because the new run takes its place. It keeps the limit of each page.
 * The `hold` of a slow run goes with that run, because the freshness gate refuses a hold with no run in flight.
 */
export function withRun(stamps: DataStamps, run: WeeklyRun, engines: Readonly<Record<string, string>>): DataStamps {
  const stamp = { id: String(run.databaseId), url: run.url, date: run.createdAt, engines: Object.fromEntries(Object.entries(engines).map(([name, version]) => [`${ENGINE_SCOPE}${name}`, version])) };
  return {
    ...stamps,
    pages: stamps.pages.map((page) => {
      const { inFlight, hold, ...rest } = page;
      const open = inFlight !== undefined && Date.parse(inFlight.date) > Date.parse(run.createdAt);
      return { ...rest, runs: [stamp], ...(open ? { inFlight, ...(hold === undefined ? {} : { hold }) } : {}) };
    }),
  };
}

/** This function tells that the committed run is old. The next weekly run reads the CI artifacts of that run, and GitHub removes them. */
export function sourceWarning(stamps: DataStamps, now: Date): string | undefined {
  const shown = stampedRun(stamps);
  const days = Math.floor((now.getTime() - Date.parse(shown.date)) / DAY);
  if (days < SOURCE_DAYS) return undefined;
  return `The committed run ${shown.id} is ${days} days old. The weekly run carries from it, and GitHub removes its artifacts after 90 days. Run data:weekly and commit its files.`;
}
