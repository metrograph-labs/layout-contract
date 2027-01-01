// The nightly sweep over the joint space (`docs/SWEEP.md`, roadmap item L35). The workflow `sweep.yml` starts each command. Do not start the runs on a local computer.
//
//   plan --data <dir> --out <dir> [--date YYYY-MM-DD] [--target-minutes 30] [--max-shards 20] [--max-configs 400] [--corpus <set>] [--space bench|engines] [--design <rows>]
//        [--budget-minutes <wall minutes of the round> --lanes 3 --overhead-minutes 6] [--scale <real minutes of a planned minute>] [--budget-facts <file>]
//        reads the state of the epoch from the data branch in <dir>, plans round 1, and writes <out>/state.json, <out>/plan.json and <out>/matrix.json
//        with --one-run-over <ms>, plan and race write the plan of the slow stages: a pack or a route over the limit has one timed run, and the sentinels keep two
//        with --space engines, the night searches the space of the engines (`engineJointSpace`) in an epoch of its own. The name of the epoch gives the space to each later command
//        with --design, round 1 runs a Saltelli design of <rows> rows (`planDesign`, L52) instead of a new sample
//   run --plan <dir> --shard <i> --out <dir> [--deadline-minutes <m>] [--hard-deadline-minutes <m>]
//        runs the units of shard <i> of <dir>/plan.json, and writes <out>/records-<round>-<i>.jsonl and <out>/shard-<round>-<i>.json
//        with --hard-deadline-minutes, a child runs the shard, and the parent stops it at that time, also in its first unit. The parent then keeps each whole record and writes a censored row (L115).
//   race --night <dir> --records <dir> --out <dir> [--target-minutes 30] [--max-shards 20] [--max-configs 400]
//        adds the records of round 1 to the state, races the configs, plans round 2, and writes the same files as plan
//   promote-plan --out <dir> [--target-minutes 30] [--max-shards 20] [--corpus <set>]
//        plans the promotion test of L61 on its fresh seeds, and writes <out>/plan.json and <out>/matrix.json. The command run reads the seeds from the plan.
//   promote --plan <dir> --records <dir> --out <dir> [--fail-on-no-read on]
//        gives the result of the promotion test: <out>/promotion.json and <out>/promotion.md
//        With --fail-on-no-read on, it exits with 1 when a config or the A/A spread has no read. A config that does not pass is a result, so it does not fail the command.
//   summarize --night <dir> --records <dir> --data <dir> --out <dir> [--run <id>] [--run-jobs <file>]
//        adds the records of round 2, and writes the new tree of the data branch to <out>, with <out>/night.md for the summary of the job
//        --run-jobs is the output of `gh run view --json jobs`. It gives the wall of the rounds. With no such file, the wall reads "not read".
//
// The date is the night of the run in UTC. It seeds the sample, so a rerun of a night has the same plan.
// Each unit runs with `unitRuns` on one input, in batches, with the pairs and the lane entries of its configs. The records get the config id as their strategy, and each goes to the file when it ends.
// Each unit prints `<input id>#<k>: <records> records, <skipped> skipped, <wall ms> ms, <pairs> pairs, <passes> lane passes`. `fit-cost.ts` reads these lines.
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { LayoutInput, LayoutRecord, StrategyConfig, StrategySpace } from "@mark1russell7/layout-contract";
import { caseProgress, startSupervisedProcess, superviseCases } from "@mark1russell7/rigor-bench/supervise";
import { median } from "@mark1russell7/rigor-statistics";
import {
  acceptedShare,
  acceptLine,
  applyRecords,
  BASELINE_ARM,
  GATE_LANES,
  gateCost,
  gateEstimate,
  gateRunsOn,
  NO_GATE_TODAY,
  baselineIds,
  checkStateSpace,
  checkSweepSpace,
  budgetLine,
  costClaimScore,
  costHistory,
  CONFIG_COST,
  CONFIG_COST_ID,
  configLabel,
  emptyState,
  epochStep,
  closeEpochCarry,
  epochCarryLines,
  openEpochCarry,
  spreadLine,
  spreadRead,
  unitsWithoutAudit,
  hashesOfState,
  INCUMBENT,
  iterPlanPairs,
  jointCorpus,
  labelLine,
  LOST_METHOD_NOTE,
  lostLine,
  lostPairs,
  sameTwiceLine,
  secondRunLine,
  secondRunRule,
  casesOfUnits,
  oneRunPlan,
  packProbes,
  refusedOptions,
  screenInputs,
  readOneRunPlan,
  readSweepSpace,
  jobCost,
  atlasPath,
  atlasTheory,
  earlierReads,
  nightAtlas,
  nightEfficacy,
  nightSelector,
  noReferenceRecords,
  noteLost,
  noteMisses,
  applyKept,
  censoredLines,
  waitingLine,
  waitAgeLines,
  epochEnd,
  epochEndLines,
  floorLines,
  floorReach,
  optionCounts,
  planDesign,
  planRound1,
  planDate,
  plannedWall,
  openShardLines,
  readJsonLines,
  planRound2,
  PROMOTE_AA_PAIRS,
  promoteConfigs,
  promoteMarkdown,
  promoteNoReads,
  cpuModels,
  promotePlan,
  PROMOTE_SEEDS,
  RACE_NOTE_2026_11_02,
  raceLines,
  raceNight,
  roundWallsOf,
  runEnv,
  SET_V2,
  SETS,
  SHARD_CASE,
  spaceOfState,
  statusCounts,
  shardWallMinutes,
  stoppedShard,
  summaryRows,
  summaryTable,
  unitExpected,
  unitRuns,
  wholeLines,
  parseCliOptions,
  type BudgetFacts,
  type CliOption,
  type ConfigRun,
  type ConfigStatus,
  type CostClaimScore,
  type CostHistory,
  type CostNightClaim,
  type EpochStep,
  type GateJobTime,
  type JointEntry,
  type JointManifest,
  type JointSet,
  type NightEntry,
  type NightPlan,
  type OneRunPlan,
  type PlanOptions,
  type RoundFacts,
  type ShardFile,
  type StabilityRead,
  type SummaryTable,
  type SweepInput,
  type SweepState,
  type SweepUnit,
} from "../src/index.ts";
import { epochName } from "./epoch-name.ts";

/** The facts of one shard in a night of the state: the facts of its file, with the id of the cost model of its plan. */
interface ShardEntry extends Omit<ShardFile, "unitAt"> {
  readonly costModel?: string;
}

/** The scale, the budget in minutes and the largest count of shards of the plan of one round. */
interface RoundCost {
  readonly scale: number;
  readonly budget: number | null;
  readonly maxShards: number;
  /** The planned minutes of the round, and the planned wall. A night from before the cost claim has none. */
  readonly plannedMinutes?: number;
  readonly plannedWall?: number;
}

