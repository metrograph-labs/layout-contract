// The joint benchmark (`docs/JOINT-BENCH.md`). Start it with `pnpm bench <command>`.
//
//   check [--corpus <set>]                                                  examines the claims of the committed manifest and its split file
//   smoke [--corpus <set>]                                                  packs and routes 1 input of each value of spacing with corners, and a stress input with straight
//   run --shards <n> --shard <i> --out <dir> [--slice pr] [--corpus <set>] [--lanes on] [--iterate on] [--cover on] [--pairs <id,id>]   writes <dir>/records-<i>.jsonl
//   plan --shards <n> [--slice pr] [--corpus <set>] [--lanes on] [--iterate on] [--cover on] [--pairs <id,id>]              prints the planned cost of each shard
//   Each of run, plan, resume and costs takes --pair-budget <text>: the time budget of each stage of a pair (parsePairBudget). A run with a budget holds its stamp.
//   sentinels --records <dir> --out <file> --seed <s> [--one-run-over <ms>] [--prior <file>]   writes the plan of the slow stages from the times of an earlier run, and prints the most minutes that it saves.
//                                                                            It leaves out the pairs of --prior, because the run does not measure them.
//   run --one-run <file>   A pack or a route over the limit of the plan has one timed run. The sentinel pairs of the plan keep two.
//   resume --records <dir> --out <dir> [--slice pr] [--corpus <set>] [--cover on] [--pairs <id,id>]   keeps the pairs of an earlier run with the stamp of this code (L101)
//   carry-probe --out <file> [--shards <n> --shard <i>] [--corpus <set>] [--cover on] [--pairs <id,id>]   writes the fingerprints of the installed engines (L147)
//   carry --records <dir> --from <dir> --to <dir> --from-commit <sha> --run <id> --out <dir> [--seed <s>] [--corpus <set>] [--cover on] [--pairs <id,id>]
//                                                                            keeps the records of an earlier run over an engine release, and writes the prior files and the audit (L147)
//   carry-audit --audit <file> --records <dir> [--out <file>]              compares the audit pairs with the records of the run, and fails on one difference (L147)
//   carry-engines --commit <sha>                                           prints the engines of the lockfile of a commit as name@version, for the probe of the earlier engines (L147)
//   costs --records <dir> [--corpus <set>] [--top <n>]                      prints the wall time of each pair, from the most time to the least
//   margins --records <dir> --run <id> --commit <sha> --engines <name=version,...> [--logs <file>] [--corpus <set>]   prints the margin set of a run as JSON (L143)
//   confirm --confirm on --records <dir> --out <dir>   writes the decision of L40: <dir>/confirm.json and <dir>/confirm.md
//   analyze --records <dir> --out <dir> [--slice pr] [--corpus <set>] [--allow-missing <file>] [--subset <file>] [--baseline <pair[,pair]>]
//           [--pair-budget <text>] [--part-minutes <n>] [--load-base <dir>] [--allow-partial on] [--compare <a:b[,a:b]>] [--exclude-pack <id[,id]>] [--oracle-without <id[,id]>] [--times <spec[,spec]>] [--jobs <file>] [--rank-top <n>]
//                                                                            writes <dir>/report.json and <dir>/report.md
//   probe --inputs <id[,id]> --out <dir> [--corpus <set>]                  writes <dir>/records-probe.jsonl and <dir>/probe.jsonl (L77)
//   families [--corpus <set>]                                               prints the JSON list of the probe groups: the tied largest inputs of each family (L81)
//   jobs --groups <file> --modes <m[,m]> --repeats <n> [--limits on] [--limit-repeats <n|auto>]   prints the JSON list of the jobs of the gate (L81)
//   gate --probes <dir> --expected <file> [--limit-mb <n>]                 examines the probes of the jobs of <file> and writes <dir>/gate.md (L81)
//   engine-change                                                           prints each version of this process that is not the version of the limits, or an empty line (L81)
//   refit --probes <dir> --run <id> --url <url> --head <sha> --out <dir>   writes <dir>/refit.json and <dir>/refit.md: the refit of the limits from the probes (L81)
//   refit-pr --run <id> [--causes <file>] [--trailer <text>] [--body-end <text>]   opens the draft pull request of the refit of the artifact memory-refit of a run (L81)
//                                                                            <file> has the cause of each rise past the noise. Without it, a rise stops the command, and the command writes a file to fill in
//                                                                            with lane pairs, also <dir>/report-without-lanes.json and .md
//
// The corpus is `joint-v2` by default. The slice `pr` is the small slice of the pull request: seed 1 of the specs with count 10 and of the fixed cases.
// The shards get the inputs by their planned cost (`plannedCost`, `planShards`). Each shard job computes the same plan.
// An input over 165 planned minutes goes to many shards in parts (`planParts`). `--part-minutes <n>` gives another limit, and each command of one run needs the same value.
// run writes each pair when it ends: the record to records-<i>.jsonl, and its wall time to pairs-<i>.ndjson. It stops at a clean point after `--deadline-minutes` (default SHARD_DEADLINE_MINUTES).
// `--prior <file>` on run and plan runs only the pairs that the file does not hold, and plans them from their measured times. The command resume writes that file.
// The cost model is data/cost-margins.json. scripts/fit-cost.ts writes it from the shard logs of a full run.
// analyze gives the gains over each baseline pair of `--baseline`. The default is `BASELINE` (rows+portfolio), and select+portfolio and pack+portfolio when the records have them.
// `--compare a:b` gives the misses and the scores of the pairs a and b, and the gain of a over b.
// The default compares select+portfolio and pack+portfolio with rows+portfolio, when the records have the two pairs. The entry `pack` is the choice of `pack()` of `packing`.
// The default also compares the graph-bfs pairs of L47 (`GRAPH_COMPARE`): each with rows+portfolio, and maxrects-bl-graph-bfs+portfolio with maxrects-bl+portfolio.
// `--exclude-pack` removes the records of the pack entries before the analysis. `--oracle-without` gives a second oracle without their pairs. Its default is select.
// When the records have the pack entry select, the report checks each of its records against the record of the member that its table picks.
// `--times` gives the route times of the specs. The default is `DENSE_HUBS`. `--jobs` reads the output of `gh run view <id> --json jobs` and gives the shard times.
// With the pair files of the shards, analyze also writes <dir>/shard-load.json: the load factor of each shard, the pairs near the budget of `--pair-budget`, and with `--load-base` the factor to an earlier run.
// `--rank-top` is the count of the rows of the ranking of the output groups in report.md. The default is `RANK_TOP`. report.json holds each group.
// The value `none` removes the default of `--baseline`, `--compare`, `--oracle-without` and `--times`.
// `--lanes on` adds the lane pairs of L13 (`laneEntries`) to run and to plan. The default is off.
// With the records of lane pairs, analyze compares each lane pair with its base pair, and the default of `--oracle-without` is the lane entries.
// `--iterate on` adds the iteration pairs of L11 (`iterEntries`) to run and to plan. The default is off. An iteration pair is also a lane pair.
// `--cover on` adds the pairs of the cover. `--cover-size <n>` lets the cover grow to the first n pairs of `fullCoverPairs`, and the plan prints the size and the full count.
// analyze also compares each iteration pair with a cap above 1 with round 1 of its chain, the pair `lanes-iter1` of the same pack entry and router.
// analyze reads the folds of the greedy portfolios from the split "default" of the split file of the corpus (corpus/splits).
// analyze fails when an input of the manifest has no measured record, unless the file of `--allow-missing` lists it. The files list one input id on each line.
// analyze also fails when an input has no record of a pair of the run, or when an end file of a shard (shard-end-<i>.ndjson) shows missing pairs. `--allow-partial on` permits both.
// analyze also writes response.json, the record of the explorer of the site on a stated sample of the records. `--response off` leaves it out.
import { spawnSync, type SpawnSyncOptions } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { caseProgress, startSupervisedProcess } from "@mark1russell7/rigor-bench/supervise";
import { Session, type HeapProfiler } from "node:inspector";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type LayoutInput, type LayoutRecord } from "@mark1russell7/layout-contract";
import {
  analyze,
  BASELINE,
  budgetCases,
  budgetTag,
  PROCESS_ENDED,
  superviseThroughStops,
  pairOptions,
  runPairIds,
  earlierOverruns,
  DENSE_HUBS,
  checkCorpus,
  CONFIRM_PLAIN_PAIRS,
  CONFIRM_SEEDS,
  confirmDefault,
  confirmIterate,
  confirmLanes,
  confirmMarkdown,
  expectedProbes,
  familyProbeGroups,
  gateJobs,
  GRAPH_COMPARE,
  gateMarkdown,
  idList,
  isLanePack,
  ITER_VARIANTS,
  iterEntries,
  iterPlanPairs,
  iterRoundsOf,
  jointCorpus,
  laneEntries,
  laneParts,
  lanePasses,
  loadSplit,
  MEMORY_GATE_MB,
  MEMORY_LIMITS,
  ENGINE_NAMES,
  engineChange,
  LIMIT_SOURCE,
  limitRepeatsFor,
  refitLimits,
  refitMarkdown,
  refitOfData,
  refitRefusal,
  causeProblems,
  causeTemplate,
  LIMIT_DATA,
  parseCauses,
  memoryGate,
  manifestJson,
  PACK_ENTRIES,
  packOf,
  pairId,
  pairRuns,
  repairShard,
  PORTFOLIO_ROUTER,
  RANK_TOP,
  plannedCost,
  planParts,
  planShards,
  shardParts,
  readSkeletons,
  reportMarkdown,
  sameTwiceLine,
  casesOfRecords,
  ONE_RUN_LIMIT_MS,
  oneRunPlan,
  oneRunSaving,
  readOneRunPlan,
  secondRunLineOf,
  secondRunRule,
  skeletonMarkdown,
  ROUTERS,
  runEnv,
  runInput,
  SELECT_PACK,
  selectMemberOf,
  SET,
  chosenCatalogOptions,
  defaultsPairOf,
  checkConfirmCorpus,
  coverOptions,
  fullCoverPairs,
  doneKey,
  joinLines,
  keyParts,
  measuredCost,
  pairFactors,
  PART_LIMIT_MS,
  parsePairBudget,
  parsePairLines,
  crossingsReport,
  isPairFile,
  isShardEndFile,
  jointResponseFile,
  readJsonLines,
  shardEndCheck,
  type ShardEndCheck,
  shardEndFile,
  runShard,
  benchStamp,
  benchStampLine,
  spaceStamp,
  auditReport,
  carryFiles,
  resumeFiles,
  carryProbe,
  localImports,
  lockVersions,
  mergeProbes,
  packFacts,
  shardOf,
  SHARD_DEADLINE_MINUTES,
  COST_MODEL,
  MARGIN_SETS,
  fitMarginSet,
  pairTotals,
  parseLogText,
  marginNote,
  pickMarginSet,
  SHARD_STEP_MINUTES,
  budgetMarginError,
  strategyCosts,
  strategyCostTable,
  SET_V2,
  SETS,
  SPACINGS,
  stepCount,
  analysisNoReads,
  confirmNoReads,
  cpuModels,
  parseCliOptions,
  type AnalysisInput,
  type AnalysisOptions,
  type CarryProbe,
  type CliOptions,
  type GateJob,
  type InputTotal,
  type JobFacts,
  type JointEntry,
  type JointManifest,
  type JointResponseRow,
  type InputPart,
  type JointSet,
  type MarginSet,
  type NamedText,
  type PairAllocation,
  type PairLine,
  type PartPlan,
  type ProbeResult,
  type RefitFile,
  type ShardCount,
  type ShardPlan,
} from "../src/index.ts";
import { commonStamp, shardLoadFile, shardLoadMarkdown } from "../src/shard-load.ts";

