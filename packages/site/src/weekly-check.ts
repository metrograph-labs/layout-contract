/**
 * The check of the weekly joint run (`docs/SITE.md`, "The check of the weekly run").
 * The freshness gate of Pages reads only `data/stamps.json`. It does not see a run that GitHub cancelled or that failed.
 * This check compares the stamps with the runs of the workflow Joint bench, so such a run shows on the day that it ends.
 * This module has no DOM, no file access and no network. The script `scripts/weekly-check.ts` reads the files.
 */

import type { DataStamps } from "@mark1russell7/site-pages";
import { isFull } from "./release-run.ts";

/** One job of a run, from the jobs API of GitHub Actions. */
export interface JointJob {
  readonly name: string;
  readonly status: string;
  /** The conclusion of a complete job, or `null` while the job waits or runs. */
  readonly conclusion: string | null;
}

/** One run of the workflow Joint bench on main, from `gh run list --json`. */
export interface JointRun {
  readonly id: string;
  /** The event that started the run: `schedule`, `workflow_dispatch` or `push`. */
  readonly event: string;
  readonly status: string;
  /** The conclusion of a complete run, or `null` while the run waits or runs. */
  readonly conclusion: string | null;
  /** The time of the start, in ISO 8601. */
  readonly created: string;
  /** The time of the last change, in ISO 8601. For a complete run it is the time of the end. */
  readonly updated: string;
  /** The title of the run. It tells a full run from a run of some pairs, an analysis and a confirmation. */
  readonly title?: string;
  /** The jobs of the run, when the script read them. */
  readonly jobs?: readonly JointJob[];
}

/** The level of a finding: an `error` fails the check, a `warning` shows in the run, a `notice` is only a line of the log. */
export type WeeklyLevel = "error" | "warning" | "notice";

/** One result of the check. */
export interface WeeklyFinding {
  readonly level: WeeklyLevel;
  /** The id of the run of the finding. */
  readonly run: string;
  readonly text: string;
}

/** The weekly schedule starts a run each 7 days. GitHub can start a scheduled run some hours late, so the check waits 2 days more. */
export const SCHEDULE_DAYS = 9;

/**
 * The data of a run that ended with success goes to the site by hand. After this count of days the check fails, so the data lands
 * well before the age limit of 14 days of the freshness gate. The age counts from the start of the run, and a weekly run takes approximately 2 days.
 */
export const IMPORT_DAYS = 3;

/** The job that gives the status check of the run. It fails when another job failed, so the check does not name it. */
const GATE_JOB = "Joint bench OK";

/** The job that joins the records into the report of the run. */
const ANALYZE_JOB = "analyze";

const BAD_JOB = new Set(["cancelled", "failure", "timed_out", "startup_failure"]);

const MS_PER_DAY = 86_400_000;

/** This function gives the ids of the runs whose jobs the check reads: each run in flight and the newest scheduled run. */
export function weeklyIds(stamps: DataStamps, runs: readonly JointRun[]): string[] {
  const ids = new Set(inFlightIds(stamps));
  const scheduled = newestScheduled(runs);
  if (scheduled !== undefined) ids.add(scheduled.id);
  return [...ids];
}

/**
 * This function compares the stamps with the runs of Joint bench on main.
 *
 * @param stamps - The content of `data/stamps.json`.
 * @param runs - The newest runs of Joint bench on main, with the jobs of the runs that `weeklyIds` names.
 * @param now - The time of the check.
 */
export function weeklyFindings(stamps: DataStamps, runs: readonly JointRun[], now: Date): WeeklyFinding[] {
  const byId = new Map(runs.map((r) => [r.id, r]));
  const findings: WeeklyFinding[] = [];
  const flights = inFlightIds(stamps);
  for (const id of flights) {
    const run = byId.get(id);
    findings.push(run === undefined ? notListed(id) : flightFinding(run, now));
  }
  const scheduled = newestScheduled(runs);
  if (scheduled !== undefined && !flights.includes(scheduled.id)) {
    const finding = scheduledFinding(scheduled, runs);
    if (finding !== undefined) findings.push(finding);
  }
  const late = scheduleLate(runs, now);
  if (late !== undefined) findings.push(late);
  return findings;
}

/** This function gives one line for each finding, with the workflow command of its level. */
export function weeklyLines(findings: readonly WeeklyFinding[]): string[] {
  return findings.map((f) => (f.level === "notice" ? f.text : `::${f.level}::${f.text}`));
}

/** This function reads the output of `gh run list --json databaseId,event,status,conclusion,createdAt,updatedAt,displayTitle`, or it gives a problem as text. */
export function readRuns(value: unknown): JointRun[] | string {
  if (!Array.isArray(value)) return "The run list is not a JSON array.";
  const runs: JointRun[] = [];
  for (const [i, item] of value.entries()) {
    const r = item as ListedRun | null;
    const id = r?.databaseId;
    if (typeof id !== "number" && typeof id !== "string") return `The run ${i} of the list has no databaseId.`;
    const { event, status, createdAt, updatedAt, conclusion, displayTitle } = r ?? {};
    const missing = Object.entries({ event, status, createdAt, updatedAt }).find(([, v]) => typeof v !== "string");
    if (missing !== undefined) return `The run ${String(id)} of the list has no ${missing[0]}.`;
    const done = typeof conclusion === "string" && conclusion !== "" ? conclusion : null;
    runs.push({ id: String(id), event: String(event), status: String(status), conclusion: done, created: String(createdAt), updated: String(updatedAt), ...(typeof displayTitle === "string" ? { title: displayTitle } : {}) });
  }
  return runs;
}