/** One night in the state, with the facts that this script adds: the cost of the plan of each round, and the shards. */
interface Night extends NightEntry {
  cost?: Record<string, RoundCost>;
  /** The ratios of the earlier nights, for the cost claim. */
  history?: CostHistory;
  budget?: BudgetFacts;
  /** The wall of the rounds, or `null` when the read of the jobs failed. */
  wall?: { readonly rounds: Readonly<Record<string, number>> } | null;
  shards: ShardEntry[];
}

/** The state of the sweep, with the nights of this script. */
interface State extends SweepState {
  readonly nights: Night[];
}

/** The options of the plan of a round, with the scale of the cost model and the budget in minutes. */
interface RoundOptions extends PlanOptions {
  readonly scale: number;
  readonly budget: number | null;
}

/** The file plan.json of a round. A plan of an older run has no scale and no cost model. */
interface PlanFile {
  readonly round: 1 | 2;
  readonly date: string;
  readonly epoch: string;
  readonly corpus: string;
  readonly scale?: number;
  readonly costModel?: string;
  /** The seeds of the inputs. Only the plan of the promotion test has them. */
  readonly seeds?: readonly number[];
  readonly oneRun?: OneRunPlan;
  readonly shards: readonly (readonly string[])[];
  readonly loads: readonly number[];
  readonly units: readonly SweepUnit[];
  readonly runs: Readonly<Record<string, ConfigRun>>;
  readonly facts: RoundFacts;
}

/** The facts of one epoch in the file index.json of the data branch. */
interface EpochFacts {
  readonly corpus: string;
  readonly nights: number;
  readonly last: string;
  readonly configs: number;
  readonly counts: Record<ConfigStatus, number>;
  readonly missing?: number;
  /** The count of the pairs of the check "same twice" that differ. */
  readonly differ?: number;
  readonly step?: EpochStep;
  readonly cost?: ReturnType<typeof costIndexFacts>;
}

/** The file index.json of the data branch: the latest epoch and the facts of each epoch. */
interface IndexFile {
  readonly schema: string;
  latest?: string;
  readonly epochs: Record<string, EpochFacts>;
}

/** The part of the output of `gh run view --json jobs` that this script reads. */
interface RunJobs {
  readonly jobs?: readonly (GateJobTime & { readonly name?: string })[];
}

/** One input of the corpus and its entry in the manifest. */
interface CorpusRow {
  readonly input: LayoutInput;
  readonly entry: JointEntry;
}

/** This function tells if a name is the name of a joint corpus. */
const isSet = (name: string): name is JointSet => SETS.some((s) => s === name);

const [command, ...rest] = process.argv.slice(2);
/** The options of the commands of this script. A name outside the table, a name with no value and a number that is not a number stop the script. */
const OPTIONS: Record<string, CliOption> = {
  ...Object.fromEntries(
    ["budget-facts", "budget-minutes", "child", "corpus", "data", "date", "deadline-minutes", "design", "fail-on-no-read", "hard-deadline-minutes", "lanes", "max-configs", "max-shards", "night", "one-run-over", "out", "overhead-minutes", "plan", "records", "run", "run-jobs", "runs", "scale", "space", "target-minutes"].map((name) => [name, {}]),
  ),
  shard: { type: "integer", min: 0 },
};
const args = parseCliOptions(OPTIONS, rest);

/** This function reads a JSON file. */
const readJson = (file: string | URL): unknown => JSON.parse(readFileSync(file, "utf8"));
/** This function writes a JSON file, and makes its folder. */
function writeJson(file: string, value: unknown, indent = 1): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, indent) + "\n");
}
/** This function gives a number argument with a default. */
function numberArg(name: string, fallback: number): number {
  const v = Number(args[name] ?? fallback);
  if (!(Number.isFinite(v) && v > 0)) throw new RangeError(`The option --${name} is a number above 0, not "${args[name]}".`);
  return v;
}

/** This function gives the inputs of the corpus as the sweep sees them, and the manifest entry of each input. */
function corpusOf(set: string, seeds?: readonly number[]): { manifest: JointManifest; rows: CorpusRow[]; sweep: SweepInput[] } {
  if (!isSet(set)) throw new RangeError(`The corpus is one of ${SETS.join(", ")}, not "${set}".`);
  const { manifest, inputs } = jointCorpus(set, seeds === undefined ? {} : { seeds });
  const rows = inputs.map((input, i) => ({ input, entry: manifest.inputs[i]! }));
  const sweep = rows.map(({ input, entry }) => ({
    id: entry.id,
    hash: entry.hash,
    spec: entry.id.replace(/\/s\d+$/, ""),
    kind: entry.id.split("/")[1]!.split(".")[0]!,
    seed: Number(/\/s(\d+)$/.exec(entry.id)![1]),
    stress: entry.stress === true,
    boxes: input.boxes.length,
    edges: input.edges?.length ?? 0,
  }));
  return { manifest, rows, sweep };
}

/**
 * This function gives the real minutes of one planned minute: the median of real over planned of the shards of the last 5 nights (L81).
 * Only the shards of the cost model `CONFIG_COST_ID` count, because a shard of another model has another scale.
 * A stopped shard counts with the planned minutes of the units that it ran.
 * A new epoch has no shards. Then the scale comes from the epoch of the data branch with the latest night, because the cost model is the same.
 * With no shard of the model, the scale is the scale of the fit of the model (`CONFIG_COST.scale`).
 */
function costScale(state: Pick<State, "nights">, data: string | undefined): number {
  const ratiosOf = (s: Pick<State, "nights">): number[] =>
    s.nights
      .slice(-5)
      .flatMap((n) => n.shards)
      .filter((x) => x.costModel === CONFIG_COST_ID)
      .map((x) => ({ planned: x.stopped === true ? (x.plannedDone ?? 0) : x.planned, real: x.real }))
      .filter((x) => x.planned > 0 && x.real > 0)
      .map((x) => x.real / x.planned);
  let ratios = ratiosOf(state);
  const epochs = data === undefined ? "" : join(data, "epochs");
  if (ratios.length === 0 && epochs !== "" && existsSync(epochs)) {
    const last = (s: State): string => s.nights.at(-1)?.date ?? "";
    const others = readdirSync(epochs)
      .map((e) => join(epochs, e, "state.json"))
      .filter((file) => existsSync(file))
      .map((file) => readJson(file) as State)
      .filter((s) => ratiosOf(s).length > 0)
      .sort((a, b) => (last(a) < last(b) ? 1 : last(a) > last(b) ? -1 : 0));
    if (others.length > 0) ratios = ratiosOf(others[0]!);
  }
  return ratios.length === 0 ? CONFIG_COST.scale : median(ratios);
}