/** One input of the corpus and its entry in the manifest. */
interface SliceRow {
  readonly input: LayoutInput;
  readonly entry: JointEntry;
}

/** The plan of the shards of a run, with the pairs that an earlier run finished. */
interface ShardWork {
  readonly rows: readonly SliceRow[];
  readonly shards: number;
  readonly plan: ShardPlan;
  /** The plan with the parts of the large inputs. A run with derived pairs, and a confirmation, has none. */
  readonly divided?: PartPlan;
  readonly done: ReadonlySet<string>;
  readonly prior: readonly PairLine[];
  readonly note: string;
}

/** The counts of the end of a shard, without the counts that only its start knows. */
type ShardEndCount = Pick<ShardCount, "pairsDone" | "pairsMissing" | "stopped">;

/** The work of one shard under the time budget. */
interface SupervisedShard {
  readonly rows: readonly SliceRow[];
  readonly budget: NonNullable<ReturnType<typeof parsePairBudget>>;
  readonly done: ReadonlySet<string>;
  readonly prior: readonly PairLine[];
  readonly file: string;
  readonly pairFile: string;
  readonly progressFile: string;
  readonly stamp: string;
  readonly deadlineMinutes: number;
  readonly shard: number;
  readonly env: ReturnType<typeof runEnv>;
  readonly commit: string | undefined;
  readonly onEnd: (count: ShardEndCount) => void;
}

/** One line of probe.jsonl: the memory facts of one pair. The memory values are in MB. */
interface ProbeFact {
  readonly input: string;
  readonly pair: string;
  readonly ms: number;
  readonly heapBefore: number;
  readonly heapLive: number | null;
  readonly rss: number;
  readonly external: number;
  readonly buffers: number;
  readonly maxRss: number;
  readonly allocMb: number | null;
  readonly cpu: string;
  readonly mode: string;
}

/** The fields of one line of summary.jsonl that the gate reads. A mode without a sampler or a forced GC writes null. */
interface ProbeSummary {
  readonly allocMb: number | null;
  readonly liveMaxMb: number | null;
}

/** This function tells if a name is the name of a joint corpus. */
const isSet = (name: string): name is JointSet => SETS.some((s) => s === name);

const [command, ...rest] = process.argv.slice(2);
/** The options of the commands of this script. A name outside the table, a name with no value and a number that is not a number stop the script. */
const OPTIONS: CliOptions = {
  ...Object.fromEntries(
    ["allow-missing", "allow-partial", "audit", "baseline", "body-end", "causes", "child", "commit", "compare", "confirm", "corpus", "cover", "engines", "exclude-pack", "expected", "from", "from-commit", "groups", "head", "inputs", "iterate", "jobs", "lanes", "limit-repeats", "load-base", "limits", "logs", "modes", "one-run", "oracle-without", "out", "pair-budget", "pairs", "prior", "probes", "records", "response", "run", "seed", "slice", "subset", "times", "to", "trailer", "url"].map((name) => [name, {}]),
  ),
  shards: { type: "integer", min: 1 },
  "cover-size": { type: "integer", min: 1 },
  shard: { type: "integer", min: 0 },
  "deadline-minutes": { type: "number", min: 0 },
  "part-minutes": { type: "number", min: 0 },
  top: { type: "integer", min: 0 },
  "rank-top": { type: "integer", min: 0 },
  repeats: { type: "integer", min: 1 },
  "limit-mb": { type: "number", min: 0 },
  quantile: { type: "number", min: 0 },
  "one-run-over": { type: "number", min: 0 },
};
const args = parseCliOptions(OPTIONS, rest);
const setName = args["corpus"] ?? SET_V2;
if (!isSet(setName)) throw new RangeError(`The corpus is one of ${SETS.join(", ")}, not "${setName}".`);
const set: JointSet = setName;
// The lane pairs of L13 run only with `--lanes on`. Thus the default plan and the default records do not change.
if (args["lanes"] !== undefined && args["lanes"] !== "on" && args["lanes"] !== "off") throw new RangeError(`The option --lanes is on or off, not "${args["lanes"]}".`);
// `--confirm on` is the run of L40: the pairs of `CONFIRM_PAIRS` on the seeds of `CONFIRM_SEEDS`. It replaces `--lanes` and `--iterate`.
if (args["confirm"] !== undefined && args["confirm"] !== "on" && args["confirm"] !== "off") throw new RangeError(`The option --confirm is on or off, not "${args["confirm"]}".`);
const confirming = args["confirm"] === "on";
if (confirming) checkConfirmCorpus(set);
// `--part-minutes <n>` is the planned time over which the plan divides an input (`PART_LIMIT_MS`). Each command of one run needs the same value.
const partLimit = args["part-minutes"] === undefined ? PART_LIMIT_MS : Number(args["part-minutes"]) * 60_000;
const pairBudget = args["pair-budget"] === undefined ? undefined : parsePairBudget(args["pair-budget"]);
if (pairBudget !== undefined && (confirming || args["iterate"] === "on")) throw new RangeError("The option --pair-budget holds the plain pairs, the lane pairs, the skeleton pairs and the optimizer pairs, so it does not go with --confirm or --iterate.");
// The supervisor of a shard with a budget starts this script again with --child on, so one process runs each pair until a pair passes its budget.
const supervised = args["child"] === "on";
if (confirming && (args["lanes"] !== undefined || args["iterate"] !== undefined)) throw new RangeError("The option --confirm replaces --lanes and --iterate.");
// The iteration pairs of L11 run only with `--iterate on`, for the same reason.
if (args["iterate"] !== undefined && args["iterate"] !== "on" && args["iterate"] !== "off") throw new RangeError(`The option --iterate is on or off, not "${args["iterate"]}".`);
const iterate = confirming ? confirmIterate() : args["iterate"] === "on" ? iterEntries() : [];
// The pairs of the cover run only with `--cover on`, for the same reason.
if (args["cover"] !== undefined && args["cover"] !== "on" && args["cover"] !== "off") throw new RangeError(`The option --cover is on or off, not "${args["cover"]}".`);
if (confirming && args["cover"] === "on") throw new RangeError("The option --confirm replaces the option --cover.");
// `--cover-size <n>` lets the cover grow to the first n pairs of `fullCoverPairs`. Each command of one run needs the same size, as it needs the same `--cover`.
if (args["cover-size"] !== undefined && args["cover"] !== "on") throw new RangeError("The option --cover-size needs the option --cover on.");
// `--pairs <id,id>` runs only these pairs of the cover and the baseline pair (L98). It replaces `--cover`, `--lanes` and `--iterate`.
// The list can also name lane pairs, skeleton pairs and optimizer pairs. Their base pairs then run too.
// A pair can also give options to its router, for example `rows+springs?iterations=10` (`chosenCatalogOptions`).
if (args["pairs"] !== undefined && (confirming || args["cover"] !== undefined || args["lanes"] !== undefined || args["iterate"] !== undefined)) {
  throw new RangeError("The option --pairs replaces --cover, --lanes and --iterate, and --confirm replaces --pairs.");
}
const cover: Partial<ReturnType<typeof chosenCatalogOptions>> = args["pairs"] !== undefined ? chosenCatalogOptions(args["pairs"].split(",").map((id) => id.trim()).filter((id) => id !== "")) : args["cover"] === "on" ? coverOptions(args["cover-size"] === undefined ? undefined : Number(args["cover-size"])) : {};
const lanes = confirming ? confirmLanes() : args["lanes"] === "on" ? laneEntries() : (cover.lanes ?? []);
const skeletons = cover.skeletons ?? [];
const optimized = cover.optimized ?? [];
const derived = { lanes, skeletons, optimized };
// A resume needs one list of the pairs of each input, so the lane pairs, the iteration pairs and `--confirm` do not take `--prior`.
if (args["prior"] !== undefined && (confirming || lanes.length > 0 || iterate.length > 0 || skeletons.length > 0 || optimized.length > 0)) throw new RangeError("The option --prior does not go with --confirm, --lanes, --iterate, a skeleton pair or an optimizer pair.");
const expectedPairs = confirming ? CONFIRM_PLAIN_PAIRS : (cover.pairs ?? PACK_ENTRIES.flatMap((entry) => ROUTERS.map((router) => pairId(entry.id, router))));
// The ids of all the pairs of an input, in the order of the records. The iteration pairs have no id here, because a budget and a resume do not take them.
const runIds = runPairIds(expectedPairs, derived);

/** This function tells if each name has a version. The text `name` with no `=` has none. */
const namedVersions = (engines: Readonly<Record<string, string | undefined>>): engines is Record<string, string> => Object.values(engines).every((v) => v !== undefined && v !== "");

/** This function gives the installed version of the package `@mark1russell7/<name>`. */
function installedVersion(name: string): string {
  return (JSON.parse(readFileSync(new URL(`../node_modules/@mark1russell7/${name}/package.json`, import.meta.url), "utf8")) as { readonly version: string }).version;
}

/** This function gives the versions of `ENGINE_NAMES` of this process: the node runtime and the installed engines. */
function engineVersions(): Record<string, string> {
  return Object.fromEntries(ENGINE_NAMES.map((name) => [name, name === "node" ? process.versions.node : installedVersion(name)]));
}

/**
 * This function gives the stamp of this code on this corpus. Records join only with records of the same stamp.
 * It holds the corpus, the version and the fingerprint of the space (`spaceStamp`), the code that a pair runs, the engines of the lock file and the pair budget (`benchStamp`).
 * The hash of each input is a second check, in `priorLines` and in the command resume. Its line in a log has the hash of each part, so a new stamp names its cause (`benchStampLine`).
 */
let runStampResult: ReturnType<typeof benchStamp> | undefined;
const stampOfRun = (): ReturnType<typeof benchStamp> => (runStampResult ??= benchStamp(fileURLToPath(new URL("../../../", import.meta.url)), { corpus: set, space: spaceStamp(), pairBudget: pairBudget?.text }));

