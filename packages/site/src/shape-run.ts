/**
 * The rule of the shape run (`docs/SITE.md`, "The shape run").
 * Some packers have no input in the corpus of the weekly run, because they need a shape that the corpus does not have. The weekly run skips each input for them.
 * A short run on the corpus of the shapes gives them a result. This module tells which pairs it has, if it is due, and which finished run the site takes.
 * It has no file access and no network. The scripts `scripts/release-run.ts` and `scripts/weekly-data.ts` read the facts.
 */

import { PACK_NEEDS } from "./catalog.ts";
import { type JointData, latestFull } from "./data.ts";
import { COVERAGE_ENGINES, packSkips } from "./kpi.ts";
import { type BenchRun, type EnginePin, isFull, RUN_GAP_HOURS, SHORT_TITLE } from "./release-run.ts";
import type { WeeklyRun } from "./weekly-data.ts";

/** The corpus of the shape run. It has inputs with circles, polygons, holes and a strip with no gap. */
export const SHAPE_CORPUS = "joint-v3";

/** The routers of each packer of the shape run. They are the routers of each packer in the weekly run. */
export const SHAPE_ROUTERS: readonly string[] = Object.freeze(["corners", "portfolio"]);

/** The title of a shape run in the list of the runs. The field `run-name` of `joint-bench.yml` writes it. */
export const SHAPE_TITLE = `${SHORT_TITLE} on ${SHAPE_CORPUS}`;

/** The count of the newest shape runs whose engines the site reads. Each run has its own engines, and each read is one request. */
export const SHAPE_LOOK = 5;

/** The most shape runs that fail for one set of engine versions. A run that fails each time needs a person, not a new run each day. */
export const SHAPE_TRIES = 3;

const MS_PER_HOUR = 3_600_000;

/** The decision of one read: the pairs of the run, and if it starts. */
export interface ShapePlan {
  readonly pairs: readonly string[];
  readonly start: boolean;
  /** This value is true when each try failed, so a person must read the runs. */
  readonly stuck: boolean;
  readonly reason: string;
}

/** The facts of a decision. */
export interface ShapeFacts {
  readonly files: readonly JointData[];
  /** The engines of the lock file of main, by their name in a joint run. */
  readonly pins: Readonly<Record<string, EnginePin>>;
  readonly runs: readonly BenchRun[];
  readonly now: Date;
}

/** This function tells if a file has the two engines of the coverage at the given versions. */
function atVersions(file: Pick<JointData, "versions">, versions: Readonly<Record<string, string | undefined>>): boolean {
  return COVERAGE_ENGINES.every((engine) => file.versions[engine] === versions[engine]);
}

/**
 * This function gives the pairs of the shape run. They have each packer with no result at the given engines, and each router of `SHAPE_ROUTERS`.
 * At the engines of the newest full run, these are the packers that the run skipped. Other engines have no full run yet, so `PACK_NEEDS` names the packers.
 * A packer that a shape run at these engines already had is not in the list. A second run on the same code gives the same answer.
 *
 * @param versions - The engines of the shape run. The default is the engines of the newest full run.
 */
export function shapePairs(files: readonly JointData[], versions?: Readonly<Record<string, string>>): string[] {
  const full = latestFull(files);
  if (full === undefined) return [];
  const engines = versions ?? full.versions;
  const tried = new Set(files.filter((file) => file.corpus === SHAPE_CORPUS && atVersions(file, engines)).flatMap((file) => file.stress.byPacker.map((packer) => packer.id)));
  const waiting = atVersions(full, engines) ? packSkips(files).filter((skip) => skip.last?.current !== true).map((skip) => skip.id) : Object.keys(PACK_NEEDS);
  return waiting
    .filter((pack) => !tried.has(pack))
    .sort()
    .flatMap((pack) => SHAPE_ROUTERS.map((router) => `${pack}+${router}`));
}

/**
 * This function tells if a shape run starts. It starts when a packer has no result at the engines of the lock file.
 * It does not wait for the full run on these engines. With such a wait, a raise of an engine before each weekly run stops the shape run for all time.
 * The site takes the result when the full run on the same engines is there (`chosenShapeRun`).
 * A run that is active, a run of the last `RUN_GAP_HOURS` hours, and a shape run that ended with success on these engines stop it.
 */