/** This function gives each night of the state and of the other epochs of the data branch. */
function nightsOfAllEpochs(state: State, data: string | undefined): Night[] {
  const epochs = data === undefined ? "" : join(data, "epochs");
  const others = epochs !== "" && existsSync(epochs) ? readdirSync(epochs).filter((e) => e !== state.epoch).map((e) => join(epochs, e, "state.json")).filter((file) => existsSync(file)) : [];
  return [...state.nights, ...others.flatMap((file) => (readJson(file) as State).nights)];
}

/**
 * This function gives the options of the plans of a round. The target is in real minutes, so the plan divides it by the measured scale.
 * With --budget-minutes, the round has at most the waves of shards that end in that wall time on --lanes runners. Each job has --overhead-minutes of setup.
 */
function planOptions(date: string, state: Pick<State, "nights">): RoundOptions {
  const scale = args["scale"] === undefined ? costScale(state, args["data"]) : numberArg("scale", 1);
  const target = numberArg("target-minutes", 30);
  let maxShards = numberArg("max-shards", 20);
  const budget = args["budget-minutes"] === undefined ? null : numberArg("budget-minutes", 1);
  if (budget !== null) maxShards = Math.min(maxShards, numberArg("lanes", 3) * Math.max(1, Math.floor(budget / (target + numberArg("overhead-minutes", 6)))));
  return { date, target: (target * 60000) / scale, maxShards, maxConfigs: numberArg("max-configs", 400), scale, budget };
}

/** This function gives the share of the inputs of the screen that a config packs, by a probe of each input. */
function probesOf({ rows, sweep }: Pick<ReturnType<typeof corpusOf>, "rows" | "sweep">, space: StrategySpace): (config: StrategyConfig) => number {
  const screen = new Set(screenInputs(sweep).map((i) => i.id));
  return acceptedShare(packProbes(rows.filter((row) => screen.has(row.entry.id)).map((row) => row.input)), space);
}

/**
 * This function plans a round whose new configs pack the inputs of the screen, and prints their mean share.
 * A skip gives the score 0, so the draw of each round reads a probe of each input.
 */
function planWithProbes(planRound: typeof planRound1, state: State, corpus: Pick<ReturnType<typeof corpusOf>, "rows" | "sweep">, options: RoundOptions): NightPlan {
  const accepts = probesOf(corpus, spaceOfState(state));
  const earlier = new Set(Object.keys(state.configs));
  const plan = planRound(state, corpus.sweep, { ...options, accepts });
  console.log(acceptLine(Object.entries(state.configs).filter(([id]) => !earlier.has(id)).map(([, c]) => accepts(c.config))));
  return plan;
}

/** This function gives the planned real milliseconds of a config on an input. */
function plannedMsOf(set: string, runs: Readonly<Record<string, ConfigRun>>, scale: number): (config: string, input: string) => number {
  const byId = new Map(corpusOf(set).sweep.map((input) => [input.id, input]));
  return (config, input) => jobCost(runs[config]!, byId.get(input)!) * scale;
}

/** This function writes the files of a plan: the state, the plan of the shards and the matrix of the workflow. */
function writePlan(out: string, state: State, night: NightPlan, options: RoundOptions): void {
  // The night keeps the scale and the budget of each round, so the summary scores the cost model.
  const entry = state.nights.find((n) => n.date === night.date)!;
  // The cost claim comes from the plan, before each shard runs. The history comes once, at round 1, because the race has no other epochs at hand.
  entry.history ??= costHistory(nightsOfAllEpochs(state, args["data"]), CONFIG_COST_ID, night.date);
  entry.cost = { ...(entry.cost ?? {}), [night.round]: { scale: options.scale, budget: options.budget, maxShards: options.maxShards, plannedMinutes: night.facts.minutes, plannedWall: plannedWall(night.facts.longest, night.facts.minutes) } };
  // A missing file is a night with no budget, for example a dispatch. A thin budget stays on the record, and the page shows it.
  if (args["budget-facts"] !== undefined && existsSync(args["budget-facts"])) entry.budget = readJson(args["budget-facts"]) as BudgetFacts;
  // The rule of the second run: the sentinels come from the planned times, with the date as the seed of the rotation.
  const limitMs = args["one-run-over"] === undefined ? undefined : numberArg("one-run-over", 1);
  if (limitMs !== undefined) entry.oneRunLimitMs = limitMs;
  const oneRun = limitMs === undefined ? undefined : oneRunPlan(casesOfUnits(night.plan.units, night.runs, plannedMsOf(state.corpus, night.runs, options.scale)), { limitMs, seed: night.date });
  writeJson(join(out, "state.json"), state, 0);
  writeJson(join(out, "plan.json"), {
    round: night.round,
    date: night.date,
    ...(oneRun === undefined ? {} : { oneRun }),
    epoch: state.epoch,
    corpus: state.corpus,
    scale: options.scale,
    costModel: CONFIG_COST_ID,
    shards: night.plan.shards,
    loads: night.plan.loads,
    units: night.plan.units,
    runs: night.runs,
    facts: night.facts,
  });
  writeJson(join(out, "matrix.json"), night.plan.shards.map((_, i) => i));
  const f = night.facts;
  console.log(
    `round ${night.round} of ${night.date}: ${f.configs} configs (${f.sampled} new), ${f.jobs} jobs, ${f.units} units, ${f.shards} shards, ` +
      `${f.minutes.toFixed(1)} planned minutes, the longest shard ${f.longest.toFixed(1)}, scale ${options.scale.toFixed(2)}, ` +
      `budget ${options.budget === null ? "none" : `${options.budget} minutes`}, at most ${options.maxShards} shards`,
  );
}

/** This function reads the records and the shard files of a folder, also in the folders of `gh run download`. It leaves out a last line that a stop cut, and it says so. */
function readRecords(dir: string): { records: LayoutRecord[]; shards: ShardFile[] } {
  const records: LayoutRecord[] = [];
  const shards: ShardFile[] = [];
  if (!existsSync(dir)) return { records, shards };
  for (const name of readdirSync(dir, { recursive: true }).map(String).sort()) {
    if (name.endsWith(".jsonl")) {
      const read = readJsonLines<LayoutRecord>(readFileSync(join(dir, name), "utf8"));
      for (const row of read.rows) records.push(row);
      if (read.cut) console.log(`::warning::The last line of ${name} is cut, so its pair has no record.`);
    }
    if (/(^|[\\/])shard-\d+-\d+\.json$/.test(name)) shards.push(readJson(join(dir, name)) as ShardFile);
  }
  return { records, shards };
}

/** This function gives the fields that only a stopped shard has. */
const stoppedFacts = ({ plannedDone, done, units }: ShardFile): Partial<ShardFile> => ({ stopped: true, ...(plannedDone === undefined ? {} : { plannedDone }), ...(done === undefined ? {} : { done }), ...(units === undefined ? {} : { units }) });