/** This function gives the pair lines of `--prior` for the rows of a slice. Without the option it gives undefined. */
async function priorLines(rows: readonly SliceRow[]): Promise<readonly PairLine[] | undefined> {
  if (args["prior"] === undefined) return undefined;
  const hashes = new Map(rows.map(({ input, entry }) => [entry.id, input.hash ?? ""]));
  return joinLines(readFileSync(args["prior"], "utf8"), (await stampOfRun()).stamp, hashes, new Set(expectedPairs)).lines;
}

/** This function gives the inputs and their manifest entries, in the order of the corpus, for the slice of the arguments. */
function corpusSlice(): SliceRow[] {
  const { manifest, inputs } = jointCorpus(set, confirming ? { seeds: CONFIRM_SEEDS } : {});
  const rows = inputs.map((input, i) => ({ input, entry: manifest.inputs[i]! }));
  if (args["slice"] === undefined) return rows;
  if (args["slice"] !== "pr") throw new RangeError(`The slice is "pr", not "${args["slice"]}".`);
  return prSlice(rows);
}

/** This function gives the shard plan of the slice for the count of the shards of the arguments. Each input has the cost of `plannedCost`: the predicted cost times the margin of its spec. */
async function shardPlan(): Promise<ShardWork> {
  const shards = Number(args["shards"] ?? 1);
  const rows = corpusSlice();
  // A budget that lets one pair run past the step limit stops the plan, the resume and each shard before a pair runs (L142).
  if (pairBudget !== undefined) {
    const inputs = rows.map((row) => ({ id: row.entry.id, boxes: row.input.boxes.length }));
    const error = budgetMarginError(budgetCases(inputs, runIds, pairBudget), Number(args["deadline-minutes"] ?? SHARD_DEADLINE_MINUTES), SHARD_STEP_MINUTES);
    if (error !== undefined) throw new RangeError(error);
  }
  // The lane passes use the lane term of the cost model. The rounds of the iteration pairs have no fit yet, so they cost `LANE_PASS_COST` pairs.
  const pairs = expectedPairs.length + iterPlanPairs(iterate);
  // A skeleton pair has 1 more pack and 1 route, and an optimizer pair has 1 run of the optimizer and 1 route. Each one costs one lane pass.
  const passes = lanePasses(lanes) + skeletons.length + optimized.length;
  const prior = await priorLines(rows);
  // The margins of the pair set of this plan, or of the set with the largest overlap (L143). The note says which set the plan uses.
  const pick = pickMarginSet(MARGIN_SETS, set, expectedPairs);
  const margins = pick?.set;
  const note = marginNote(pick, expectedPairs, "cost-margins.json", { packing: installedVersion("packing"), highways: installedVersion("highways") });
  // An iteration pair and a derived pair read the routes of other pairs, so an input with them stays on one shard.
  if (prior === undefined && (pairs !== expectedPairs.length || passes > 0 || confirming)) return { rows, shards, plan: planShards(costedRows(rows, pairs, passes, margins), shards), done: new Set(), prior: [], note };
  // With a prior run, each input costs only its missing pairs, and each pair costs its measured time against the plan.
  const done = new Set((prior ?? []).map((line) => doneKey(line.input, line.strategy)));
  const units = costedRows(rows, 1, 0, margins);
  const unitOf = new Map(units.map((item) => [item.id, item.cost]));
  const factors = pairFactors(prior ?? [], (id) => unitOf.get(id));
  const items = units.map(({ id, spec, cost }) => ({ id, spec, pairs: expectedPairs.filter((pair) => !done.has(doneKey(id, pair))).map((pair) => ({ pair, cost: measuredCost(cost, [pair], factors) })) }));
  // An input over the limit of a part goes to many shards, so no shard reaches its deadline.
  const divided = planParts(items, shards, partLimit);
  return { rows, shards, plan: divided.plan, divided, done, prior: prior ?? [], note };
}

/**
 * This function runs one shard under the time budget. A child runs the pairs, and the supervisor writes the tagged record of each pair that did not finish.
 * A stop can cut the last line of a file, so the supervisor repairs the files before each child and each tag. A resume thus runs no pair two times.
 */
async function superviseShard({ rows, budget, done, prior, file, pairFile, progressFile, stamp, deadlineMinutes, shard, env, commit, onEnd }: SupervisedShard): Promise<void> {
  const started = Date.now();
  const byId = new Map(rows.map((row) => [row.entry.id, row]));
  const repair = () => {
    const recordText = readFileSync(file, "utf8");
    const pairText = readFileSync(pairFile, "utf8");
    const whole = repairShard(recordText, pairText, stamp);
    if (whole.records !== recordText) writeFileSync(file, whole.records);
    if (whole.pairs !== pairText) writeFileSync(pairFile, whole.pairs);
    return whole.keys;
  };
  const inputs = rows.map((row) => ({ id: row.entry.id, boxes: row.input.boxes.length }));
  const cases = budgetCases(inputs, runIds, budget);
  const budgetOf = new Map(cases.map((item) => [item.id, item.budgetMs]));
  const result = await superviseThroughStops({
    cases,
    done,
    earlier: earlierOverruns(prior, inputs),
    progressFile,
    start: () => {
      repair();
      const left = Math.max(0, deadlineMinutes - (Date.now() - started) / 60000);
      return startSupervisedProcess([process.execPath, ...process.execArgv, ...process.argv.slice(1), "--child", "on", "--deadline-minutes", String(left)]);
    },
    onRetry: (key) => {
      const { input: id, pair } = keyParts(key);
      console.log(`  pair ${pair} on ${id}: the process ended. The pair runs again in a new process.`);
    },
    onEnd: (ended, stopped) => {
      // A pair can write its record just before the stop. That pair has its result.
      if (repair().has(ended.id)) return;
      const { input: id, pair } = keyParts(ended.id);
      const { input, entry } = byId.get(id)!;
      const plain = budgetTag(ended, budget);
      const tag = stopped ? { ...plain, facts: { ...plain.facts, budgetMs: budgetOf.get(ended.id), cause: PROCESS_ENDED } } : plain;
      const first = pairRuns(input, entry.cell, { env, corpus: set, ...cover, ...pairOptions([pair], derived), tags: new Map([[pair, tag]]), ...(commit === undefined ? {} : { commit }) }).next().value;
      if (first === undefined) throw new Error(`The pair ${pair} on ${id} gave no record for its tag.`);
      const { record } = first;
      appendFileSync(file, JSON.stringify(record) + "\n");
      appendFileSync(pairFile, JSON.stringify({ stamp, input: id, inputHash: input.hash ?? "", strategy: pair, wallMs: ended.kind === "over-budget" ? ended.budgetMs : 0, tag: ended.kind, ...(ended.kind === "over-budget" ? { stage: ended.stage } : {}), ...(stopped ? { cause: PROCESS_ENDED } : {}) }) + "\n");
      console.log(`  pair ${pair} on ${id}: ${tag.reason}, budget ${budget.text} min`);
      if (stopped) console.log(`::warning title=A pair ended its process::The pair ${pair} on ${id} ended the process of shard ${shard} two times, for example with a full heap. The shard goes on with the other pairs.`);
    },
  });
  const lines = parsePairLines(readFileSync(pairFile, "utf8"), stamp).lines;
  onEnd({ pairsDone: lines.length, pairsMissing: result.left.length, stopped: result.left.length > 0 && Date.now() - started >= deadlineMinutes * 60000 });
  const over = lines.filter((line) => line.tag === "over-budget" && line.cause === undefined).length;
  const notRun = lines.filter((line) => line.tag === "not-run").length;
  const end = `Shard ${shard}: ${lines.length} pairs done, ${result.left.length} pairs missing, ${over} over budget, ${notRun} not run, ${result.starts} processes, ${lines.filter((line) => line.cause !== undefined).length} ended their process`;
  console.log(end);
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  if (summary !== undefined) appendFileSync(summary, `${end}\n\n${strategyCostTable(strategyCosts(lines), 10)}\n`);
  // A child that a signal stopped has the code null. The supervisor then starts another child for the pairs that are left. It leaves pairs only after `PROCESS_STOPS` such children, or when no pair was in progress.
  const failed = result.code !== null ? result.code !== 0 : result.left.length > 0;
  if (failed) process.exit(result.code ?? 1);
}

/** This function reads the files of a folder, with their names below it. The files can be in folders: `gh run download` writes each artifact into a folder of its name. */
function readFiles(dir: string): NamedText[] {
  return readdirSync(dir, { recursive: true }).map(String).sort().filter((name) => statSync(join(dir, name)).isFile()).map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") }));
}

/**
 * This function reads the records of a folder. The files can be in folders: `gh run download` writes each artifact into a folder of its name.
 * It leaves out a last line that a stop cut, and it says so. The pair of that line then has no record.
 */
function readRecords(dir: string): LayoutRecord[] {
  const records: LayoutRecord[] = [];
  for (const name of readdirSync(dir, { recursive: true }).map(String).filter((n) => n.endsWith(".jsonl")).sort()) {
    const read = readJsonLines<LayoutRecord>(readFileSync(join(dir, name), "utf8"));
    for (const row of read.rows) records.push(row);
    if (read.cut) console.log(`::warning::The last line of ${name} is cut, so its pair has no record.`);
  }
  return records;
}

/** This function examines the end files of the shards of a folder. It gives `undefined` for a run with no end files. */
function readShardEnds(dir: string): ShardEndCheck | undefined {
  const names = readdirSync(dir, { recursive: true }).map(String).filter(isShardEndFile).sort();
  return shardEndCheck(names.map((name) => readFileSync(join(dir, name), "utf8")));
}

/** This function fails the command when a shard has missing pairs. The report is complete at that time, so the workflow can show it. */
function failOpenShards(ends: ShardEndCheck | undefined): void {
  if (ends === undefined || ends.open.length === 0 || args["allow-partial"] === "on") return;
  console.error(`${ends.open.length} of ${ends.shards} shards have missing pairs: ${ends.open.map((s) => `${s.shard} (${s.reason})`).join(", ")}. Resume the run, or permit a partial analysis with --allow-partial on.`);
  process.exitCode = 1;
}

/** This function gives the rows of the slice `pr` of rows: seed 1 of the specs with count 10 and of the fixed cases. */
function prSlice(rows: readonly SliceRow[]): SliceRow[] {
  return rows.filter(({ entry }) => entry.id.endsWith("/s1") && (entry.cell.count === "10" || entry.id.includes("/edge-cases.")));
}

/** This function gives the versions of the engines of a carry: the engines and the contract of this process. */
function carryEngines(): Record<"packing" | "highways" | "layout-contract", string> {
  return { packing: installedVersion("packing"), highways: installedVersion("highways"), "layout-contract": installedVersion("layout-contract") };
}

/** This function reads the probe documents of a file, or of each JSON file of a folder (the artifacts of the shards of a probe job). */
function probeFiles(path: string): CarryProbe[] {
  const files = existsSync(path) && !path.endsWith(".json") ? readdirSync(path, { recursive: true }).map(String).filter((n) => n.endsWith(".json")).sort().map((n) => join(path, n)) : [path];
  if (files.length === 0) throw new RangeError(`${path} has no probe files.`);
  return files.map((file) => JSON.parse(readFileSync(file, "utf8")) as CarryProbe);
}

