/**
 * The rule of the release run (`docs/SITE.md`, "The run after a release of an engine").
 * A release run is a carry run on the newest release of an engine. The probes of the carry leave only the pairs whose output changed, so the run is short.
 * This module tells if a run is due. It has no file access and no network. The script `scripts/release-run.ts` reads the facts.
 */

import type { JointData } from "./data.ts";

/** An engine is current when its newest release has a run in this count of days. */
export const CURRENT_DAYS = 3;

/** The shortest time between the starts of two runs, in hours. So 4 releases in 2 days give at most 2 runs. */
export const RUN_GAP_HOURS = 24;

/** The title of the weekly run and of the release run. The title of a full run with a label starts with it. */
export const FULL_TITLE = "Joint bench";

/** The start of the title of a run of some pairs. The field `run-name` of `joint-bench.yml` writes it, so the list of the runs shows the kind of a run. */
export const SHORT_TITLE = "Joint bench, short run";

/** The title of a run that analyzes the records of an earlier run again. It measures nothing. */
export const ANALYSIS_TITLE = "Joint bench, analysis";

/** The title of a run of the confirmation. It has 6 pairs on fresh seeds, so it gives no data for the site. */
export const CONFIRM_TITLE = "Joint bench, confirmation";

/** The start of the title of each manual run that is not a full run. */
const PART_TITLES: readonly string[] = [SHORT_TITLE, ANALYSIS_TITLE, CONFIRM_TITLE];

const MS_PER_HOUR = 3_600_000;

/** The newest stable release of an engine on npm. */
export interface EngineRelease {
  /** The name of the engine in a joint run, for example `packing`. */
  readonly engine: string;
  readonly version: string;
  /** The time of the publication, in ISO 8601. */
  readonly published: string;
}

/** The version of an engine in the lock file of main. A run measures this version. */
export interface EnginePin {
  readonly version: string;
  /** The time of the commit that put the version in the lock file, in ISO 8601. */
  readonly since: string;
}

/** One run of the workflow Joint bench on main, from `gh run list --json`. */
export interface BenchRun {
  readonly id: string;
  readonly event: string;
  readonly status: string;
  /** The conclusion of a complete run, or an empty text while the run waits or runs. */
  readonly conclusion: string;
  readonly created: string;
  /** The title of the run. A list with no title gives an empty text. */
  readonly title: string;
}

/**
 * The state of the newest release of an engine:
 *
 * - `measured`: a data file of a full run on the site has this version. The file of a short run has only some pairs, so it does not count.
 * - `run-ended`: a run on this version ended with success, and its data is not on the site yet.
 * - `running`: a run on this version has not ended.
 * - `no-pin`: the lock file has an older version, so no run can measure the release.
 * - `due`: the lock file has the version, and no run has measured it.
 */
export type ReleaseState = "measured" | "run-ended" | "running" | "no-pin" | "due";

/** The newest release of an engine with its state. */
export interface ReleaseRow extends EngineRelease {
  readonly state: ReleaseState;
  /** The whole days from the publication to the read. */
  readonly days: number;
  /** This value is true when the release has no run after `CURRENT_DAYS` days. */
  readonly late: boolean;
}

/** The decision of one read: the state of each engine, and if a run starts. */
export interface ReleasePlan {
  readonly rows: readonly ReleaseRow[];
  readonly start: boolean;
  readonly reason: string;
}

/** The facts of a decision. */
export interface ReleaseFacts {
  readonly releases: readonly EngineRelease[];
  readonly pins: Readonly<Record<string, EnginePin>>;
  readonly files: readonly Pick<JointData, "versions" | "short">[];
  readonly runs: readonly BenchRun[];
  readonly now: Date;
}

/**
 * This function tells if a run is a run of the full corpus. A pull request runs only a slice, and it takes no place of a day.
 * A run of some pairs, an analysis and a confirmation are not full runs either. None of them can stand for the run of a release.
 */
export function isFull(run: Pick<BenchRun, "event" | "title">): boolean {
  if (PART_TITLES.some((title) => run.title.startsWith(title))) return false;
  return run.event === "schedule" || run.event === "workflow_dispatch";
}

/** This function reads a time. A text with no time stops the decision, because a bad time can start a run each day. */
function timeOf(text: string, what: string): number {
  const time = Date.parse(text);
  if (Number.isNaN(time)) throw new RangeError(`The time of ${what} is not a time: ${text}.`);
  return time;
}