/**
 * This function adds the records and the shard times of a round to the state, and counts the planned pairs that gave no value.
 * It gives the lines of the records with no reference. These records are in no value. The night keeps them in a file, each with its tag.
 */
function applyRound(state: State, inputs: readonly SweepInput[], dir: string, plan: PlanFile): string[] {
  const { records, shards } = readRecords(dir);
  // A round with jobs and no records examined nothing: the download failed, or each shard stopped. The sweep stops, and the state does not change.
  if (plan.units.length > 0 && records.length === 0)
    throw new Error(`Round ${plan.round} has ${plan.units.length} units, but the folder ${dir} has no records (*.jsonl). The sweep expected the records of each shard of the round.`);
  applyRecords(state, records, inputs, plan.date);
  const night = state.nights.find((n) => n.date === plan.date)!;
  const kept = noReferenceRecords(state, records).map((record) => JSON.stringify({ tag: "no reference", night: plan.date, round: plan.round, record }) + "\n");
  for (const s of shards)
    night.shards.push({ round: s.round, shard: s.shard, planned: s.planned, real: s.real, ...(plan.costModel === undefined ? {} : { costModel: plan.costModel }), ...(s.stopped === true ? stoppedFacts(s) : {}), ...(s.elapsedMinutes === undefined ? {} : { elapsedMinutes: s.elapsedMinutes }), ...(s.censored === undefined ? {} : { censored: s.censored }) });
  const censored = new Set(shards.flatMap((s) => (s.censored?.configs ?? []).map((c) => `${c}|${s.censored!.input}`)));
  const units = unitsWithoutAudit(state, plan.units);
  noteLost(night, plan.round, units, lostPairs(state, units, records, censored));
  console.log(`round ${plan.round}: ${records.length} records of ${shards.length} shards. ${lostLine(night)}`);
  return kept;
}

/** The file of the night with the kept records of the earlier nights of the epoch. */
const KEPT_EARLIER = "kept-earlier.jsonl";

/** The file of the night with the state of the epoch before this one, when the plan opened its carry. */
const CARRY_STATE = "carry-state.json";

/** This function reads the state of an epoch with its summary. The data branch keeps the summary in its own file. */
function readState(file: string): State {
  const summaryFile = join(dirname(file), "summary.json");
  return { ...(readJson(file) as State), summary: existsSync(summaryFile) ? summaryRows(readJson(summaryFile) as SummaryTable) : [] };
}

/** This function opens the carry of the epoch before `state` (`docs/SWEEP.md`, "The carry of an epoch"), and gives its state, or `undefined` with no carry. */
function startCarry(state: State, data: string, date: string): State | undefined {
  const indexFile = join(data, "index.json");
  const latest = existsSync(indexFile) ? (readJson(indexFile) as IndexFile).latest : undefined;
  const from = latest === state.epoch ? state.nights[0]?.epochBefore?.epoch : latest;
  const file = from === undefined ? undefined : join(data, "epochs", from, "state.json");
  if (file === undefined || !existsSync(file)) return undefined;
  const old = readState(file);
  const reason = openEpochCarry(state, old, date);
  console.log(reason === undefined ? `The plan opened the carry of the epoch ${from}, with ${state.carry?.open?.audit.length ?? 0} pairs in the audit.` : `No carry of the epoch ${from}: ${reason}.`);
  return reason === undefined ? old : undefined;
}

/** The date of today in UTC. */
const today = (): string => new Date().toISOString().slice(0, 10);

/** The claim of the cost model for each shard (`docs/SWEEP.md`): the real minutes are within 25% of the planned minutes times the scale. */
const COST_CLAIM = { p: 0.6, within: 0.25 };