/** This function gives the facts of the inputs of a slice for the analysis. */
function analysisInputs(slice: readonly SliceRow[]): AnalysisInput[] {
  return slice.map(({ entry }) => ({
    id: entry.id,
    seed: Number(/\/s(\d+)$/.exec(entry.id)![1]),
    spec: entry.id.replace(/\/s\d+$/, ""),
    kind: entry.id.split("/")[1]!.split(".")[0]!,
    cell: entry.cell,
    ...(entry.stress === true ? { stress: true } : {}),
  }));
}

/** This function gives the id, the spec and the planned cost of each row. */
function costedRows(rows: readonly SliceRow[], pairs: number, passes: number, margins?: MarginSet): { id: string; spec: string; cost: number }[] {
  return rows.map(({ input, entry }) => {
    const spec = entry.id.replace(/\/s\d+$/, "");
    return { id: entry.id, spec, cost: plannedCost(spec, input.boxes.length, input.edges?.length ?? 0, pairs, passes, margins) };
  });
}

/** This function reads a file of input ids. An id outside the corpus is an error. */
function idFile(file: string): string[] {
  const ids = idList(readFileSync(file, "utf8"));
  const known = new Set(jointCorpus(set).manifest.inputs.map((e) => e.id));
  const bad = ids.filter((id) => !known.has(id));
  if (bad.length > 0) throw new RangeError(`${file} has ${bad.length} ids outside the corpus ${set}, for example ${bad[0]}.`);
  return ids;
}