/** This function gives the state of the newest release of one engine. */
function stateOf(release: EngineRelease, facts: ReleaseFacts, full: readonly BenchRun[]): ReleaseState {
  if (facts.files.some((file) => file.short !== true && file.versions[release.engine] === release.version)) return "measured";
  const pin = facts.pins[release.engine];
  if (pin?.version !== release.version) return "no-pin";
  const since = timeOf(pin.since, `the pin of ${release.engine}`);
  const after = full.filter((run) => timeOf(run.created, `the run ${run.id}`) >= since);
  if (after.some((run) => run.status !== "completed")) return "running";
  return after.some((run) => run.conclusion === "success") ? "run-ended" : "due";
}

/**
 * This function tells if a release run starts. It starts when the newest release of an engine is `due` and no full run is active.
 * A full run of the last `RUN_GAP_HOURS` hours also stops it. One run measures each engine of the lock file, so the gap holds for each engine.
 */
export function releasePlan(facts: ReleaseFacts): ReleasePlan {
  const full = facts.runs.filter(isFull);
  const now = facts.now.getTime();
  const rows = facts.releases.map((release): ReleaseRow => {
    const state = stateOf(release, facts, full);
    const days = Math.floor((now - timeOf(release.published, `the release ${release.engine} ${release.version}`)) / (24 * MS_PER_HOUR));
    return { ...release, state, days, late: (state === "due" || state === "no-pin") && days > CURRENT_DAYS };
  });
  const due = rows.filter((row) => row.state === "due").map((row) => `${row.engine} ${row.version}`);
  if (due.length === 0) return { rows, start: false, reason: "No release waits for a run." };
  const names = due.join(" and ");
  const active = full.find((run) => run.status !== "completed");
  if (active !== undefined) return { rows, start: false, reason: `A run waits for ${names}, because the run ${active.id} has not ended.` };
  const recent = full.find((run) => now - timeOf(run.created, `the run ${run.id}`) < RUN_GAP_HOURS * MS_PER_HOUR);
  if (recent !== undefined) return { rows, start: false, reason: `A run waits for ${names}, because the run ${recent.id} started less than ${RUN_GAP_HOURS} hours ago.` };
  return { rows, start: true, reason: `A run starts for ${names}.` };
}

const STATE_WORDS: Readonly<Record<ReleaseState, string>> = {
  measured: "has data on the site",
  "run-ended": "has a run that ended, and its data is not on the site",
  running: "has a run that has not ended",
  "no-pin": "is not in the lock file of main",
  due: "has no run",
};

/** This function gives the lines of a plan for the log. A late release is a workflow warning, so it shows on the page of the run. */
export function releaseLines(plan: ReleasePlan): string[] {
  const rows = plan.rows.map((row) => `${row.late ? "::warning::" : ""}${row.engine} ${row.version} ${STATE_WORDS[row.state]}, ${row.days} ${row.days === 1 ? "day" : "days"} after its release.`);
  return [...rows, plan.reason];
}

/** This function gives the plan of a check whose turn goes to a first run. The release waits for the next check, and the log says why. */
export function heldPlan(plan: ReleasePlan): ReleasePlan {
  if (!plan.start) return plan;
  const names = plan.rows.filter((row) => row.state === "due").map((row) => `${row.engine} ${row.version}`).join(" and ");
  return { ...plan, start: false, reason: `A run waits for ${names}, because a first run has the turn of this check.` };
}

/** This function reads the output of `gh run list --json databaseId,event,status,conclusion,createdAt,displayTitle`, or it gives a problem as text. */
export function readBenchRuns(value: unknown): BenchRun[] | string {
  if (!Array.isArray(value)) return "The run list is not a JSON array.";
  const runs: BenchRun[] = [];
  for (const [i, entry] of (value as readonly (Readonly<Record<string, unknown>> | null)[]).entries()) {
    const { databaseId, event, status, conclusion, createdAt, displayTitle } = entry ?? {};
    if (typeof databaseId !== "number" || typeof event !== "string" || typeof status !== "string" || typeof createdAt !== "string") return `The run ${i} of the list has no databaseId, event, status or createdAt.`;
    runs.push({ id: String(databaseId), event, status, conclusion: typeof conclusion === "string" ? conclusion : "", created: createdAt, title: typeof displayTitle === "string" ? displayTitle : "" });
  }
  return runs;
}