if (command === "plan") {
  const set = args["corpus"] ?? SET_V2;
  const date = planDate(args["date"], today());
  const corpus = corpusOf(set);
  const { sweep } = corpus;
  const spaceName = readSweepSpace(args["space"]);
  checkSweepSpace(spaceName);
  const epoch = epochName(set, spaceName);
  const file = join(args["data"] ?? "data", "epochs", epoch, "state.json");
  const state: State = existsSync(file) ? readState(file) : emptyState(epoch, set, sweep, undefined, date);
  // The epoch key has the version of the space, not the space. A space that changed under one version stops the plan here (L133).
  checkStateSpace(state);
  console.log(existsSync(file) ? `The epoch ${epoch} has ${state.nights.length} nights.` : `The epoch ${epoch} is new.`);
  const out = args["out"] ?? "night";
  if (state.nights.some((n) => n.date === date)) {
    // A second run of one date, for example a manual run and the schedule on the same night, does nothing. The workflow skips the other jobs.
    console.log(`The state has the night ${date} already. The run skips it.`);
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "skip.txt"), `${date}\n`);
    writeJson(join(out, "matrix.json"), []);
  } else {
    const options = planOptions(date, state);
    if (args["design"] !== undefined) writePlan(out, state, planDesign(state, sweep, { ...options, n: numberArg("design", 0) }), options);
    else {
      const old = startCarry(state, args["data"] ?? "data", date);
      writePlan(out, state, planWithProbes(planRound1, state, corpus, options), options);
      // The race has no data branch, so the old epoch goes with the night in its artifact.
      if (old !== undefined) writeJson(join(out, CARRY_STATE), old, 0);
    }
    // The race has no data branch, so the kept records of the epoch go with the night in its artifact.
    const keptFile = join(dirname(file), "no-reference.jsonl");
    if (existsSync(keptFile)) cpSync(keptFile, join(out, KEPT_EARLIER));
  }
} else if (command === "run") {
  const dir = args["plan"] ?? "night";
  const plan = readJson(join(dir, "plan.json")) as PlanFile;
  const shard = Number(args["shard"] ?? 0);
  if (!(Number.isInteger(shard) && shard >= 0 && shard < plan.shards.length)) throw new RangeError(`The shard is an integer from 0 to ${plan.shards.length - 1}, not ${args["shard"]}.`);
  const out = args["out"] ?? "records";
  mkdirSync(out, { recursive: true });
  const file = join(out, `records-${plan.round}-${shard}.jsonl`);
  const shardFile = join(out, `shard-${plan.round}-${shard}.json`);
  // The folder of the records keeps this file. `readRecords` reads no file with this name.
  const progressFile = join(out, `progress-${plan.round}-${shard}.log`);
  const hard = args["hard-deadline-minutes"] === undefined ? null : numberArg("hard-deadline-minutes", 1);
  if (hard !== null && args["child"] === undefined) {
    // One case for the whole shard: the clock starts once in the child, so the budget is a deadline from the start of the shard. The first unit gets no exception.
    const startedAt = Date.now();
    const result = await superviseCases({
      cases: [{ id: SHARD_CASE, budgetMs: hard * 60000 }],
      progressFile,
      start: () => startSupervisedProcess([process.execPath, ...process.execArgv, ...process.argv.slice(1), "--child", "on"]),
      onEnd: () => {},
    });
    // A code above 0 or a signal with the case not ended is a crash of the child, for example the limit of the heap. The finished records stay in that case too.
    const over = result.ends.length > 0;
    if (over || result.left.length > 0) {
      const text = existsSync(file) ? readFileSync(file, "utf8") : "";
      const whole = wholeLines(text);
      if (whole !== text) writeFileSync(file, whole);
      let written: ShardFile | null = null;
      // A stop can cut the shard file too. A cut file reads as no file.
      try {
        written = readJson(shardFile) as ShardFile;
      } catch {
        written = null;
      }
      const row = stoppedShard(plan, shard, written, whole, { startedAt, at: Date.now(), reason: over ? "hard deadline" : "child failed" });
      writeJson(shardFile, row);
      console.log(`The shard stopped after ${row.elapsedMinutes?.toFixed(1)} minutes: ${over ? "the hard deadline" : `the child failed with the code ${result.code}`}. The censored row: ${JSON.stringify(row.censored ?? null)}.`);
      if (!over) process.exit(result.code || 1);
    }
    process.exit(0);
  }
  const progress = hard === null ? null : caseProgress(progressFile);
  progress?.start(SHARD_CASE);
  writeFileSync(file, "");
  const { rows } = corpusOf(plan.corpus, plan.seeds);
  const byInput = new Map(rows.map((row) => [row.entry.id, row]));
  const units = new Map(plan.units.map((u) => [u.id, u]));
  const env = runEnv();
  const commit = process.env["GITHUB_SHA"];
  const oneRun = plan.oneRun === undefined ? undefined : readOneRunPlan(plan.oneRun);
  if (oneRun !== undefined) console.log(`A pack or a route over ${oneRun.limitMs / 1000} s has one timed run. The plan has ${oneRun.sentinels.length} sentinels.`);
  const start = performance.now();
  // With --deadline-minutes, a unit that the cost model does not see ending before the deadline does not start (L81). The shard then stops cleanly.
  // The expected time of a unit uses the real time of the units that the shard ran (`unitExpected`), so a shard that runs slow stops in time.
  // Each record is in the file when its pair ends, so a stop keeps the finished work, also inside a unit. The next nights plan the rest.
  // The shard file is written before each unit as a stopped shard. If the step stops at its timeout, the file gives the units that ended.
  const deadline = args["deadline-minutes"] === undefined ? Infinity : numberArg("deadline-minutes", 1) * 60000;
  const scale = plan.scale ?? 1;
  let done = 0;
  let plannedDone = 0;
  const ids = plan.shards[shard]!;
  const load = plan.loads[shard]!;
  const count = ids.length;
  const writeShard = (stopped: boolean): void =>
    writeJson(shardFile, {
      round: plan.round,
      shard,
      planned: load / 60000,
      real: (performance.now() - start) / 60000,
      ...(stopped ? { stopped: true, done, units: count, plannedDone: plannedDone / 60000, unitAt: Date.now() } : {}),
    });
  console.log(`round ${plan.round} shard ${shard} of ${plan.shards.length}: ${count} units, ${(load / 60000).toFixed(1)} planned minutes`);
  for (const id of ids) {
    const unit = units.get(id)!;
    // The first unit always runs, so a unit that is longer than the deadline does not wait for ever.
    const expected = unitExpected(unit.cost, scale, performance.now() - start, plannedDone);
    if (done > 0 && performance.now() - start + expected > deadline) {
      console.log(`The shard stops before ${unit.id}: it is ${((performance.now() - start) / 60000).toFixed(1)} minutes in, and the unit has ${(expected / 60000).toFixed(1)} expected minutes.`);
      break;
    }
    writeShard(true);
    const { input, entry } = byInput.get(unit.input)!;
    const runs = unit.configs.map((c) => ({ id: c, run: plan.runs[c]! }));
    const iterate = runs.filter((r) => r.run.iter !== undefined).map((r) => r.run.iter!);
    const slow = oneRun === undefined ? {} : { secondRun: secondRunRule(oneRun, unit.input, new Map(runs.map((r) => [r.id, r.run.pair]))) };
    const t0 = performance.now();
    // The unit runs in batches, and the runner frees each route after its record (L63). Thus the memory does not grow with the count of the configs. The records do not change.
    let written = 0;
    let skipped = 0;
    for (const { record, config } of unitRuns(input, entry.cell, runs, { env, corpus: plan.corpus, ...slow, ...(commit === undefined ? {} : { commit }) })) {
      appendFileSync(file, JSON.stringify({ ...record, strategy: config, options: { ...record.options, pair: record.strategy } }) + "\n");
      written++;
      if (record.skipped !== undefined) skipped++;
    }
    const passes = runs.reduce((n, r) => n + r.run.passes, 0);
    // The rounds of the iteration chains count as pairs, at `iterPlanPairs` (3 pairs for each round), as the plan counts them.
    const pairCount = runs.length + iterPlanPairs(iterate);
    console.log(`${unit.id}: ${written} records, ${skipped} skipped, ${Math.round(performance.now() - t0)} ms, ${pairCount} pairs, ${passes} lane passes`);
    done++;
    plannedDone += unit.cost;
  }
  writeShard(done < count);
  progress?.end(SHARD_CASE);
} else if (command === "promote-plan") {
  const set = args["corpus"] ?? SET_V2;
  const date = today();
  const options = planOptions(date, { nights: [] });
  const { sweep } = corpusOf(set, PROMOTE_SEEDS);
  const night = promotePlan(sweep, { ...options, maxConfigs: 0, date });
  const out = args["out"] ?? "night";
  writeJson(join(out, "plan.json"), {
    round: night.round,
    date,
    corpus: set,
    seeds: night.seeds,
    scale: options.scale,
    costModel: CONFIG_COST_ID,
    shards: night.plan.shards,
    loads: night.plan.loads,
    units: night.plan.units,
    runs: night.runs,
    facts: night.facts,
  });
  writeJson(join(out, "matrix.json"), night.plan.shards.map((_, i) => i));
  const f = night.facts;
  console.log(`The promotion test: ${f.configs} configs, ${f.jobs} jobs, ${f.units} units, ${f.shards} shards, ${f.minutes.toFixed(1)} planned minutes, the longest shard ${f.longest.toFixed(1)}.`);
} else if (command === "promote") {
  const plan = readJson(join(args["plan"] ?? "night", "plan.json")) as PlanFile;
  const { rows } = corpusOf(plan.corpus, plan.seeds);
  const inputs = corpusOf(plan.corpus, plan.seeds).sweep.map((s, i) => ({ ...s, cell: rows[i]!.entry.cell }));
  const { records: promoteRecords, shards: promoteShards } = readRecords(args["records"] ?? "records");
  const report = promoteConfigs(promoteRecords, inputs);
  const out = args["out"] ?? "promotion";
  writeJson(join(out, "promotion.json"), report, 2);
  writeFileSync(join(out, "promotion.md"), promoteMarkdown(report));
  console.log(`The promotion test: ${report.passed.length} of ${report.rows.length} configs pass.`);
  // Each no-read is a warning annotation, so it shows on the check and not only in this log.
  const noReads = promoteNoReads(report, cpuModels(promoteRecords));
  // The cause of a missing pair is often a shard, so the shards come first.
  for (const text of openShardLines(plan.shards.length, promoteShards)) console.log(`::warning::${text}`);
  for (const text of noReads) console.log(`::warning::${text}`);
  if (args["fail-on-no-read"] === "on" && noReads.length > 0) {
    // With too few pairs of seeds in the A/A spread, no config has a verdict.
    const undecided = report.aa.pairs < PROMOTE_AA_PAIRS ? report.rows.length : noReads.length;
    console.error(`::error::The promotion test decided nothing for ${undecided} of ${report.rows.length} configs, because they have no full read.`);
    process.exitCode = 1;
  }
} else if (command === "race") {
  const dir = args["night"] ?? "night";
  const state = readJson(join(dir, "state.json")) as State;
  const plan = readJson(join(dir, "plan.json")) as PlanFile;
  const corpus = corpusOf(state.corpus);
  const { sweep } = corpus;
  const kept = applyRound(state, sweep, args["records"] ?? "records", plan);
  if (state.carry?.open !== undefined) {
    // The race comes after the carry, so it reads the configs of the old epoch too.
    const result = closeEpochCarry(state, readJson(join(dir, CARRY_STATE)) as State, readRecords(args["records"] ?? "records").records, plan.date);
    if (result !== undefined) state.nights.find((n) => n.date === plan.date)!.carry = { from: state.carry.from, ...result };
    console.log(epochCarryLines(state, plan.date).join(""));
  }
  // This file goes with the night in its artifact. The job summarize adds it to the file of the epoch.
  if (kept.length > 0) {
    mkdirSync(args["out"] ?? "night2", { recursive: true });
    writeFileSync(join(args["out"] ?? "night2", "no-reference.jsonl"), kept.join(""));
  }
  // A kept record gives a value once its reference returns. A kept file comes only from the plan of this night, so the records of this round wait for the next night.
  const keptEarlier = join(dir, KEPT_EARLIER);
  const given = applyKept(state, existsSync(keptEarlier) ? readFileSync(keptEarlier, "utf8").split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line) as { readonly record: LayoutRecord }) : [], plan.date);
  console.log(`Kept records that gave a value: ${given}.`);
  const outcomes = raceNight(state, sweep, { date: plan.date });
  const labels: Record<string, number> = {};
  for (const o of outcomes) labels[o.label] = (labels[o.label] ?? 0) + 1;
  console.log(`race of ${plan.date}: ${JSON.stringify(state.nights.at(-1)!.race)}, labels ${JSON.stringify(labels)}`);
  const options = planOptions(plan.date, state);
  writePlan(args["out"] ?? "night2", state, planWithProbes(planRound2, state, corpus, options), options);
} else if (command === "gate-estimate") {
  // Each file under --runs is one gate, as `gh run view --json jobs` writes it. The first word of the output is the estimate in minutes, and the rest is the reason for the summary.
  // The gate is weekly, so a night of another day holds no time for it. The day is --date (YYYY-MM-DD), or today in UTC.
  const folder = args["runs"] ?? "";
  const files = existsSync(folder) ? readdirSync(folder).filter((f) => f.endsWith(".json")).sort() : [];
  const gates = files.map((f) => (readJson(join(folder, f)) as RunJobs).jobs ?? []);
  const parts = gates.map((jobs, i) => {
    const cost = gateCost(jobs);
    return `${files[i]!.replace(/\.json$/, "")}: longest job ${Math.round(cost.longest)}, ${Math.round(cost.jobMinutes)} job minutes`;
  });
  if (gateRunsOn(args["date"] === undefined ? new Date() : new Date(`${args["date"]}T00:00:00Z`)))
    console.log(`${gateEstimate(gates)} the median at ${GATE_LANES} lanes over ${gates.every((jobs) => !(gateCost(jobs).jobMinutes > 0)) ? "no gate with job times, so the fallback" : parts.join("; ")}`);
  else console.log(`0 ${NO_GATE_TODAY}`);
} else if (command === "summarize") {
  const dir = args["night"] ?? "night2";
  const state = readJson(join(dir, "state.json")) as State;
  const plan = readJson(join(dir, "plan.json")) as PlanFile;
  const { manifest, rows, sweep } = corpusOf(state.corpus);
  const kept = applyRound(state, sweep, args["records"] ?? "records", plan);
  const night = state.nights.find((n) => n.date === plan.date)!;
  noteMisses(state, night);
  delete night.pending;
  if (args["run"]) night.run = args["run"];
  // A failed read of the jobs does not stop the night. The wall then reads "not read".
  if (args["run-jobs"] !== undefined) night.wall = existsSync(args["run-jobs"]) ? { rounds: roundWallsOf((readJson(args["run-jobs"]) as RunJobs).jobs ?? []) } : null;
  const out = args["out"] ?? "out";
  const data = args["data"] ?? "data";
  // The first night of an epoch states what the epoch before it left open, because a new epoch carries no config.
  const latest = existsSync(join(data, "index.json")) ? (readJson(join(data, "index.json")) as IndexFile).latest : undefined;
  const before = latest === undefined || latest === state.epoch ? undefined : join(data, "epochs", latest, "state.json");
  if (before !== undefined && existsSync(before)) night.epochBefore = epochEnd(readJson(before) as State);
  // The new tree of the data branch: each file of the old tree, and the files of this epoch.
  mkdirSync(out, { recursive: true });
  if (existsSync(data)) cpSync(data, out, { recursive: true, filter: (from) => !/[\\/]\.git([\\/]|$)/.test(from) });
  const epochDir = join(out, "epochs", state.epoch);
  const { summary, ...rest } = state;
  writeJson(join(epochDir, "state.json"), rest, 0);
  // The records with no reference stay in one file for each epoch, each with its tag. No value reads them (L115).
  const firstRound = join(dir, "no-reference.jsonl");
  const allKept = [...(existsSync(firstRound) ? [readFileSync(firstRound, "utf8")] : []), ...kept].join("");
  if (allKept !== "") appendFileSync(join(epochDir, "no-reference.jsonl"), allKept);
  writeJson(join(epochDir, "summary.json"), { schema: "sweep-summary/1", epoch: state.epoch, ids: baselineIds(spaceOfState(state)), ...summaryTable(summary) }, 0);
  // The efficacy maps of the epoch (`docs/SWEEP.md`, "Efficacy maps"). With no map, the file of an earlier night stays, and the page of the night has the reason.
  const efficacy = nightEfficacy({ state, summary, manifest, stability: readJson(join(import.meta.dirname, "..", "data", "stability.json")) as StabilityRead });
  if (efficacy.map !== undefined) writeJson(join(epochDir, "efficacy.json"), efficacy.map, 0);
  // The atlas of the epoch (`docs/ATLAS.md`). Its leaders of earlier nights come from the newest atlas, also of the epoch before this one. The first atlas starts from the file of the repository.
  const atlas = nightAtlas({ state, manifest, inputs: rows.map((row) => row.input), theory: atlasTheory(), reads: earlierReads(data, [state.epoch, latest]) });
  if (atlas.atlas !== undefined) writeJson(atlasPath(out, state.epoch), atlas.atlas, 0);
  // The read of the learned selector on held-out specs (`docs/SELECTOR.md`).
  const selector = nightSelector({ state, manifest, inputs: rows.map((row) => row.input) });
  if (selector.read !== undefined) writeJson(join(epochDir, "selector.json"), selector.read, 0);
  const counts = statusCounts(state);
  const facts = nightFacts(state, night);
  writeJson(join(epochDir, "nights", `${plan.date}.json`), { ...night, counts, facts });
  const indexFile = join(out, "index.json");
  const index: IndexFile = existsSync(indexFile) ? (readJson(indexFile) as IndexFile) : { schema: "sweep-index/1", epochs: {} };
  // The first night of an epoch measures the step from the epoch before it. Later nights keep that step.
  const step = index.epochs[state.epoch]?.step ?? (index.latest === undefined || index.latest === state.epoch ? undefined : stepFrom(join(data, "epochs", index.latest, "state.json"), state, sweep));
  index.latest = state.epoch;
  index.epochs[state.epoch] = { corpus: state.corpus, nights: rest.nights.length, last: plan.date, missing: night.missing, ...(night.sameTwice === undefined ? {} : { differ: night.sameTwice.differ }), configs: Object.keys(state.configs).length, counts, ...(step === undefined ? {} : { step }), cost: costIndexFacts(night, facts) };
  writeJson(indexFile, index);
  writeFileSync(join(out, "night.md"), nightMarkdown(state, night, counts, facts, `${efficacy.line}\n\n${atlas.line}\n\n${selector.line}\n\n${optionFloorText(state, index, { rows, sweep })}`));
  console.log(readFileSync(join(out, "night.md"), "utf8"));
} else {
  throw new RangeError(`The command is plan, run, promote-plan, promote, race, gate-estimate or summarize, not "${command}".`);
}

