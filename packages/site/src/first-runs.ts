/**
 * The queue of the first runs (`docs/SITE.md`, "The first runs").
 * Some code of the bench is ready, and only its first run in CI is open. Such a run needs one start of a workflow with fixed inputs.
 * This module has these runs as data, and it tells which one starts next. It has no file access and no network. The script `scripts/release-run.ts` reads the facts.
 */

import { LANE_PACKS, LANE_ROUTERS, laneEntries, optimizeEntries, pairId, SET_V2, SET_V4, skeletonEntries } from "@layout-contract/joint/browser";
import type { JointData } from "./data.ts";
import { type BenchRun, CONFIRM_TITLE, FULL_TITLE, heldPlan, isFull, type ReleasePlan, RUN_GAP_HOURS, SHORT_TITLE } from "./release-run.ts";
import { SHAPE_TITLE, type ShapePlan, type TitledRun } from "./shape-run.ts";

/** One first run: a workflow with its inputs, and the title of the run in the list of the runs. */
export interface FirstRun {
  /** The name of the run in the log and in the docs. */
  readonly id: string;
  /** The file of the workflow in `.github/workflows/`. */
  readonly workflow: string;
  /** The title that GitHub gives the run. The rule finds the run by this text. */
  readonly title: string;
  readonly inputs: Readonly<Record<string, string>>;
  /** The corpus of the data file that the site takes from the run. Without it, a person reads the report. */
  readonly data?: string;
}

/** The count of the shards of a run of some pairs. The plan gives each shard 4 to 8 minutes. */
const PAIR_SHARDS = "16";

/** The wall minutes of the two rounds of the night on the engine spaces. A scheduled night has approximately this time. */
const NIGHT_MINUTES = "240";

/** The most tries of one first run. A run that fails each time needs a person, not a new run each day. */
export const FIRST_TRIES = 3;

const MS_PER_HOUR = 3_600_000;

/** This function gives the first run of a list of pairs. Its label is a part of its title, so two runs on one corpus have different titles. */
function pairRun(id: string, corpus: string, pairs: readonly string[], more: Pick<FirstRun, "data"> = {}): FirstRun {
  return {
    id,
    workflow: "joint-bench.yml",
    title: `${SHORT_TITLE} on ${corpus}, ${id}`,
    inputs: { corpus, pairs: pairs.join(","), "pair-budget": "5", shards: PAIR_SHARDS, label: id },
    ...more,
  };
}

/** This function gives the pairs of the claims K1 to K9: each skeleton pair, and two lane pairs with a margin for each side. The bench adds the base pairs. */
function skeletonPairs(): string[] {
  const sides = laneEntries().filter(({ variant, pack, router }) => variant.mode === "sides" && variant.passes === 1 && router === "corners" && ["maxrects-cp", "rows"].includes(pack));
  return [...skeletonEntries(), ...sides].map((entry) => pairId(entry.id, entry.router));
}

/**
 * The first runs, in the order of their starts. A short run comes before a long run.
 * Remove a run from the list when the docs have its result. The rule does not start a run that ended with success again, for as long as GitHub lists it.
 */
export const FIRST_RUNS: readonly FirstRun[] = Object.freeze([
  pairRun("optimizer", SET_V2, optimizeEntries().map((e) => pairId(e.id, e.router))),
  pairRun("skeletons", SET_V2, skeletonPairs()),
  { id: "engine spaces", workflow: "sweep.yml", title: "Sweep, space engines", inputs: { space: "engines", "budget-minutes": NIGHT_MINUTES } },
  { id: "confirmation", workflow: "joint-bench.yml", title: CONFIRM_TITLE, inputs: { confirm: "true" } },
  { id: "promotion", workflow: "promotion.yml", title: "Promotion", inputs: {} },
  { id: "vectors", workflow: "vectors.yml", title: "Vectors", inputs: { set: "large" } },
  pairRun("recorded sizes", SET_V4, LANE_PACKS.flatMap((pack) => LANE_ROUTERS.map((router) => pairId(pack, router))), { data: SET_V4 }),
  { id: "one timed run", workflow: "joint-bench.yml", title: "Joint bench, one timed run", inputs: { weekly: "true", "one-run": "true", label: "one timed run" } },
]);