export function shapePlan(facts: ShapeFacts): ShapePlan {
  const versions = Object.fromEntries(Object.entries(facts.pins).map(([engine, pin]) => [engine, pin.version]));
  const pairs = shapePairs(facts.files, versions);
  const no = (reason: string, stuck = false): ShapePlan => ({ pairs, start: false, stuck, reason });
  if (pairs.length === 0) return no("No packer waits for a shape run on the engines of the lock file.");
  const timeOf = (text: string): number => {
    const time = Date.parse(text);
    if (Number.isNaN(time)) throw new RangeError(`This text is not a time: ${text}.`);
    return time;
  };
  const shapes = facts.runs.filter((run) => run.title === SHAPE_TITLE);
  const active = facts.runs.find((run) => (isFull(run) || run.title === SHAPE_TITLE) && run.status !== "completed");
  if (active !== undefined) return no(`The shape run waits, because the run ${active.id} has not ended.`);
  const since = Math.max(...COVERAGE_ENGINES.map((engine) => timeOf(facts.pins[engine]!.since)));
  const mine = shapes.filter((run) => timeOf(run.created) >= since);
  const ended = mine.find((run) => run.conclusion === "success");
  if (ended !== undefined) return no(`The shape run ${ended.id} ended with success, and its data is not on the site.`);
  if (mine.length >= SHAPE_TRIES) return no(`The last ${mine.length} shape runs failed. The newest is ${mine[0]!.id}.`, true);
  const recent = shapes.find((run) => facts.now.getTime() - timeOf(run.created) < RUN_GAP_HOURS * MS_PER_HOUR);
  if (recent !== undefined) return no(`The shape run waits, because the run ${recent.id} started less than ${RUN_GAP_HOURS} hours ago.`);
  return { pairs, start: true, stuck: false, reason: `A shape run starts with ${pairs.length} pairs.` };
}

/** This function gives the line of a plan for the log. A plan that is stuck is a workflow warning, so it shows on the page of the run. */
export function shapeLine(plan: ShapePlan): string {
  return `${plan.stuck ? "::warning::" : ""}${plan.reason}`;
}

/** One finished manual run, as `gh run list --json databaseId,createdAt,headSha,url,displayTitle` gives it. */
export interface TitledRun extends WeeklyRun {
  readonly displayTitle: string;
}

/** The shape run that the site takes, and the reason of each newer run that it does not take. The runs in `left` have other engines. The runs in `failed` had a read that failed, so they give a warning. */
export interface ShapeChoice {
  readonly taken?: { readonly run: TitledRun; readonly engines: Readonly<Record<string, string>> };
  readonly left: readonly string[];
  readonly failed: readonly string[];
}

/**
 * This function chooses the newest shape run with no data file whose engines are the engines of the newest full run.
 * A newer shape run can have newer engines, because it does not wait for its full run. Its results are then of other code, so an older run with the right engines comes first.
 * A failed read of the engines of one run does not hide the older runs.
 * A run that is older than a run with a data file is not a choice. With no packer that waits for a result, the function reads no engines.
 *
 * @param runs - The manual runs that ended with success.
 * @param files - The data files of `data/joint/`, with the newest weekly run.
 * @param enginesOf - The read of the engines of a run. The function calls it at most `SHAPE_LOOK` times.
 */
export function chosenShapeRun(runs: readonly TitledRun[], files: readonly JointData[], enginesOf: (run: TitledRun) => Readonly<Record<string, string>>): ShapeChoice {
  const left: string[] = [];
  const failed: string[] = [];
  if (shapePairs(files).length === 0) return { left, failed };
  const stored = new Set(files.map((file) => file.run));
  const shapes = runs.filter((run) => run.displayTitle === SHAPE_TITLE).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  for (const run of shapes.slice(0, SHAPE_LOOK)) {
    if (stored.has(String(run.databaseId))) break;
    let engines: Readonly<Record<string, string>>;
    try {
      engines = enginesOf(run);
    } catch (error) {
      failed.push(`the engines of the run ${run.databaseId} are not known: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    const fault = shapeRunFault(files, engines);
    if (fault === undefined) return { taken: { run, engines }, left, failed };
    left.push(`the run ${run.databaseId} gives no data, because ${fault}`);
  }
  return { left, failed };
}

/** This function gives the reason to leave a shape run out. Its engines are then not the engines of the newest full run, so its results are of other code. */
export function shapeRunFault(files: readonly JointData[], versions: Readonly<Record<string, string>>): string | undefined {
  const full = latestFull(files);
  if (full === undefined || atVersions(full, versions)) return undefined;
  const text = (v: Readonly<Record<string, string>>): string => COVERAGE_ENGINES.map((engine) => `${engine} ${v[engine] ?? "none"}`).join(" and ");
  return `the shape run has ${text(versions)}, and the newest full run has ${text(full.versions)}`;
}