/**
 * This function gives the way of each stage to its floor, for the page of a night (`docs/SWEEP.md`, "The floor per option and the stratum").
 * It counts the configs of the sample with a record. The configs of the baseline arm are not in the sample. The epochs before this one give the expected length.
 */
function optionFloorText(state: State, index: IndexFile, corpus: Pick<ReturnType<typeof corpusOf>, "rows" | "sweep">): string {
  const configs = Object.values(state.configs).filter((c) => c.status !== "baseline" && c.ran !== undefined).map((c) => c.config);
  const lengths = Object.entries(index.epochs).filter(([epoch]) => epoch !== state.epoch).map(([, facts]) => facts.nights);
  const expected = lengths.length === 0 ? undefined : median(lengths);
  const space = spaceOfState(state);
  const counts = optionCounts(configs, space);
  // The draw takes no config of an option that refuses each input, so such an option never gets to its floor.
  const refused = refusedOptions(counts, space, probesOf(corpus, space), configs);
  const lines = floorLines(floorReach(counts, state.nights.length, expected, refused), state.nights.length, expected, space);
  const values = Object.values(state.configs).flatMap((c) => (c.status === "baseline" || c.mean === undefined ? [] : [{ config: c.config, value: c.mean }]));
  return [...lines, "", spreadLine(spreadRead(values, space), space)].join("\n");
}