/** The repository of the workflows. */
const REPOSITORY = "metrograph-labs/layout-contract";

/** This function gives the command that starts a run by hand. The log shows it for a stuck run, and the docs show it for a run that a person starts before its turn. */
export function dispatchLine(run: FirstRun): string {
  const quoted = (text: string): string => (/^[\w.,+=/-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`);
  return [`gh workflow run ${run.workflow} -R ${REPOSITORY} --ref main`, ...Object.entries(run.inputs).map(([key, value]) => `-f ${quoted(`${key}=${value}`)}`)].join(" ");
}

/** The workflows of the first runs, each one time. */
export const FIRST_WORKFLOWS: readonly string[] = Object.freeze([...new Set(FIRST_RUNS.map((run) => run.workflow))]);

/** The decision of one read: the run that starts, the runs that are open, and the runs that failed on each try. */
export interface FirstPlan {
  readonly next?: FirstRun;
  readonly open: readonly string[];
  readonly stuck: readonly string[];
  readonly reason: string;
}

/** The facts of a decision. The runs are those of each workflow of `FIRST_WORKFLOWS` on main. */
export interface FirstFacts {
  readonly runs: readonly BenchRun[];
  readonly now: Date;
  /** This value is true when a release run or a shape run starts in the same check. */
  readonly busy: boolean;
}

/**
 * This function tells which first run starts. A run is open until one run with its title ends with success.
 * At most one run is active, so the first runs do not take the CI machines from the weekly run. A failed run starts again after `RUN_GAP_HOURS` hours.
 * After `FIRST_TRIES` failed runs, the run is stuck. A stuck run does not stop the runs after it.
 *
 * @param facts - The runs, the time of the read, and the starts of the same check.
 * @param list - The first runs. The default is `FIRST_RUNS`.
 */
export function firstPlan(facts: FirstFacts, list: readonly FirstRun[] = FIRST_RUNS): FirstPlan {
  const triesOf = (run: FirstRun): BenchRun[] => facts.runs.filter((entry) => entry.event === "workflow_dispatch" && entry.title === run.title);
  const waiting = list.filter((run) => !triesOf(run).some((entry) => entry.conclusion === "success"));
  const failed = (run: FirstRun): number => triesOf(run).filter((entry) => entry.status === "completed").length;
  const stuck = waiting.filter((run) => failed(run) >= FIRST_TRIES).map((run) => run.id);
  const no = (reason: string): FirstPlan => ({ open: waiting.map((run) => run.id), stuck, reason });
  if (waiting.length === 0) return no("Each first run ended with success.");
  if (facts.busy) return no("The first runs wait, because a release run or a shape run starts.");
  const titles = new Set([SHAPE_TITLE, ...list.map((run) => run.title)]);
  const active = facts.runs.find((run) => (isBench(run) || titles.has(run.title)) && run.status !== "completed");
  if (active !== undefined) return no(`The first runs wait, because the run ${active.id} has not ended.`);
  const isRecent = (entry: BenchRun): boolean => {
    const time = Date.parse(entry.created);
    if (Number.isNaN(time)) throw new RangeError(`The time of the run ${entry.id} is not a time: ${entry.created}.`);
    return facts.now.getTime() - time < RUN_GAP_HOURS * MS_PER_HOUR;
  };
  const next = waiting.find((run) => !stuck.includes(run.id) && !triesOf(run).some(isRecent));
  if (next === undefined) return no(`No first run starts, because each open run failed in the last ${RUN_GAP_HOURS} hours or on ${FIRST_TRIES} tries.`);
  return { ...no(`The first run "${next.id}" starts. ${waiting.length} of ${list.length} first runs are open.`), next };
}

/** This function tells if a run is a full run or a run of some pairs of Joint bench. An analysis measures nothing, so it does not hold the queue. */
function isBench(run: BenchRun): boolean {
  return isFull(run) || (run.event === "workflow_dispatch" && run.title.startsWith(SHORT_TITLE));
}

/** The plans of one check. At most one of the three runs starts. */
export interface CheckPlan {
  readonly release: ReleasePlan;
  readonly shape: ShapePlan;
  readonly first: FirstPlan;
}

/**
 * This function tells if the first runs have the turn. They have it when the newest run that measured is a release run, a weekly run or a shape run.
 * A first run that failed also used its turn, so a queue of runs that fail does not hold a release.
 */
export function hasTurn(runs: readonly BenchRun[], list: readonly FirstRun[] = FIRST_RUNS): boolean {
  const titles = new Set(list.map((run) => run.title));
  const isFirst = (run: BenchRun): boolean => run.event === "workflow_dispatch" && titles.has(run.title);
  const isOther = (run: BenchRun): boolean => run.title === SHAPE_TITLE || (isFull(run) && run.title.startsWith(FULL_TITLE));
  const newest = runs.filter((run) => isFirst(run) || isOther(run)).sort((a, b) => Date.parse(b.created) - Date.parse(a.created))[0];
  return newest !== undefined && !isFirst(newest);
}

/**
 * This function chooses the run of one check. The release run comes first, then the shape run, then a first run.
 * When an engine has a release each day and no turns exist, no first run starts. So a waiting first run and the other runs take turns (`hasTurn`).
 * A release thus waits at most one check for a first run.
 *
 * @param plans - The plans of the release run and of the shape run.
 * @param facts - The runs of each workflow of `FIRST_WORKFLOWS`, and the time of the read.
 * @param list - The first runs. The default is `FIRST_RUNS`.
 */
export function checkPlan(plans: Pick<CheckPlan, "release" | "shape">, facts: Omit<FirstFacts, "busy">, list: readonly FirstRun[] = FIRST_RUNS): CheckPlan {
  const { release, shape } = plans;
  const busy = release.start || shape.start;
  const first = firstPlan({ ...facts, busy: busy && !hasTurn(facts.runs, list) }, list);
  if (first.next !== undefined) {
    return { release: heldPlan(release), shape: shape.start ? { ...shape, start: false, reason: "The shape run waits, because a first run has the turn of this check." } : shape, first };
  }
  if (release.start && shape.start) return { release, shape: { ...shape, start: false, reason: "The shape run waits, because a release run starts." }, first };
  return { release, shape, first };
}

/** This function gives the lines of a plan for the log. A stuck run is a workflow warning, so it shows on the page of the check. */
export function firstLines(plan: FirstPlan, list: readonly FirstRun[] = FIRST_RUNS): string[] {
  const command = (id: string): string => list.filter((run) => run.id === id).map((run) => ` After a repair, start it with: ${dispatchLine(run)}`).join("");
  return [...plan.stuck.map((id) => `::warning::The last ${FIRST_TRIES} tries of the first run "${id}" failed. Read its runs.${command(id)}`), plan.reason];
}

/** This function gives the outputs of the step that reads the runs: the file of the workflow and its inputs as JSON. With no run to start, the file is empty. */
export function firstOutput(plan: FirstPlan | undefined): string[] {
  return [`first=${plan?.next?.workflow ?? ""}`, `first-inputs=${JSON.stringify(plan?.next?.inputs ?? {})}`];
}

/**
 * This function gives the newest finished first run whose data file the site does not have, or `undefined`.
 *
 * @param runs - The manual runs of Joint bench that ended with success.
 * @param files - The data files of `data/joint/`.
 * @param list - The first runs. The default is `FIRST_RUNS`.
 */
export function newerFirstRun(runs: readonly TitledRun[], files: readonly Pick<JointData, "run">[], list: readonly FirstRun[] = FIRST_RUNS): { readonly run: TitledRun; readonly corpus: string } | undefined {
  for (const { title, data } of list) {
    if (data === undefined) continue;
    const newest = runs.filter((run) => run.displayTitle === title).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
    if (newest !== undefined && !files.some((file) => file.run === String(newest.databaseId))) return { run: newest, corpus: data };
  }
  return undefined;
}