/** This function reads the response of the jobs API of GitHub Actions (`/actions/runs/<id>/jobs`), or it gives a problem as text. */
export function readJobs(value: unknown): JointJob[] | string {
  const jobs = (value as { jobs?: unknown } | null)?.jobs;
  if (!Array.isArray(jobs)) return "The jobs response has no list jobs.";
  const out: JointJob[] = [];
  for (const [i, item] of jobs.entries()) {
    const j = item as { readonly name?: unknown; readonly status?: unknown; readonly conclusion?: unknown } | null;
    if (typeof j?.name !== "string" || typeof j.status !== "string") return `The job ${i} of the response has no name or no status.`;
    out.push({ name: j.name, status: j.status, conclusion: typeof j.conclusion === "string" ? j.conclusion : null });
  }
  return out;
}

/** The fields of one run of `gh run list --json`, before the check of their types. */
interface ListedRun {
  readonly databaseId?: unknown;
  readonly event?: unknown;
  readonly status?: unknown;
  readonly conclusion?: unknown;
  readonly createdAt?: unknown;
  readonly updatedAt?: unknown;
  readonly displayTitle?: unknown;
}

function inFlightIds(stamps: DataStamps): string[] {
  return [...new Set(stamps.pages.flatMap((p) => (p.inFlight === undefined ? [] : [p.inFlight.id])))];
}

/** This function tells if a run gives data for the site. A list with no titles counts each manual run. */
function givesData(run: JointRun): boolean {
  return isFull({ event: run.event, title: run.title ?? "" });
}

function newestScheduled(runs: readonly JointRun[]): JointRun | undefined {
  return newest(runs.filter((r) => r.event === "schedule"));
}

function newest(runs: readonly JointRun[]): JointRun | undefined {
  return [...runs].sort((a, b) => b.created.localeCompare(a.created))[0];
}

function notListed(id: string): WeeklyFinding {
  return { level: "error", run: id, text: `The run in flight ${id} is not one of the newest runs of Joint bench on main. Stamp the run that is in flight, or remove inFlight.` };
}

/** This function gives the names of the jobs that ended badly, with their conclusions. */
function badJobs(run: JointRun): string[] {
  return (run.jobs ?? []).filter((j) => j.name !== GATE_JOB && j.conclusion !== null && BAD_JOB.has(j.conclusion)).map((j) => `${j.name} (${j.conclusion})`);
}

/** This function tells what a person can do with a run that ended without success. */
function nextStep(run: JointRun): string {
  if (run.jobs === undefined) return "The check did not read its jobs.";
  const analyzed = run.jobs.some((j) => j.name === ANALYZE_JOB && j.conclusion === "success");
  return analyzed
    ? "Its job analyze passed, so its report (the artifact joint-report) can still give the site data."
    : `Start a resume run (the input resume-run ${run.id}) for the missing pairs, and stamp it as in flight.`;
}

function jobsPart(run: JointRun): string {
  const bad = badJobs(run);
  return bad.length === 0 ? "" : ` The jobs that ended badly: ${bad.join(", ")}.`;
}

function flightFinding(run: JointRun, now: Date): WeeklyFinding {
  if (run.status !== "completed") {
    const bad = badJobs(run);
    if (bad.length > 0) return { level: "error", run: run.id, text: `The run in flight ${run.id} has not ended, and the run will not end with success.${jobsPart(run)}` };
    return { level: "notice", run: run.id, text: `The run in flight ${run.id} started at ${run.created} and has not ended.` };
  }
  if (run.conclusion === "success") {
    const days = (now.getTime() - Date.parse(run.updated)) / MS_PER_DAY;
    const level: WeeklyLevel = days > IMPORT_DAYS ? "error" : "warning";
    return { level, run: run.id, text: `The run in flight ${run.id} ended with success at ${run.updated}, ${days.toFixed(1)} days ago. Put its data on the site (docs/SITE.md), and move the run from inFlight to runs.` };
  }
  return { level: "error", run: run.id, text: `The run in flight ${run.id} ended at ${run.updated} with the conclusion ${String(run.conclusion)}.${jobsPart(run)} ${nextStep(run)}` };
}

function scheduledFinding(run: JointRun, runs: readonly JointRun[]): WeeklyFinding | undefined {
  if (run.status !== "completed") {
    const bad = badJobs(run);
    if (bad.length === 0) return undefined;
    return { level: "error", run: run.id, text: `The scheduled run ${run.id} has not ended, and the run will not end with success.${jobsPart(run)}` };
  }
  if (run.conclusion === "success") return undefined;
  // A later full run that ended with success gives data of the same week, so the failed run does not fail the check.
  // A run of a push, a run of some pairs, an analysis and a confirmation give no data for the site.
  const later = runs.find((r) => givesData(r) && r.created > run.created && r.status === "completed" && r.conclusion === "success");
  if (later !== undefined) return { level: "notice", run: run.id, text: `The scheduled run ${run.id} ended with the conclusion ${String(run.conclusion)}. The later run ${later.id} ended with success.` };
  return { level: "error", run: run.id, text: `The scheduled run ${run.id} ended at ${run.updated} with the conclusion ${String(run.conclusion)}.${jobsPart(run)} ${nextStep(run)}` };
}

function scheduleLate(runs: readonly JointRun[], now: Date): WeeklyFinding | undefined {
  const last = newest(runs.filter(givesData));
  if (last === undefined) return { level: "warning", run: "", text: "The run list has no scheduled or manual run of Joint bench on main." };
  const days = (now.getTime() - Date.parse(last.created)) / MS_PER_DAY;
  if (days <= SCHEDULE_DAYS) return undefined;
  return { level: "warning", run: last.id, text: `The newest run of Joint bench on main started at ${last.created}, ${days.toFixed(1)} days ago. The weekly schedule starts a run each 7 days.` };
}