/** This function gives the step from the state in the file `file` to `state`, or `undefined` with no such file. */
function stepFrom(file: string, state: State, sweep: readonly SweepInput[]): EpochStep | undefined {
  if (!existsSync(file)) return undefined;
  const old = readJson(file) as State;
  const [ids, hashes] = [sweep.map((i) => i.id), sweep.map((i) => i.hash!)];
  const baselineOf = (s: State): string[] => Object.keys(s.configs).filter((id) => s.configs[id]!.status === "baseline");
  return epochStep(
    { epoch: old.epoch, inputs: old.inputs, hashes: hashesOfState(old, ids, hashes), baseline: baselineOf(old), reference: old.reference, stepValues: old.stepValues },
    { epoch: state.epoch, inputs: ids, hashes, baseline: baselineOf(state), reference: state.reference, stepValues: state.stepValues },
  );
}

/** This function gives the facts of the cost of a night for the page. */
function costIndexFacts(night: Night, facts: ReturnType<typeof nightFacts>) {
  const { jobMinutes, jobMinutesStatus, wall, wallStatus, shards, widthCap } = facts.costModel.interval;
  return { date: night.date, jobMinutes, jobMinutesStatus, wall, wallStatus, shards, widthCap, budget: night.budget === undefined ? null : budgetLine(night.budget), thin: night.budget !== undefined && (night.budget.failedRead !== null || night.budget.fallback) };
}

/** This function gives the facts of a night that the prediction of `docs/SWEEP.md` scores. */
function nightFacts(state: State, night: Night) {
  const misses: Record<string, { misses: number; of: number }> = {};
  const ids = baselineIds(spaceOfState(state));
  BASELINE_ARM.forEach((name, k) => {
    const rows = state.summary.filter((r) => r.config === ids[k] && r.cell === "headline");
    misses[name] = { misses: rows.reduce((s, r) => s + r.misses, 0), of: rows.reduce((s, r) => s + r.n, 0) };
  });
  const better = Object.values(state.configs).filter((c) => c.decided === night.date && c.label === "better").length;
  const planned = night.shards.reduce((s, x) => s + x.planned, 0);
  const real = night.shards.reduce((s, x) => s + shardWallMinutes(x), 0);
  return {
    costModel: costModelScore(night),
    longestShard: Math.max(0, ...night.shards.map(shardWallMinutes)),
    newConfigs: (night.round1?.sampled ?? 0) + (night.round2?.sampled ?? 0),
    raced: night.race?.raced ?? 0,
    dropShare: night.race && night.race.raced > 0 ? night.race.dropped / night.race.raced : null,
    better,
    plannedMinutes: planned,
    realMinutes: real,
    misses,
    incumbent: INCUMBENT,
  };
}

/**
 * This function scores the cost model of a night. `interval` holds the claim of the plan (`docs/SWEEP.md`, "The cost claim").
 * The older claim stays beside it: one claim for each shard at p 0.6 within 25%, scored by Brier, with a stopped shard as a miss.
 */