if (command === "check") {
  // The committed manifest must be the manifest of the code, and its claims must hold on the inputs of the code.
  const file = join(dirname(fileURLToPath(import.meta.url)), "..", "corpus", set, "corpus.json");
  const committed = readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const { manifest, inputs } = jointCorpus(set);
  const fresh = manifestJson(manifest);
  let failed = false;
  if (committed !== fresh) {
    console.error(`${file} is not the manifest of the code. Start pnpm corpus ${set}.`);
    failed = true;
  }
  const breaks = checkCorpus(JSON.parse(committed) as JointManifest, inputs);
  for (const b of breaks) console.error(`claim ${b.claim}: ${b.detail} Inputs: ${b.inputs.slice(0, 10).join(", ")}${b.inputs.length > 10 ? ` and ${b.inputs.length - 10} more` : ""}.`);
  if (breaks.length > 0) failed = true;
  try {
    const folds = loadSplit(JSON.parse(committed) as JointManifest);
    console.log(`${set}: the split file has ${folds.length} folds in the split default.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    failed = true;
  }
  console.log(`${set}: ${inputs.length} inputs, ${breaks.length} broken claims.`);
  if (failed) process.exit(1);
} else if (command === "smoke") {
  // For each value of spacing: the first input of seed 1 with count 10 and edges, packed by the first pack entry with no overflow and no overlap, and routed by corners.
  // A stress input has no space between its boxes. It is the control of the counter, so `straight` routes it: its lines must cross the boxes. Since highways 0.23, `corners` goes around most of them. Each input of joint-v1 has gap 0 and margin 0, so it is a stress input.
  const rows = corpusSlice().filter(({ entry, input }) => entry.id.endsWith("/s1") && entry.cell.count === "10" && (input.edges?.length ?? 0) > 0);
  const values = set === SET ? ["none"] : SPACINGS;
  let failed = false;
  for (const value of values) {
    const candidates = rows.filter(({ entry }) => (entry.cell.spacing ?? "none") === value);
    let done = false;
    for (const { input, entry } of candidates) {
      const stress = entry.stress === true || set === SET;
      const router = stress ? "straight" : "corners";
      for (const pack of PACK_ENTRIES) {
        const [r] = runInput(input, entry.cell, { packs: [pack], routers: [router], corpus: set });
        if (r === undefined || r.skipped !== undefined) continue;
        if ((r.measures["pack.overflow"] ?? 0) > 0 || (r.hard["pack.no-overlap"] ?? 0) > 0 || (r.measures["joint.routes"] ?? 0) === 0) continue;
        const breaks = r.hard["route.no-pass-through"] ?? 0;
        const ok = stress ? breaks > 0 : breaks === 0;
        console.log(`${value}: ${input.id} ${pack.id}+${router}, ${r.measures["joint.routes"]} routes, ${breaks} breaks of no-pass-through: ${ok ? "ok" : "FAIL"}`);
        if (!ok) failed = true;
        done = true;
        break;
      }
      if (done) break;
    }
    if (!done) {
      console.error(`${value}: there is no input with routes and a clean pack.`);
      failed = true;
    }
  }
  if (failed) process.exit(1);
} else if (command === "plan") {
  const { plan, divided, done, rows, note } = await shardPlan();
  const min = (ms: number): string => (ms / 60000).toFixed(1);
  console.log(note);
  if (args["cover"] === "on") console.log(`The cover has ${expectedPairs.length} of ${fullCoverPairs().length} pairs.`);
  if (args["prior"] !== undefined) console.log(`${done.size} pairs of ${rows.length * expectedPairs.length} have records. The plan holds only the missing pairs.`);
  const loads = plan.loads.map((l, i) => ({ l, i })).sort((a, b) => b.l - a.l);
  const sum = plan.loads.reduce((s, l) => s + l, 0);
  console.log(`${set}: ${plan.shards.length} shards, ${min(sum)} predicted minutes in all, ${min(sum / plan.shards.length)} on average.`);
  const large = [...(divided?.parts.values() ?? [])].filter((part) => part.parts > 1 && part.part === 1);
  if (large.length > 0) console.log(`${large.length} inputs are over ${min(partLimit)} minutes, so the plan divides them: ${large.map((part) => `${part.input} (${part.parts} parts)`).join(", ")}.`);
  for (const { l, i } of loads.slice(0, 10)) console.log(`shard ${i}: ${min(l)} min, ${plan.shards[i]!.length} inputs, the most costly ${plan.shards[i]!.at(-1)}`);
} else if (command === "run") {
  const shard = Number(args["shard"] ?? 0);
  const out = args["out"] ?? "bench-out";
  mkdirSync(out, { recursive: true });
  const file = join(out, `records-${shard}.jsonl`);
  const pairFile = join(out, `pairs-${shard}.ndjson`);
  const progressFile = join(out, `progress-${shard}.log`);
  // A child continues the files of its shard, and its supervisor made them empty.
  if (!supervised) {
    writeFileSync(file, "");
    writeFileSync(pairFile, "");
  }
  const deadlineMinutes = Number(args["deadline-minutes"] ?? SHARD_DEADLINE_MINUTES);
  if (!(Number.isFinite(deadlineMinutes) && deadlineMinutes >= 0)) throw new RangeError(`The option --deadline-minutes is a number of 0 or more, not "${args["deadline-minutes"]}".`);
  const env = runEnv();
  const commit = process.env["GITHUB_SHA"];
  const { rows: all, shards, plan, divided, done: recorded, prior } = await shardPlan();
  if (!(Number.isInteger(shard) && shard >= 0 && shard < shards)) throw new RangeError(`The shard is an integer from 0 to ${shards - 1}, not ${shard}.`);
  // The plan gives the inputs of this shard from the least predicted cost to the most.
  const byId = new Map(all.map((row) => [row.entry.id, row]));
  // The pairs of a large input that other shards run are in `done`, so this shard leaves them out.
  const work = divided === undefined ? { inputs: plan.shards[shard]!, done: recorded, divided: new Map<string, readonly InputPart[]>() } : shardParts(divided, shard, recorded, expectedPairs);
  const { done } = work;
  const rows = work.inputs.map((id) => byId.get(id)!);
  console.log(`${set} shard ${shard} of ${shards}: ${rows.length} inputs, ${(plan.loads[shard]! / 60000).toFixed(1)} predicted minutes`);
  if (!supervised) for (const part of [...work.divided.values()].flat()) console.log(`${part.input}: part ${part.part} of ${part.parts}, ${part.pairs.length} pairs`);
  // A pair that runs for more than SLOW_PAIR_MS prints one line with its time and the heap, so a log shows the pair of a heap failure.
  // The lines have no "records", so fit-cost.ts does not read them.
  const SLOW_PAIR_MS = 5000;
  const mb = (bytes: number): number => Math.round(bytes / 2 ** 20);
  const { stamp } = await stampOfRun();
  if (!supervised) console.log(benchStampLine(await stampOfRun()));
  // The end file has the line "started" before the first pair, so a shard that a step limit stops is not silent. A child writes no line.
  const planned = rows.reduce((sum, { entry }) => {
    const left = runIds.filter((pair) => !done.has(doneKey(entry.id, pair))).length;
    return left === 0 ? sum : sum + left + iterate.length;
  }, 0);
  const endFile = join(out, shardEndFile(shard));
  const shardEnd = (state: "started" | "ended", count: ShardEndCount): void => appendFileSync(endFile, JSON.stringify({ stamp, shard, shards, state, ...count }) + "\n");
  if (!supervised) {
    writeFileSync(endFile, "");
    shardEnd("started", { pairsDone: 0, pairsMissing: planned, stopped: false });
  }
  if (pairBudget !== undefined && !supervised) {
    await superviseShard({ rows, budget: pairBudget, done, prior, file, pairFile, progressFile, stamp, deadlineMinutes, shard, env, commit, onEnd: (count) => shardEnd("ended", count) });
    process.exit(0);
  }
  const progress = supervised ? caseProgress(progressFile) : undefined;
  // A later child leaves out the pairs on the disk. The plan does not read them, so each child has the same shards.
  const finished = supervised ? new Set([...done, ...parsePairLines(readFileSync(pairFile, "utf8"), stamp).lines.map((line) => doneKey(line.input, line.strategy))]) : done;
  // The plan of the slow stages. Each child of the supervisor reads the same file, because it has the arguments of its parent.
  const oneRun = args["one-run"] === undefined ? undefined : readOneRunPlan(JSON.parse(readFileSync(args["one-run"], "utf8")));
  const plainPairs = new Map(expectedPairs.map((pair) => [pair, pair]));
  if (oneRun !== undefined && !supervised) console.log(`A pack or a route over ${oneRun.limitMs / 1000} s has one timed run. The plan has ${oneRun.sentinels.length} sentinels.`);
  const lines: PairLine[] = [];
  let recordCount = 0;
  let skipped = 0;
  const count = runShard({
    rows: rows.map((row) => ({ id: row.entry.id, inputHash: row.input.hash ?? "", row })),
    pairs: runIds,
    extra: iterate.length,
    done: finished,
    stamp,
    deadlineMs: deadlineMinutes * 60000,
    now: () => performance.now(),
    // freeRoutes frees the routes that no lane pair and no iteration pair reads, so a large input fits in the heap (L63).
    runPairs: ({ input, entry }, missing) =>
      pairRuns(input, entry.cell, { env, corpus: set, lanes, iterate, freeRoutes: true, ...(progress === undefined ? {} : { onStart: (pair, phase) => progress.start(doneKey(input.id, pair), phase) }), ...cover, ...(confirming ? { pairs: CONFIRM_PLAIN_PAIRS } : {}), ...(missing === undefined ? {} : pairOptions(missing, derived)), ...(oneRun === undefined ? {} : { secondRun: secondRunRule(oneRun, input.id, plainPairs) }), ...(commit === undefined ? {} : { commit }) }),
    write: (record, line) => {
      appendFileSync(file, JSON.stringify(record) + "\n");
      appendFileSync(pairFile, JSON.stringify(line) + "\n");
      progress?.end(doneKey(line.input, line.strategy));
      lines.push(line);
      recordCount += 1;
      if (record.skipped !== undefined) skipped += 1;
      if (line.wallMs > SLOW_PAIR_MS) console.log(`  pair ${line.strategy}: ${Math.round(line.wallMs)} ms, heap ${mb(process.memoryUsage().heapUsed)} MB`);
    },
    onInput: ({ input }, ms) => {
      console.log(`  peak rss ${mb(process.resourceUsage().maxRSS * 1024)} MB after ${input.id}`);
      // The line of a part has the form of a unit of the sweep, so `parseLogText` adds the parts of an input. A shard with two parts of one input has one line, with the number of the first part and the counts of both.
      const part = work.divided.get(input.id)?.[0];
      console.log(`${input.id}${part === undefined ? "" : `#${part.part}`}: ${recordCount} records, ${skipped} skipped, ${Math.round(ms)} ms${part === undefined ? "" : `, ${recordCount} pairs, 0 lane passes`}`);
      recordCount = 0;
      skipped = 0;
    },
  });
  if (!supervised) shardEnd("ended", count);
  const end = `Shard ${shard}: ${count.pairsDone} pairs done, ${count.pairsMissing} pairs missing${count.stopped ? `, stopped at the deadline of ${deadlineMinutes} minutes` : ""}.`;
  console.log(end);
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  if (summary !== undefined && !supervised) appendFileSync(summary, `${end}\n\n${strategyCostTable(strategyCosts(lines), 10)}\n`);
} else if (command === "sentinels") {
  if (args["records"] === undefined || args["out"] === undefined || args["seed"] === undefined) throw new RangeError("The arguments of sentinels are --records <dir> --out <file> --seed <s>.");
  const earlier = readRecords(args["records"]);
  if (earlier.length === 0) throw new RangeError(`${args["records"]} has no records, so there is no time to choose the sentinels.`);
  const kept = args["prior"] === undefined ? new Set<string>() : new Set(parsePairLines(readFileSync(args["prior"], "utf8"), (await stampOfRun()).stamp).lines.map((line) => doneKey(line.input, line.strategy)));
  const records = earlier.filter((r) => !kept.has(doneKey(r.input, r.strategy)));
  const plan = oneRunPlan(casesOfRecords(records), { limitMs: Number(args["one-run-over"] ?? ONE_RUN_LIMIT_MS), seed: args["seed"] });
  writeFileSync(args["out"], JSON.stringify(plan, null, 2) + "\n");
  const saving = oneRunSaving(records, plan);
  for (const s of plan.sentinels) console.log(`sentinel (${s.reason}, ${s.group}): ${s.key.replaceAll("\n", " ")}`);
  console.log(`${saving.rows} of ${records.length} records have a stage over ${plan.limitMs / 1000} s. The plan removes ${saving.stages} second runs, at most ${saving.minutes.toFixed(1)} minutes.`);
} else if (command === "resume") {
  if (args["records"] === undefined || args["out"] === undefined) throw new RangeError("The arguments of resume are --records <dir> --out <dir>.");
  mkdirSync(args["out"], { recursive: true });
  const rows = corpusSlice();
  const hashes = new Map(rows.map(({ input, entry }) => [entry.id, input.hash ?? ""]));
  const resumed = resumeFiles(readFiles(args["records"]), { stamp: (await stampOfRun()).stamp, hashes, wanted: new Set(expectedPairs) });
  for (const file of resumed.files) writeFileSync(join(args["out"], file.name), file.text);
  console.log(benchStampLine(await stampOfRun()));
  console.log(resumed.summary);
} else if (command === "carry-probe") {
  // The probe of a carry (L147): the fingerprint of each pack entry on each input of the shard, and in shard 0 the fingerprint of each router.
  // The probe job runs one time with the engines of the earlier run, and one time with the engines of this run. The command carry reads the two.
  if (args["out"] === undefined) throw new RangeError("The arguments of carry-probe are --out <file> [--shards <n> --shard <i>].");
  const shards = Number(args["shards"] ?? 1);
  const shardIndex = Number(args["shard"] ?? 0);
  const rows = corpusSlice();
  const runPacks = cover.packs ?? PACK_ENTRIES;
  const t0 = performance.now();
  const probe = carryProbe({
    corpus: set,
    engines: carryEngines(),
    packs: runPacks,
    inputs: shardOf(rows, shardIndex, shards).map(({ input, entry }) => ({ input, cell: entry.cell })),
    ...(shardIndex === 0 ? { routers: cover.routers ?? ROUTERS, routerInputs: prSlice(rows).map(({ input, entry }) => ({ input, cell: entry.cell })), routerPack: PACK_ENTRIES[0]! } : {}),
  });
  mkdirSync(dirname(args["out"]), { recursive: true });
  writeFileSync(args["out"], JSON.stringify(probe) + "\n");
  console.log(`Probe of shard ${shardIndex} of ${shards}: ${Object.keys(probe.packs).length} pack probes, ${Object.keys(probe.routers).length} routers, ${((performance.now() - t0) / 60000).toFixed(1)} min, engines ${JSON.stringify(probe.engines)}.`);
} else if (command === "carry") {
  // The carry of L147. A record of an earlier run joins this run with no new measure when the probes of its pack and its router agree at the two versions.
  // When the measure code of the runner (the local imports of runner.ts) has other text at --from-commit, the carry is a code bridge (L147 rule B):
  // the code audit covers each pack entry, router and input family, and the bridge records are measured again at the next carry.
  const needed = (name: string): string => {
    const value = args[name];
    if (value === undefined) throw new RangeError(`The command carry needs --${name}.`);
    return value;
  };
  const [recordsDir, fromFile, toFile, fromCommit, runId, outDir] = [needed("records"), needed("from"), needed("to"), needed("from-commit"), needed("run"), needed("out")];
  const here = (file: string): string => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const changed = localImports("runner.ts", here).filter((file) => {
    const old = spawnSync("git", ["show", `${fromCommit}:packages/joint/src/${file}`], { encoding: "utf8", maxBuffer: 1 << 26 });
    return old.status !== 0 || old.stdout.replaceAll("\r\n", "\n") !== here(file);
  });
  const commitOf = (ref: string): string => {
    const r = spawnSync("git", ["rev-parse", "--verify", `${ref}^{commit}`], { encoding: "utf8" });
    if (r.status !== 0) throw new RangeError(`git does not know the commit ${ref}.`);
    return r.stdout.trim();
  };
  const code = changed.length === 0 ? undefined : { from: commitOf(fromCommit), to: commitOf("HEAD") };
  if (code !== undefined) console.log(`The measure code changed after ${code.from} (${changed.join(", ")}), so the carry is a code bridge to ${code.to}.`);
  const from = mergeProbes(probeFiles(fromFile));
  const to = mergeProbes(probeFiles(toFile));
  mkdirSync(outDir, { recursive: true });
  const rows = corpusSlice();
  const hashes = new Map(rows.map(({ input, entry }) => [entry.id, input.hash ?? ""]));
  const carried = carryFiles(readFiles(recordsDir), { stamp: (await stampOfRun()).stamp, hashes, wanted: new Set(expectedPairs), from, to, packs: packFacts(cover.packs ?? PACK_ENTRIES), run: runId, cover: args["cover"] === "on", changed, ...(args["seed"] === undefined ? {} : { seed: args["seed"] }), ...(code === undefined ? {} : { code }) });
  for (const file of carried.files) writeFileSync(join(outDir, file.name), file.text);
  console.log(benchStampLine(await stampOfRun()));
  for (const line of carried.lines) console.log(line);
} else if (command === "carry-audit") {
  // The audit of a carry (L147). The run measured the audit pairs again. One pair with another record, without the times, fails the carry.
  if (args["audit"] === undefined || args["records"] === undefined) throw new RangeError("The arguments of carry-audit are --audit <file> --records <dir> [--out <file>].");
  const report = auditReport(readFileSync(args["audit"], "utf8"), readRecords(args["records"]));
  const { result } = report;
  if (args["out"] !== undefined) writeFileSync(args["out"], report.json);
  for (const line of report.lines) console.log(line);
  if (!result.pass) {
    console.error("::error::The audit of the carry failed, so the carried records do not join. Measure each pair of the engine again: a resume with no carry.");
    process.exit(1);
  }
} else if (command === "carry-engines") {
  // The engines of an earlier run (L147): the versions of the lockfile of its commit, for `pnpm add` before the probe of these engines.
  if (args["commit"] === undefined) throw new RangeError("The arguments of carry-engines are --commit <sha>.");
  const lock = spawnSync("git", ["show", `${args["commit"]}:pnpm-lock.yaml`], { encoding: "utf8", maxBuffer: 1 << 26 });
  if (lock.status !== 0) throw new RangeError(`The commit ${args["commit"]} has no pnpm-lock.yaml: ${lock.stderr.trim()}`);
  console.log(Object.entries(lockVersions(lock.stdout, "packages/joint")).map(([name, version]) => `${name}@${version}`).join(" "));
} else if (command === "margins") {
  // The margin set of a run (L143). It writes the set as JSON.
  //   margins --records <dir> --run <id> --commit <sha>: the times come from the pair files of the run. The lines of the most common stamp count.
  //   margins --records <dir> --logs <file> --run <id> --commit <sha>: a run before the pair files (L29). The times come from the line of each input in the log of the run.
  //     Then the pairs are the strategies of the record files, and each input has each pair.
  if (args["records"] === undefined || args["run"] === undefined || args["commit"] === undefined || args["engines"] === undefined) {
    throw new RangeError("The arguments of margins are --records <dir> --run <id> --commit <sha> --engines <name=version,...>, and --logs <file> for a run with no pair files.");
  }
  // The versions of the engines of the run come from the lockfile of its commit, for example packing=0.7.0,highways=0.14.0.
  const engines = Object.fromEntries(args["engines"].split(",").map((part) => part.trim().split("=") as [string, string | undefined]));
  if (!namedVersions(engines)) throw new RangeError(`The option --engines is name=version,... , not "${args["engines"]}".`);
  const recordsDir = args["records"];
  const files = (pattern: RegExp): string[] => readdirSync(recordsDir, { recursive: true }).map(String).filter((n) => pattern.test(n)).sort();
  const jsonLines = <T,>(name: string): T[] => readFileSync(join(recordsDir, name), "utf8").split("\n").filter((t) => t.trim() !== "").map((t) => JSON.parse(t) as T);
  let pairs: string[];
  let totals: InputTotal[];
  if (args["logs"] === undefined) {
    const all = files(/pairs-\d+\.ndjson$/).flatMap((name) => jsonLines<PairLine & { readonly stamp: string }>(name));
    const stamp = commonStamp(all);
    const lines = all.filter((line) => line.stamp === stamp);
    console.error(`${lines.length} lines of the stamp ${stamp}, ${all.length - lines.length} of other stamps.`);
    pairs = lines.map((line) => line.strategy);
    totals = pairTotals(lines);
  } else {
    pairs = [...new Set(files(/records-\d+\.jsonl$/).flatMap((name) => jsonLines<LayoutRecord>(name)).map((record) => record.strategy))];
    const seen = new Map<string, number>();
    for (const line of parseLogText(readFileSync(args["logs"], "utf8"))) seen.set(`${line.input}${line.unit ?? ""}`, line.ms);
    totals = [...seen].map(([input, wallMs]) => ({ input, wallMs, pairs: pairs.length }));
    console.error(`${totals.length} inputs in the log, ${pairs.length} pairs in the records.`);
  }
  const inputs = corpusSlice().map(({ input, entry }) => ({ id: entry.id, boxes: input.boxes.length, edges: input.edges?.length ?? 0 }));
  const marginSet = fitMarginSet({ corpus: set, run: Number(args["run"]), commit: args["commit"], pairs, totals, inputs, engines, quantile: Number(args["quantile"] ?? COST_MODEL.quantile) });
  console.error(`The set ${marginSet.id} has ${marginSet.pairs.length} pairs and ${Object.keys(marginSet.specs).length} specs.`);
  console.log(JSON.stringify(marginSet, null, 2));
} else if (command === "costs") {
  if (args["records"] === undefined) throw new RangeError("The argument of costs is --records <dir>.");
  const recordsDir = args["records"];
  const { stamp } = await stampOfRun();
  const names = readdirSync(recordsDir, { recursive: true }).map(String).filter(isPairFile).sort();
  const lines = names.flatMap((name) => parsePairLines(readFileSync(join(recordsDir, name), "utf8"), stamp).lines);
  console.log(`${lines.length} finished pairs.\n\n${strategyCostTable(strategyCosts(lines), Number(args["top"] ?? 20))}`);
} else if (command === "probe") {
  // The memory probe of L77. It runs the inputs of `--inputs`, one after the other, and writes one line of memory facts for each pair.
  // With `node --expose-gc`, the probe forces a full GC after each pair. Then `heapLive` is the heap that the pair keeps.
  const out = args["out"] ?? "probe-out";
  mkdirSync(out, { recursive: true });
  // The gate compares these versions with the source of the limits. The file comes first, so a probe that stops with an OOM also has it.
  writeFileSync(join(out, "engines.json"), JSON.stringify(engineVersions()) + "\n");
  const ids = (args["inputs"] ?? "").split(",").filter((x) => x !== "");
  if (ids.length === 0) throw new RangeError("The probe needs --inputs <id[,id]>.");
  // With --pairs, the probe runs only these pairs of each input, in a fresh process (L81 step 2). The runner then packs only the entries of these pairs.
  const pairs = (args["pairs"] ?? "").split(",").filter((x) => x !== "");
  const byId = new Map(corpusSlice().map((row) => [row.entry.id, row]));
  const env = runEnv();
  // The modes alloc-6144 and measure-6144 sample the allocations of each pair, also of the objects that a GC collected before the end of the pair.
  // alloc.jsonl then has the 100 functions that allocated the most bytes in each pair. A diff of two inputs names the code that makes the larger peak.
  // The mode measure-6144 also forces a full GC after each pair and at the end of the input (the A/A repeat of L81). Its facts have the allocation and the retained heap.
  const sampler = process.env["MODE"] === "alloc-6144" || process.env["MODE"] === "measure-6144" ? new Session() : undefined;
  // The function post is called only when the sampler exists.
  const post = (method: string, params: object = {}): object => {
    let result: object | undefined;
    let failure: Error | null | undefined;
    sampler!.post(method, params, (error, value) => {
      failure = error;
      result = value;
    });
    if (failure) throw failure;
    if (result === undefined) throw new Error(`The inspector did not answer ${method} at once.`);
    return result;
  };
  const SAMPLE = { samplingInterval: 32768, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true };
  const allocTop = (profile: HeapProfiler.SamplingHeapProfile): { totalMb: number; top: { at: string; mb: number }[] } => {
    const bytes = new Map<string, number>();
    const walk = (node: HeapProfiler.SamplingHeapProfileNode): void => {
      const frame = node.callFrame;
      const key = `${frame.functionName || "(anonymous)"} ${frame.url.replace(/^.*node_modules\//, "")}:${frame.lineNumber + 1}`;
      bytes.set(key, (bytes.get(key) ?? 0) + node.selfSize);
      for (const child of node.children) walk(child);
    };
    walk(profile.head);
    const total = [...bytes.values()].reduce((s, b) => s + b, 0);
    const mb1 = (b: number): number => Math.round(b / 104857.6) / 10;
    return { totalMb: mb1(total), top: [...bytes].sort((a, b) => b[1] - a[1]).slice(0, 100).map(([at, b]) => ({ at, mb: mb1(b) })) };
  };
  if (sampler !== undefined) {
    sampler.connect();
    post("HeapProfiler.enable");
  }
  const alloc = join(out, "alloc.jsonl");
  const commit = process.env["GITHUB_SHA"];
  const gc = typeof globalThis.gc === "function" ? globalThis.gc : undefined;
  const mb = (bytes: number): number => Math.round(bytes / 2 ** 20);
  const records = join(out, "records-probe.jsonl");
  const facts = join(out, "probe.jsonl");
  // summary.jsonl has one line for each input that ended: the sampled allocation of all pairs, the largest retained heap, the retained heap at the end and the peak RSS.
  const summary = join(out, "summary.jsonl");
  writeFileSync(records, "");
  writeFileSync(facts, "");
  writeFileSync(summary, "");
  console.log(`probe: ${ids.length} inputs, forced GC ${gc === undefined ? "off" : "on"}, ${process.execArgv.join(" ") || "no node flags"}`);
  for (const id of ids) {
    const row = byId.get(id);
    if (row === undefined) throw new RangeError(`The corpus ${set} has no input "${id}".`);
    gc?.();
    const t0 = performance.now();
    let last = t0;
    let peakHeap = 0;
    let peakPair = "";
    let allocMb = 0;
    let liveMax = 0;
    const lines: string[] = [];
    if (sampler !== undefined) post("HeapProfiler.startSampling", SAMPLE);
    for (const run of pairRuns(row.input, row.entry.cell, { env, corpus: set, lanes, iterate, freeRoutes: true, ...(pairs.length === 0 ? {} : { pairs }), ...(commit === undefined ? {} : { commit }) })) {
      appendFileSync(records, JSON.stringify(run.record) + "\n");
      let pairAlloc: number | null = null;
      if (sampler !== undefined) {
        const top = allocTop((post("HeapProfiler.stopSampling") as HeapProfiler.StopSamplingReturnType).profile);
        pairAlloc = top.totalMb;
        allocMb += top.totalMb;
        appendFileSync(alloc, JSON.stringify({ input: id, pair: run.record.strategy, cpu: env.cpu, sampling: SAMPLE, ...top }) + "\n");
        post("HeapProfiler.startSampling", SAMPLE);
      }
      const before = process.memoryUsage();
      gc?.();
      const after = process.memoryUsage();
      const now = performance.now();
      // Each fact has the CPU model and the heap mode, because a time and a peak are true only for them (a rule of 2026-10-30).
      const fact: ProbeFact = { input: id, pair: run.record.strategy, ms: Math.round(now - last), heapBefore: mb(before.heapUsed), heapLive: gc === undefined ? null : mb(after.heapUsed), rss: mb(before.rss), external: mb(before.external), buffers: mb(before.arrayBuffers), maxRss: mb(process.resourceUsage().maxRSS * 1024), allocMb: pairAlloc, cpu: env.cpu, mode: process.env["MODE"] ?? "none" };
      if (fact.heapLive !== null && fact.heapLive > liveMax) liveMax = fact.heapLive;
      lines.push(JSON.stringify(fact) + "\n");
      if (fact.heapBefore > peakHeap) {
        peakHeap = fact.heapBefore;
        peakPair = fact.pair;
      }
      last = performance.now();
    }
    appendFileSync(facts, lines.join(""));
    if (sampler !== undefined) post("HeapProfiler.stopSampling");
    gc?.();
    const end = process.memoryUsage();
    appendFileSync(
      summary,
      JSON.stringify({
        input: id,
        pairs: lines.length,
        allocMb: sampler === undefined ? null : Math.round(allocMb),
        liveMaxMb: gc === undefined ? null : liveMax,
        liveEndMb: gc === undefined ? null : mb(end.heapUsed),
        maxRss: mb(process.resourceUsage().maxRSS * 1024),
        ms: Math.round(performance.now() - t0),
        cpu: env.cpu,
        mode: process.env["MODE"] ?? "none",
        ...(sampler === undefined ? {} : { sampling: SAMPLE }),
      }) + "\n",
    );
    console.log(`  peak rss ${mb(process.resourceUsage().maxRSS * 1024)} MB after ${id}`);
    console.log(`  the largest heap after a pair: ${peakHeap} MB, after ${peakPair}`);
    console.log(`${id}: ${lines.length} pairs, ${Math.round(performance.now() - t0)} ms`);
  }
  // probe.md has the 10 pairs with the largest heap after the pair, for the summary of the job.
  const all = readFileSync(facts, "utf8").split("\n").filter((l) => l !== "").map((l) => JSON.parse(l) as ProbeFact);
  const top = [...all].sort((a, b) => b.heapBefore - a.heapBefore).slice(0, 10);
  const md = [
    `### Memory probe: ${process.env["MODE"] ?? "no mode"} (${process.execArgv.join(" ") || "no node flags"}), CPU ${env.cpu}`,
    "",
    `The peak RSS is ${Math.max(...all.map((f) => f.maxRss))} MB. The largest live heap after a forced GC is ${gc === undefined ? "not measured" : `${Math.max(...all.map((f) => f.heapLive!))} MB`}.`,
    "",
    "| Input | Pair | Heap after the pair (MB) | Live heap (MB) | RSS (MB) | ms |",
    "| --- | --- | --- | --- | --- | --- |",
    ...top.map((f) => `| ${f.input.replace(/^.*rect-grid\./, "")} | ${f.pair} | ${f.heapBefore} | ${f.heapLive ?? ""} | ${f.rss} | ${f.ms} |`),
  ];
  writeFileSync(join(out, "probe.md"), md.join("\n") + "\n");
} else if (command === "families") {
  // The groups of the memory gate: the inputs with the largest planned cost of each family, with the pairs of the default bench. Each group is one string with commas.
  console.log(JSON.stringify(familyProbeGroups(costedRows(corpusSlice(), PACK_ENTRIES.length * ROUTERS.length, 0)).map((group) => group.join(","))));
} else if (command === "jobs") {
  // The file of --groups is the JSON list of `families`, or another list of groups with commas. With `--limits on`, each input of `MEMORY_LIMITS` also gets a job in its mode.
  if (args["groups"] === undefined) throw new RangeError("The command jobs needs --groups <file>.");
  const groups = JSON.parse(readFileSync(args["groups"], "utf8")) as string[];
  const modes = (args["modes"] ?? "").split(",").filter((m) => m !== "");
  const repeats = Number(args["repeats"] ?? 1);
  // `--limit-repeats auto` gives the jobs with limits the probes of a refit when the versions of this process are not the versions of the limits.
  const limitRepeats = args["limit-repeats"] === "auto" ? limitRepeatsFor(engineChange(LIMIT_SOURCE.engines, engineVersions()), repeats) : Number(args["limit-repeats"] ?? repeats);
  if (!(Number.isInteger(limitRepeats) && limitRepeats >= 1)) throw new RangeError(`The option --limit-repeats is auto or an integer above 0, not "${args["limit-repeats"]}".`);
  console.log(JSON.stringify(gateJobs(groups, modes, repeats, args["limits"] === "on" ? MEMORY_LIMITS : undefined, limitRepeats)));
} else if (command === "engine-change") {
  console.log(engineChange(LIMIT_SOURCE.engines, engineVersions()));
} else if (command === "refit") {
  // The probes of a run with the probes of a refit (`--limit-repeats auto`). The command writes the refit, also a refused refit, and does not fail.
  const run = { run: Number(args["run"]), url: String(args["url"] ?? ""), head: String(args["head"] ?? "") };
  if (!(Number.isInteger(run.run) && run.run > 0) || !/^[0-9a-f]{7,40}$/.test(run.head)) throw new RangeError("The command refit needs --run <id> and --head <commit>.");
  const refit = refitLimits(readProbeResults(args["probes"] ?? "probes"), run);
  const out = args["out"] ?? "refit";
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "refit.json"), JSON.stringify({ ...run, refused: refit.refused, data: refit.data }, null, 2) + "\n");
  writeFileSync(join(out, "refit.md"), refitMarkdown(refit, run));
  console.log(refit.data === undefined ? `refit: refused. ${refit.refused.join(" ")}` : "refit: valid.");
} else if (command === "refit-pr") {
  refitPullRequest(Number(args["run"]), args["trailer"], args["body-end"], args["causes"]);
} else if (command === "gate") {
  // Each folder under --probes with an input.txt is the probe of one input: input.txt, mode.txt, status.txt, probe.jsonl and summary.jsonl. A job of one family has a folder for each seed.
  const dir = args["probes"] ?? "probes";
  // The file of --expected is the JSON list of `jobs`. The gate expects a probe of each input of each job in the mode of the job.
  if (args["expected"] === undefined) throw new RangeError("The command gate needs --expected <file>.");
  const expected = expectedProbes(JSON.parse(readFileSync(args["expected"], "utf8")) as GateJob[]);
  if (expected.length === 0) throw new RangeError(`The gate needs the expected probes, and ${args["expected"]} has none.`);
  const results = readProbeResults(dir);
  const gate = memoryGate(expected, results, Number(args["limit-mb"] ?? MEMORY_GATE_MB));
  writeFileSync(join(dir, "gate.md"), gateMarkdown(gate));
  console.log(`gate: ${gate.pass ? "pass" : "fail"}, ${gate.rows.filter((r) => r.reason !== "").length} of ${gate.rows.length} probes failed.`);
  if (!gate.pass) process.exitCode = 1;
} else if (command === "confirm") {
  // The decision of L40, from the records of a run with `--confirm on`.
  if (!confirming) throw new RangeError("The command confirm needs --confirm on.");
  const dir = args["records"] ?? "bench-out";
  const out = args["out"] ?? dir;
  const confirmRecords = readRecords(dir);
  const report = confirmDefault(confirmRecords, analysisInputs(corpusSlice()));
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "confirm.json"), JSON.stringify(report, null, 2) + "\n");
  writeFileSync(join(out, "confirm.md"), confirmMarkdown(report));
  console.log(`The confirmation: ${report.confirmed ? "confirmed" : "not confirmed"}, the chosen pair ${report.chosen}.`);
  // Each no-read is a warning annotation, so it shows on the check and not only in this log.
  for (const text of confirmNoReads(report, cpuModels(confirmRecords))) console.log(`::warning::${text}`);
  failOpenShards(readShardEnds(dir));
} else if (command === "analyze") {
  const dir = args["records"] ?? "bench-out";
  const out = args["out"] ?? dir;
  const records = readRecords(dir);
  const slice = corpusSlice();
  const inputs = analysisInputs(slice);
  /** This function reads a list of ids with commas. The value `none` gives an empty list, and no value gives `undefined`. */
  const list = (value: string | undefined): string[] | undefined => (value === undefined ? undefined : value === "none" ? [] : value.split(",").map((v) => v.trim()).filter((v) => v !== ""));
  const exclude = list(args["exclude-pack"]) ?? [];
  const hasPair = (pair: string): boolean => !exclude.includes(packOf(pair)) && records.some((r) => r.strategy === pair);
  const hasSelect = !exclude.includes(SELECT_PACK) && records.some((r) => packOf(r.strategy) === SELECT_PACK);
  const selectPortfolio = pairId(SELECT_PACK, PORTFOLIO_ROUTER);
  const packPortfolio = pairId("pack", PORTFOLIO_ROUTER);
  const baselines = list(args["baseline"]) ?? [BASELINE, ...[selectPortfolio, packPortfolio].filter(hasPair)];
  // The lane pairs of L13: each lane pair against its base pair, the pair of the same pack entry and router.
  const lanePairs = [...new Set(records.map((r) => r.strategy))].filter((p) => isLanePack(packOf(p)) && hasPair(p)).sort();
  const laneCompare = lanePairs.flatMap((p) => {
    const parts = laneParts(packOf(p));
    const base = parts === undefined ? undefined : pairId(parts.pack, parts.router);
    const own = base !== undefined && hasPair(base) ? [`${p}:${base}`] : [];
    // An iteration pair with a cap above 1 also gets a compare with round 1 of its chain: the layout of lanes-sides.
    const rounds = iterRoundsOf(packOf(p));
    const start = parts === undefined ? undefined : pairId([ITER_VARIANTS[0]!.name, parts.pack, parts.router].join("."), parts.router);
    return rounds !== undefined && rounds > 1 && start !== undefined && hasPair(start) ? [...own, `${p}:${start}`] : own;
  });
  const graphCompare = GRAPH_COMPARE.filter(([a, b]) => hasPair(a) && hasPair(b)).map(([a, b]) => `${a}:${b}`);
  // Each pair with router options against the pair with the defaults of its router.
  const optionCompare = [...new Set(records.map((r) => r.strategy))].sort().flatMap((p) => {
    const defaults = defaultsPairOf(p);
    return defaults !== undefined && hasPair(p) && hasPair(defaults) ? [`${p}:${defaults}`] : [];
  });
  const defaultCompare = [...(hasPair(BASELINE) ? [selectPortfolio, packPortfolio].filter(hasPair).map((p) => `${p}:${BASELINE}`) : []), ...graphCompare, ...laneCompare, ...optionCompare];
  const compare = (list(args["compare"]) ?? defaultCompare).map((c) => {
    const pair = c.split(":");
    if (pair.length !== 2) throw new RangeError(`A comparison is two pairs with a colon, for example ${selectPortfolio}:${BASELINE}, not "${c}".`);
    return [pair[0]!, pair[1]!] as const;
  });
  const lanePacks = [...new Set(lanePairs.map(packOf))];
  const without = list(args["oracle-without"]) ?? (lanePacks.length > 0 ? lanePacks : hasSelect ? [SELECT_PACK] : []);
  const times = list(args["times"]) ?? (inputs.some((i) => i.spec === DENSE_HUBS) ? [DENSE_HUBS] : []);
  // The check of select reads all records, also with --exclude-pack select.
  const composite = records.some((r) => packOf(r.strategy) === SELECT_PACK)
    ? { pack: SELECT_PACK, members: Object.fromEntries(slice.map(({ input, entry }) => [entry.id, selectMemberOf(input)])) }
    : undefined;
  const jobs = args["jobs"] === undefined ? undefined : (JSON.parse(readFileSync(args["jobs"], "utf8")) as { jobs?: JobFacts[] }).jobs;
  if (args["jobs"] !== undefined && !Array.isArray(jobs)) throw new RangeError(`${args["jobs"]} has no list "jobs". Write it with gh run view <id> --json jobs.`);
  const rankTop = Number(args["rank-top"] ?? RANK_TOP);
  if (!(Number.isInteger(rankTop) && rankTop >= 0)) throw new RangeError(`The option --rank-top is an integer of 0 or more, not ${args["rank-top"]}.`);
  const shardEnds = readShardEnds(dir);
  const measured = new Set(slice.map(({ entry }) => entry.id));
  const crossings = crossingsReport(records.filter((r) => measured.has(r.input)), slice.map(({ entry }) => ({ id: entry.id, cell: entry.cell })));
  const options: AnalysisOptions = {
    // The job check examines that the committed manifest is the manifest of the code.
    folds: loadSplit(JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "corpus", set, "corpus.json"), "utf8")) as JointManifest),
    predictions: set === SET ? "joint-v1" : "joint-v2",
    ...(args["allow-partial"] === "on" ? { allowPartial: true } : {}),
    ...(shardEnds === undefined ? {} : { shardEnds }),
    ...(args["allow-missing"] === undefined ? {} : { allowMissing: idFile(args["allow-missing"]) }),
    ...(args["subset"] === undefined ? {} : { subset: idFile(args["subset"]) }),
    ...(baselines.length === 0 ? {} : { baseline: baselines }),
    ...(compare.length === 0 ? {} : { compare }),
    ...(exclude.length === 0 ? {} : { excludePacks: exclude }),
    ...(without.length === 0 ? {} : { without }),
    ...(times.length === 0 ? {} : { times }),
    ...(composite === undefined ? {} : { composite }),
    ...(jobs === undefined ? {} : { jobs }),
    ...(crossings === undefined ? {} : { crossings }),
  };
  const report = analyze(records, inputs, options);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2) + "\n");
  // A run with a plan of the slow stages also prints the first time of its sentinels against the second time.
  const second = secondRunLineOf(records);
  // A run with skeleton pairs also prints the claims K1 to K9 and the decision of the document.
  const skeletonRead = readSkeletons(records, inputs);
  if (skeletonRead !== undefined) writeFileSync(join(out, "skeletons.json"), JSON.stringify(skeletonRead, null, 2) + "\n");
  const markdown = reportMarkdown(report, { rankTop }) + (second === undefined ? "" : `\n${second}\n`) + (skeletonRead === undefined ? "" : `\n${skeletonMarkdown(skeletonRead)}`);
  writeFileSync(join(out, "report.md"), `Corpus: ${set}.\n\n` + markdown);
  // The lane pairs move the floor. The second report removes them, so the misses of the other pairs compare with the runs before L13.
  if (lanePacks.length > 0) {
    const { compare: _compare, without: _without, ...rest } = options;
    const old = analyze(records, inputs, {
      ...rest,
      excludePacks: [...exclude, ...lanePacks],
      ...(hasPair(selectPortfolio) && hasPair(BASELINE) ? { compare: [[selectPortfolio, BASELINE]] } : {}),
      ...(hasSelect ? { without: [SELECT_PACK] } : {}),
    });
    writeFileSync(join(out, "report-without-lanes.json"), JSON.stringify(old, null, 2) + "\n");
    writeFileSync(join(out, "report-without-lanes.md"), `Corpus: ${set}, without the lane pairs.\n\n` + reportMarkdown(old, { rankTop }));
  }
  // The pair files give the load of each shard. A run before the pair files has none, and its report stays the same.
  const pairFiles = readdirSync(dir, { recursive: true }).map(String).filter((n) => /(^|[\\/])pairs-\d+\.ndjson$/.test(n)).sort();
  const pairLines = (from: string, name: string): PairLine[] => readFileSync(join(from, name), "utf8").split("\n").filter((t) => t.trim() !== "").map((t) => JSON.parse(t) as PairLine);
  const texts = pairFiles.map((name) => ({ shard: /pairs-(\d+)\.ndjson$/.exec(name)![1]!, lines: pairLines(dir, name) }));
  const stamp = commonStamp(texts.flatMap((t) => t.lines));
  if (stamp !== undefined) {
    const shards = texts.map((t) => ({ shard: t.shard, lines: t.lines.filter((line) => line.stamp === stamp) }));
    const baseDir = args["load-base"];
    // The base is another run with another stamp, so each line keeps its own stamp.
    const base = baseDir === undefined ? undefined : readdirSync(baseDir, { recursive: true }).map(String).filter(isPairFile).sort().flatMap((name) => pairLines(baseDir, name));
    const load = shardLoadFile({ stamp, shards, boxes: new Map(slice.map(({ input, entry }) => [entry.id, input.boxes.length])), ...(pairBudget === undefined ? {} : { budget: pairBudget }), ...(base === undefined ? {} : { base }) });
    writeFileSync(join(out, "shard-load.json"), JSON.stringify(load, null, 2) + "\n");
    appendFileSync(join(out, "report.md"), `\n${shardLoadMarkdown(load)}`);
  }
  console.log(markdown);
  // The record of the explorer goes beside the report. The report does not need it, so a run with too few specs keeps its report.
  if (args["response"] !== "off") {
    const start = performance.now();
    try {
      const known = new Set(slice.map(({ entry }) => entry.id));
      const file = jointResponseFile(records.filter((r): r is LayoutRecord & JointResponseRow => known.has(r.input) && typeof r.options["pack"] === "string" && typeof r.options["router"] === "string"), { corpus: set, inputs: slice.map(({ entry }) => entry) });
      writeFileSync(join(out, "response.json"), JSON.stringify(file));
      console.log(`response.json: ${file.sample.points} of ${file.sample.of} records, ${file.sample.specs} specs, the fit took ${((performance.now() - start) / 1000).toFixed(1)} s.`);
    } catch (error) {
      console.log(`::warning::The report has no response.json: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  for (const text of analysisNoReads(records)) console.log(`::warning::${text}`);
  const n = report.count;
  if (!n.ok) {
    console.error(`The record count check fails: ${n.recorded} of ${n.manifest} inputs have measured records, ${n.missing.length - n.allowed.length} missing inputs are not allowed, ${n.holes.length} pairs have no record, ${n.unknown.length} inputs are outside the manifest.`);
    process.exitCode = 1;
  }
  failOpenShards(shardEnds);
  // The check "same twice": the two runs of each pack and each route give the same hash.
  if (report.sameTwice.differ > 0) {
    console.error(sameTwiceLine(report.sameTwice));
    process.exit(1);
  }
} else {
  console.error("The command is check, smoke, plan, run or analyze.");
  process.exit(2);
}

/** This function reads the probes under `dir`. Each folder with an input.txt is the probe of one input: input.txt, mode.txt, status.txt, probe.jsonl and summary.jsonl. */
function readProbeResults(dir: string): ProbeResult[] {
  const text = (sub: string, name: string): string => readFileSync(join(dir, sub, name), "utf8").trim();
  const subs = readdirSync(dir, { recursive: true }).map(String).filter((n) => n.split(/[\\/]/).at(-1) === "input.txt").map((n) => dirname(n));
  return subs.map((sub) => {
    // The probe writes an empty probe.jsonl at its start, and the facts of an input at its end. Thus an OOM gives no facts for the input.
    const facts = readFileSync(join(dir, sub, "probe.jsonl"), "utf8").split("\n").filter((l) => l !== "").map((l) => JSON.parse(l) as ProbeFact);
    // summary.jsonl has one line for the input when the probe ended. The modes without a sampler or a forced GC write null.
    const summaryFile = join(dir, sub, "summary.jsonl");
    const summary = existsSync(summaryFile) ? readFileSync(summaryFile, "utf8").split("\n").filter((l) => l !== "").map((l) => JSON.parse(l) as ProbeSummary).at(-1) : undefined;
    // alloc.jsonl has one line for each pair in the modes that sample the allocation. The gate shows the count of the steps next to the allocation.
    const allocFile = join(dir, sub, "alloc.jsonl");
    const allocated = summary?.allocMb != null && existsSync(allocFile) ? readFileSync(allocFile, "utf8").split("\n").filter((l) => l !== "").map((l) => JSON.parse(l) as PairAllocation) : undefined;
    return {
      input: text(sub, "input.txt"),
      mode: text(sub, "mode.txt"),
      status: Number(text(sub, "status.txt")),
      peakRssMb: facts.length === 0 ? undefined : Math.max(...facts.map((f) => f.maxRss)),
      allocMb: summary?.allocMb ?? undefined,
      steps: allocated === undefined ? undefined : stepCount(allocated),
      liveMaxMb: summary?.liveMaxMb ?? undefined,
      // A probe of an older commit has no engines.json, and the gate row then says "no versions".
      engines: existsSync(join(dir, sub, "engines.json")) ? (JSON.parse(text(sub, "engines.json")) as Record<string, string>) : undefined,
    };
  });
}

/** This function runs a command with its arguments and no shell, and gives its output. It stops the script when the command fails. */
function run(file: string, argv: readonly string[], options: Pick<SpawnSyncOptions, "cwd" | "input"> = {}): string {
  const r = spawnSync(file, [...argv], { ...options, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`The command ${file} ${argv.join(" ")} failed with the status ${r.status}: ${(r.stderr ?? "").trim()}`);
  return r.stdout ?? "";
}

/**
 * This function opens the draft pull request of the refit of the run `id` (`docs/JOINT-BENCH.md`, "The refit of the limits").
 * It reads the artifact memory-refit of the run, and refuses a refused refit and a commit that is not an ancestor of `origin/main`.
 * It also refuses a refit with a rise past the noise that has no cause in the file `causesFile`, and writes a file of causes to fill in.
 * It prints the change of each input before the push. The branch starts at `origin/main` in a worktree of its own, and only `data/memory-limits.json` changes.
 */
function refitPullRequest(id: number, trailer: string | undefined, bodyEnd: string | undefined, causesFile: string | undefined): void {
  if (!(Number.isInteger(id) && id > 0)) throw new RangeError("The command refit-pr needs --run <id>.");
  const work = mkdtempSync(join(tmpdir(), "memory-refit-"));
  run("gh", ["run", "download", String(id), "--name", "memory-refit", "--dir", join(work, "artifact")]);
  const refit = JSON.parse(readFileSync(join(work, "artifact", "refit.json"), "utf8")) as RefitFile;
  run("git", ["fetch", "-q", "origin", "main"]);
  // The refusals are in `refitRefusal`, and its tests examine each of them. A refit that main took after the commit of the probes makes this refit old.
  const ancestor = spawnSync("git", ["merge-base", "--is-ancestor", refit.head, "origin/main"]).status === 0;
  const limitsChanged = ancestor && spawnSync("git", ["diff", "--quiet", refit.head, "origin/main", "--", "data/memory-limits.json"]).status !== 0;
  const refusal = refitRefusal(refit, id, { ancestor, limitsChanged });
  if (refusal !== undefined) throw new RangeError(refusal);
  if (refit.data == null) throw new RangeError(`The refit of the run ${id} has no data.`);
  // The body comes from the code of this checkout, so a refit of an older run also gets the noise bands and the verdicts of each measure.
  const fresh = refitOfData(refit.data);
  const causes = causesFile === undefined ? [] : parseCauses(readFileSync(causesFile, "utf8"));
  const body = refitMarkdown(fresh, refit, LIMIT_DATA, causes);
  // The change of each input, before the push.
  console.log(body);
  const problems = causeProblems(fresh, causes);
  if (problems.length > 0) {
    const template = join(work, "causes.json");
    writeFileSync(template, JSON.stringify(causeTemplate(fresh), null, 2) + "\n");
    throw new RangeError(`The refit of the run ${id} needs a cause for each rise past the noise. ${problems.join(" ")} Fill in ${template}, then use --causes <file>.`);
  }
  const branch = `memory-refit-${id}`;
  const tree = join(work, "tree");
  run("git", ["worktree", "add", "-q", "-b", branch, tree, "origin/main"]);
  try {
    const file = join(tree, "packages", "joint", "data", "memory-limits.json");
    writeFileSync(file, JSON.stringify(refit.data, null, 2) + "\n");
    run("git", ["add", "packages/joint/data/memory-limits.json"], { cwd: tree });
    const message = `Refit the memory limits from the run ${id} (L81)\n\nThe probes ran on commit ${refit.head.slice(0, 7)}: ${refit.url}${trailer ? `\n\n${trailer}` : ""}\n`;
    run("git", ["commit", "-q", "-F", "-"], { cwd: tree, input: message });
    run("git", ["push", "-q", "origin", `HEAD:refs/heads/${branch}`], { cwd: tree });
    const bodyFile = join(work, "body.md");
    writeFileSync(bodyFile, bodyEnd ? `${body}\n${bodyEnd}\n` : body);
    const url = run("gh", ["pr", "create", "--draft", "--base", "main", "--head", branch, "--title", `Refit the memory limits from the run ${id} (L81)`, "--body-file", bodyFile], { cwd: tree });
    console.log(url.trim());
  } finally {
    run("git", ["worktree", "remove", "--force", tree]);
  }
}