function costModelScore(night: Night) {
  const rows = night.shards.map((s) => {
    const expected = s.planned * (night.cost?.[s.round]?.scale ?? 1);
    const hit = s.stopped !== true && Math.abs(s.real - expected) <= COST_CLAIM.within * expected;
    return { hit, brier: (COST_CLAIM.p - (hit ? 1 : 0)) ** 2 };
  });
  const hits = rows.filter((r) => r.hit).length;
  return { ...COST_CLAIM, shards: rows.length, hits, stopped: night.shards.filter((s) => s.stopped === true).length, brier: rows.length === 0 ? null : rows.reduce((s, r) => s + r.brier, 0) / rows.length, cost: night.cost ?? {}, interval: costClaimScore(night) };
}

/** This function gives the lines of the cost claim of a night. The night comes first, and the shards second. */
function costClaimLines(c: CostClaimScore, budget: BudgetFacts | undefined): string[] {
  const claim = (name: string, x: CostNightClaim | null, status: string): string => (x === null ? `${name}: ${status}, so it has no score.` : `${name}: ${x.real.toFixed(0)} real minutes, claim ${x.lo.toFixed(0)} to ${x.hi.toFixed(0)} from ${x.planned.toFixed(0)} planned, ${x.side}, Brier ${x.brier.toFixed(3)}.`);
  const lines = ["", `Cost claim at p ${c.p}, from the nights ${c.history?.nights.join(", ") || "none"}:`, "", `- ${claim("Job minutes of the night", c.jobMinutes, c.jobMinutesStatus)}`, `- ${claim("Wall of the rounds of the night", c.wall, c.wallStatus)}`];
  const s = c.shards;
  lines.push(s === null ? "- Shards: no history, so they have no score." : `- Shards: ${s.hits} of ${s.shards} in the interval x${s.lo.toFixed(2)} to x${s.hi.toFixed(2)}, ${s.low} low, ${s.high} high, ${s.stopped} stopped. Brier ${s.brier === null ? "none" : s.brier.toFixed(3)}. Width x${s.width.toFixed(2)}${s.overCap ? ` is over the cap x${c.widthCap}` : `, cap x${c.widthCap}`}. ${c.capNote}`);
  if (budget !== undefined) lines.push(`- ${budgetLine(budget)}`);
  lines.push("");
  return lines;
}

/** This function gives the summary of a night in Markdown. */
function nightMarkdown(state: State, night: Night, counts: Record<ConfigStatus, number>, facts: ReturnType<typeof nightFacts>, mapLines: string): string {
  const lines = [`# Sweep of ${night.date}`, "", `Epoch \`${state.epoch}\`, seed ${night.seed}${night.run ? `, run ${night.run}` : ""}.`, ""];
  lines.push("| Round | Configs | New | Jobs | Units | Shards | Planned minutes | Longest planned shard |", "|---|---|---|---|---|---|---|---|");
  for (const [k, r] of [["1", night.round1], ["2", night.round2]] as const) if (r) lines.push(`| ${k} | ${r.configs} | ${r.sampled} | ${r.jobs} | ${r.units} | ${r.shards} | ${r.minutes.toFixed(1)} | ${r.longest.toFixed(1)} |`);
  lines.push("", ...raceLines(night.race), "", `Note: ${RACE_NOTE_2026_11_02}`, "", `Status counts: ${JSON.stringify(counts)}.`, "");
  lines.push(`Shards: ${night.shards.length}, the longest ${facts.longestShard.toFixed(1)} real minutes. Planned ${facts.plannedMinutes.toFixed(1)} minutes in all, real ${facts.realMinutes.toFixed(1)}.`);
  const cm = facts.costModel;
  lines.push(`Cost model: scale ${Object.entries(cm.cost).map(([r, c]) => `round ${r} ${c.scale.toFixed(2)}`).join(", ") || "none"}. ${cm.hits} of ${cm.shards} shards within ${cm.within * 100}% of the expected minutes, ${cm.stopped} stopped. Brier ${cm.brier === null ? "none" : cm.brier.toFixed(3)} at p ${cm.p}.`);
  lines.push(...costClaimLines(cm.interval, night.budget));
  for (const s of night.shards) if (s.censored !== undefined) lines.push(`Round ${s.round} shard ${s.shard} stopped in the unit \`${s.censored.unit}\` (${s.censored.reason}). The unit took at least ${(s.censored.atLeastMs / 60000).toFixed(1)} minutes, and ${s.censored.configs.length} configs have no record.`);
  lines.push(`Drift of the baseline arm: ${night.drift} inputs. Values: ${night.values}. ${lostLine(night)}`, "", LOST_METHOD_NOTE, "");
  lines.push(...epochEndLines(night, state.carry?.result?.status === "carried"), ...epochCarryLines(state, night.date), waitingLine(night), `Kept records that gave a value on this night: ${night.kept ?? 0}.`, "", ...waitAgeLines(state), "", ...censoredLines(state), "");
  lines.push(mapLines, "");
  if (night.sameTwice !== undefined) lines.push(sameTwiceLine(night.sameTwice), "");
  if (night.oneRunLimitMs !== undefined) lines.push(secondRunLine(night.sentinels ?? []) ?? `No sentinel pair passed the limit of ${night.oneRunLimitMs / 1000} s, so the night has no read of the second run.`, "");
  lines.push("| Baseline config | Headline misses of the reference floor | Inputs |", "|---|---|---|");
  for (const [name, m] of Object.entries(facts.misses)) lines.push(`| \`${name}\` | ${m.misses} | ${m.of} |`);
  const best = Object.entries(state.configs)
    .filter(([, c]) => c.status === "alive")
    .sort(([, a], [, b]) => (b.mean ?? 0) - (a.mean ?? 0))
    .slice(0, 10);
  // Both weightings of the gain (L37): the mean of the family means and the mean of the inputs, with the family signs and their sign test.
  const num = (x: number | undefined): string => (x === undefined ? "" : x.toFixed(4));
  const signs = (s: { readonly wins: number; readonly losses: number; readonly ties: number } | undefined): string => (s === undefined ? "" : `${s.wins} / ${s.losses} / ${s.ties}`);
  lines.push("", "| Alive config | Label | Mean of the family means | Mean of the inputs | Families +/-/0 | Sign test p |", "|---|---|---|---|---|---|");
  for (const [id, c] of best) lines.push(`| \`${id}\` \`${configLabel(c.config, spaceOfState(state))}\` | ${labelLine(c, night.race?.held?.find((h) => h.config === id)?.missing ?? 0, night.race?.held?.find((h) => h.config === id)?.noRead === true)} | ${(c.mean ?? 0).toFixed(4)} | ${num(c.pooled)} | ${signs(c.signs)} | ${num(c.signs?.p)} |`);
  return lines.join("\n") + "\n";
}
