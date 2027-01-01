// The formats of the data files of the site (`docs/SITE.md`), and their checks.
// The Vite config and the tests use the checks. Thus a bad data file stops the build.

import { partsOfPair, type PairIdParts } from "@layout-contract/joint/pair-id";
import { isRecord } from "@mark1russell7/optional/read";
import { checkCompaction } from "./compaction.ts";
import { checkExactReference } from "./exact-reference.ts";

/** The schema of a joint benchmark file in `data/joint/`. */
export const JOINT_SCHEMA = "site-joint/1";
/** The schema of a strategy-space file in `data/spaces/` or `data/examples/`. */
export const SPACE_FILE_SCHEMA = "site-space/1";
/** The schema of the news file `data/news.json`. */
export const NEWS_SCHEMA = "site-news/1";

/** A mean with its interval. The value `open` tells that the interval holds 0. */
export interface Interval {
  readonly mean: number;
  readonly lo: number;
  readonly hi: number;
  readonly open: boolean;
}

/** The best single pair of a cell: the pair with the fewest misses, and then the best mean score. */
export interface BestPair {
  readonly pair: string;
  readonly misses: number;
  readonly score: number;
}

/** The summary of one cell of the joint benchmark: one rule and one cap. */
export interface CellSummary {
  readonly rule: string;
  readonly cap: number;
  readonly best: BestPair;
  readonly oracle: { readonly score: number; readonly gain: Interval; readonly wins: number };
  readonly portfolios: readonly { readonly k: number; readonly share: Interval }[];
}

/** One row of the ranking of the output groups. */
export interface RankRow {
  readonly rank: number;
  readonly group: string;
  readonly members: readonly string[];
  readonly misses: number;
  readonly score: number;
}

/** The best pair of one router or one packer: the fewest misses of the pairs that use it. */
export interface PartBest {
  readonly id: string;
  readonly misses: number;
  readonly score: number;
  readonly pair: string;
}

/** A baseline pair and the gains of the picks over it. */
export interface Baseline {
  readonly pair: string;
  readonly misses: number;
  readonly score: number;
  readonly bestGain: Interval;
  readonly oracleGain: Interval;
  readonly portfolios: readonly { readonly k: number; readonly misses: number; readonly gain: Interval }[];
}

/** A comparison of two pairs on the same inputs. */
export interface Compare {
  readonly a: string;
  readonly b: string;
  readonly missesA: number;
  readonly missesB: number;
  readonly scoreA: number;
  readonly scoreB: number;
  readonly gain: Interval;
  readonly onlyA: number;
  readonly onlyB: number;
}

/** The headline cell of one set of inputs, with its ranking and its baselines. */
export interface CellView {
  readonly inputs: number;
  readonly cell: CellSummary;
  readonly ranking: readonly RankRow[];
  readonly byRouter: readonly PartBest[];
  readonly byPacker: readonly PartBest[];
  readonly baselines: readonly Baseline[];
  readonly compare: readonly Compare[];
}

/** A prediction of the run, and its verdict. */
export interface Prediction {
  readonly id: string;
  readonly held: boolean;
  /** The value is `true` when the run has no value for the prediction. */
  readonly noRead?: true;
  readonly detail: string;
}

/** One result of the joint benchmark, made from the `report.json` of one CI run. */
export interface JointData {
  readonly schema: typeof JOINT_SCHEMA;
  /** The id of the CI run of `joint-bench.yml`. The file name is `<run>.json`. */
  readonly run: string;
  /** The date of the run, as `YYYY-MM-DD`. */
  readonly date: string;
  /** The roadmap item of the run, for example `L32`. */
  readonly item: string;
  readonly corpus: string;
  /** The versions of the engines in the run. */
  readonly versions: Readonly<Record<string, string>>;
  readonly records: number;
  readonly pairs: number;
  /** This value is true for a run with `--cover on`. The floors of such a run do not compare with the floors of a default run. */
  readonly cover?: boolean;
  /** This value is true for a short run: a run of some chosen pairs (`--pairs`, L132). It is not the headline of the page, and it refreshes only its own pairs. */
  readonly short?: boolean;
  /** The facts of a carry (L147): the run kept records of an earlier run. Without the field, the run measured each record. */
  readonly carry?: JointCarry;
  /** The counts of the check "same twice" of the run. A file from before this field has none. */
  readonly sameTwice?: JointSameTwice;
  /** The cells of the headline inputs, outside the stress cell. */
  readonly cells: readonly CellSummary[];
  /** The headline cell: the rule `all` with the cap 1.25. */
  readonly headline: CellView;
  /** The same cell on the stress inputs. */
  readonly stress: CellView;
  readonly predictions: readonly Prediction[];
}

/**
 * The facts of a carry, from the `carry.json` of the run (L147, `docs/JOINT-BENCH.md`).
 * The page shows the date of the measure run next to the date of the run that keeps the records.
 */
export interface JointCarry {
  /** The id of the earlier run that measured the kept records. */
  readonly run: string;
  /** The date of that run, as `YYYY-MM-DD`. It is not after the date of the run that keeps the records. */
  readonly date: string;
  /** The count of the kept records. The run measured the other records again. */
  readonly kept: number;
  /** The facts of a code bridge (L147 rule B): a carry over a change of the measure code. Without the field, the measure code did not change. */
  readonly code?: JointCarryCode;
}

/**
 * The counts of the check "same twice" (`docs/JOINT-BENCH.md`, "The check same twice"), from the `report.json` of the run.
 * The runner runs each layout two times. A slow layout can have one timed run, and then it makes no claim.
 */
export interface JointSameTwice {
  /** The records whose two runs gave the same output. */
  readonly twice: number;
  /** The records whose two runs gave different outputs. */
  readonly differ: number;
  /** The records with one timed run. */
  readonly oneRun: number;
}

/** The facts of a code bridge. The next full run measures each kept record again. */
export interface JointCarryCode {
  /** The commit of the measure code of the kept records. */
  readonly from: string;
  /** The commit of the run that keeps the records. */
  readonly to: string;
  /** The count of the pairs of the code audit. Each pair had the same record, without the times, at the two commits. */
  readonly audit: number;
  /** The 95 % upper bound of the rate of a difference, from 0 differences in `audit` pairs. It is above 0 and not above 1. */
  readonly upper: number;
}

/** One entry of the news. */
export interface NewsItem {
  readonly date: string;
  readonly item: string;
  readonly title: string;
  readonly prs: readonly number[];
  readonly summary: string;
}

/** The news file. */
export interface NewsData {
  readonly schema: typeof NEWS_SCHEMA;
  readonly items: readonly NewsItem[];
}

/** A strategy-space file. The field `space` is a `StrategySpace` of `@mark1russell7/layout-contract`. */
export interface SpaceFile {
  readonly schema: typeof SPACE_FILE_SCHEMA;
  /** The source of the space, for example an engine and its version. */
  readonly source: string;
  readonly date: string;
  /** The value `true` tells that the space is an example, not the space of an engine. */
  readonly example?: boolean;
  readonly note?: string;
  readonly space: unknown;
}

type Problems = string[];
type Obj = Record<string, unknown>;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** This function adds a problem when the field `key` of `o` is not of the kind `kind`. */
function need(out: Problems, o: Obj, key: string, kind: "string" | "number" | "boolean" | "array" | "object" | "date", at: string): void {
  const v = o[key];
  const ok =
    kind === "array" ? Array.isArray(v)
    : kind === "object" ? isRecord(v)
    : kind === "date" ? typeof v === "string" && DATE.test(v)
    : kind === "number" ? typeof v === "number" && Number.isFinite(v)
    : typeof v === kind;
  if (!ok) out.push(`${at}.${key} is not ${kind === "date" ? "a date YYYY-MM-DD" : `a ${kind}`}`);
}

function checkInterval(out: Problems, v: unknown, at: string): void {
  if (!isRecord(v)) {
    out.push(`${at} is not an interval`);
    return;
  }
  for (const k of ["mean", "lo", "hi"]) need(out, v, k, "number", at);
  need(out, v, "open", "boolean", at);
}

function checkCell(out: Problems, v: unknown, at: string): void {
  if (!isRecord(v)) {
    out.push(`${at} is not a cell`);
    return;
  }
  need(out, v, "rule", "string", at);
  need(out, v, "cap", "number", at);
  if (!isRecord(v["best"])) out.push(`${at}.best is not an object`);
  else {
    need(out, v["best"], "pair", "string", `${at}.best`);
    need(out, v["best"], "misses", "number", `${at}.best`);
    need(out, v["best"], "score", "number", `${at}.best`);
  }
  const oracle = v["oracle"];
  if (!isRecord(oracle)) out.push(`${at}.oracle is not an object`);
  else {
    need(out, oracle, "score", "number", `${at}.oracle`);
    need(out, oracle, "wins", "number", `${at}.oracle`);
    checkInterval(out, oracle["gain"], `${at}.oracle.gain`);
  }
  const portfolios = v["portfolios"];
  if (!Array.isArray(portfolios)) out.push(`${at}.portfolios is not an array`);
  else portfolios.forEach((p: unknown, i) => {
    if (!isRecord(p)) return void out.push(`${at}.portfolios[${i}] is not an object`);
    need(out, p, "k", "number", `${at}.portfolios[${i}]`);
    checkInterval(out, p["share"], `${at}.portfolios[${i}].share`);
  });
}

function checkParts(out: Problems, v: unknown, at: string): void {
  if (!Array.isArray(v) || v.length === 0) return void out.push(`${at} is not a list with rows`);
  v.forEach((p: unknown, i) => {
    if (!isRecord(p)) return void out.push(`${at}[${i}] is not an object`);
    need(out, p, "id", "string", `${at}[${i}]`);
    need(out, p, "pair", "string", `${at}[${i}]`);
    need(out, p, "misses", "number", `${at}[${i}]`);
    need(out, p, "score", "number", `${at}[${i}]`);
  });
}

/**
 * This function adds a problem for each part of a pair of the ranking that has no row. A row that is not a part of a pair is also a problem.
 * A router with the pair separator in its id had no row before this check, because its pairs counted for another router.
 */
function checkPartRows(out: Problems, ranking: unknown, rows: unknown, side: keyof PairIdParts, at: string): void {
  if (!Array.isArray(ranking) || !Array.isArray(rows)) return;
  const members = ranking.flatMap((r: unknown) => (isRecord(r) && Array.isArray(r["members"]) ? r["members"].map(String) : []));
  const want = new Set(members.map((pair) => partsOfPair(pair)[side]));
  const have = new Set(rows.flatMap((r: unknown) => (isRecord(r) ? [String(r["id"])] : [])));
  const lost = [...want].filter((id) => !have.has(id));
  const extra = [...have].filter((id) => !want.has(id));
  if (lost.length > 0) out.push(`${at} has no row of ${lost.join(", ")}`);
  if (extra.length > 0) out.push(`${at} has a row of ${extra.join(", ")}, and no pair of the ranking has it`);
}

function checkView(out: Problems, v: unknown, at: string): void {
  if (!isRecord(v)) return void out.push(`${at} is not an object`);
  need(out, v, "inputs", "number", at);
  checkCell(out, v["cell"], `${at}.cell`);
  const ranking = v["ranking"];
  if (!Array.isArray(ranking) || ranking.length === 0) out.push(`${at}.ranking is not a list with rows`);
  else ranking.forEach((r: unknown, i) => {
    const a = `${at}.ranking[${i}]`;
    if (!isRecord(r)) return void out.push(`${a} is not an object`);
    need(out, r, "rank", "number", a);
    need(out, r, "group", "string", a);
    need(out, r, "members", "array", a);
    need(out, r, "misses", "number", a);
    need(out, r, "score", "number", a);
  });
  checkParts(out, v["byRouter"], `${at}.byRouter`);
  checkParts(out, v["byPacker"], `${at}.byPacker`);
  checkPartRows(out, ranking, v["byRouter"], "router", `${at}.byRouter`);
  checkPartRows(out, ranking, v["byPacker"], "pack", `${at}.byPacker`);
  const baselines = v["baselines"];
  if (!Array.isArray(baselines)) out.push(`${at}.baselines is not an array`);
  else baselines.forEach((b: unknown, i) => {
    const a = `${at}.baselines[${i}]`;
    if (!isRecord(b)) return void out.push(`${a} is not an object`);
    need(out, b, "pair", "string", a);
    need(out, b, "misses", "number", a);
    need(out, b, "score", "number", a);
    checkInterval(out, b["bestGain"], `${a}.bestGain`);
    checkInterval(out, b["oracleGain"], `${a}.oracleGain`);
    const portfolios = b["portfolios"];
    if (!Array.isArray(portfolios)) return void out.push(`${a}.portfolios is not an array`);
    portfolios.forEach((p: unknown, j) => {
      const at = `${a}.portfolios[${j}]`;
      if (!isRecord(p)) return void out.push(`${at} is not an object`);
      need(out, p, "k", "number", at);
      need(out, p, "misses", "number", at);
      checkInterval(out, p["gain"], `${at}.gain`);
    });
  });
  const compare = v["compare"];
  if (!Array.isArray(compare)) out.push(`${at}.compare is not an array`);
  else compare.forEach((c: unknown, i) => {
    const a = `${at}.compare[${i}]`;
    if (!isRecord(c)) return void out.push(`${a} is not an object`);
    for (const k of ["a", "b"]) need(out, c, k, "string", a);
    for (const k of ["missesA", "missesB", "scoreA", "scoreB", "onlyA", "onlyB"]) need(out, c, k, "number", a);
    checkInterval(out, c["gain"], `${a}.gain`);
  });
}

/** The form of a commit in the facts of a code bridge: a full or a short sha. */
const COMMIT = /^[0-9a-f]{7,40}$/;

function checkCarry(out: Problems, c: unknown, date: unknown): void {
  if (!isRecord(c)) return void out.push("joint.carry is not an object");
  need(out, c, "run", "string", "joint.carry");
  need(out, c, "date", "date", "joint.carry");
  need(out, c, "kept", "number", "joint.carry");
  if (typeof c["run"] === "string" && !/^\d+$/.test(c["run"])) out.push("joint.carry.run is not the id of a CI run");
  if (typeof c["kept"] === "number" && !(Number.isInteger(c["kept"]) && c["kept"] >= 0)) out.push("joint.carry.kept is not a count");
  if (typeof c["date"] === "string" && typeof date === "string" && c["date"] > date) out.push("joint.carry.date is after the date of the run");
  const code = c["code"];
  if (code === undefined) return;
  if (!isRecord(code)) return void out.push("joint.carry.code is not an object");
  for (const k of ["from", "to"]) {
    need(out, code, k, "string", "joint.carry.code");
    if (typeof code[k] === "string" && !COMMIT.test(code[k])) out.push(`joint.carry.code.${k} is not a commit`);
  }
  if (code["from"] === code["to"]) out.push("joint.carry.code.from and joint.carry.code.to are the same commit");
  need(out, code, "audit", "number", "joint.carry.code");
  need(out, code, "upper", "number", "joint.carry.code");
  if (typeof code["audit"] === "number" && !(Number.isInteger(code["audit"]) && code["audit"] > 0)) out.push("joint.carry.code.audit is not a count above 0");
  if (typeof code["upper"] === "number" && !(code["upper"] > 0 && code["upper"] <= 1)) out.push("joint.carry.code.upper is not above 0 and not above 1");
}

/** This function gives the problems of a joint benchmark file. An empty list tells that the file is good. */
export function checkJoint(v: unknown): Problems {
  const out: Problems = [];
  if (!isRecord(v)) return ["the file is not an object"];
  if (v["schema"] !== JOINT_SCHEMA) out.push(`the schema is not ${JOINT_SCHEMA}`);
  need(out, v, "run", "string", "joint");
  need(out, v, "date", "date", "joint");
  need(out, v, "item", "string", "joint");
  need(out, v, "corpus", "string", "joint");
  need(out, v, "versions", "object", "joint");
  need(out, v, "records", "number", "joint");
  need(out, v, "pairs", "number", "joint");
  if (v["cover"] !== undefined && typeof v["cover"] !== "boolean") out.push("joint.cover is not a boolean");
  if (v["short"] !== undefined && typeof v["short"] !== "boolean") out.push("joint.short is not a boolean");
  if (v["cover"] === true && v["short"] === true) out.push("joint.cover and joint.short are both true, but a short run is not a cover run");
  if (v["carry"] !== undefined) checkCarry(out, v["carry"], v["date"]);
  const twice = v["sameTwice"];
  if (twice !== undefined && !isRecord(twice)) out.push("joint.sameTwice is not an object");
  if (isRecord(twice)) for (const k of ["twice", "differ", "oneRun"]) if (!Number.isInteger(twice[k]) || (twice[k] as number) < 0) out.push(`joint.sameTwice.${k} is not a count`);
  const cells = v["cells"];
  if (!Array.isArray(cells) || cells.length === 0) out.push("joint.cells is not a list with cells");
  else cells.forEach((c: unknown, i) => checkCell(out, c, `joint.cells[${i}]`));
  checkView(out, v["headline"], "joint.headline");
  checkView(out, v["stress"], "joint.stress");
  const predictions = v["predictions"];
  if (!Array.isArray(predictions)) out.push("joint.predictions is not an array");
  else predictions.forEach((p: unknown, i) => {
    if (!isRecord(p)) return void out.push(`joint.predictions[${i}] is not an object`);
    need(out, p, "id", "string", `joint.predictions[${i}]`);
    need(out, p, "held", "boolean", `joint.predictions[${i}]`);
    need(out, p, "detail", "string", `joint.predictions[${i}]`);
  });
  return out;
}

/** The form of a version in the text of a news item. */
const TYPED_VERSION = /\b\d+\.\d+\.\d+\b/;

/** This function gives the problems of the news file. The items go from the newest date to the oldest. */
export function checkNews(v: unknown): Problems {
  const out: Problems = [];
  if (!isRecord(v)) return ["the file is not an object"];
  if (v["schema"] !== NEWS_SCHEMA) out.push(`the schema is not ${NEWS_SCHEMA}`);
  const items = v["items"];
  if (!Array.isArray(items) || items.length === 0) return [...out, "news.items is not a list with items"];
  items.forEach((n: unknown, i) => {
    const a = `news.items[${i}]`;
    if (!isRecord(n)) return void out.push(`${a} is not an object`);
    need(out, n, "date", "date", a);
    need(out, n, "item", "string", a);
    need(out, n, "title", "string", a);
    need(out, n, "summary", "string", a);
    // The release page is the one list of versions. It reads the changelog and the tags at each build, so a version typed here goes out of date.
    if (n["release"] !== undefined) out.push(`${a}.release is a typed version: the release page has the versions`);
    for (const field of ["title", "summary"]) if (TYPED_VERSION.test(String(n[field]))) out.push(`${a}.${field} has a typed version: the release page has the versions`);
    const prs = n["prs"];
    if (!Array.isArray(prs) || !prs.every((p) => Number.isInteger(p) && (p as number) > 0)) out.push(`${a}.prs is not a list of PR numbers`);
    const prev = i > 0 && isRecord(items[i - 1]) ? (items[i - 1] as Obj)["date"] : undefined;
    if (typeof prev === "string" && typeof n["date"] === "string" && n["date"] > prev) out.push(`${a} is newer than the item before it`);
  });
  return out;
}

/** This function gives the problems of the frame of a strategy-space file. `checkSpace` of `layout-contract` examines the space itself. */
export function checkSpaceFile(v: unknown): Problems {
  const out: Problems = [];
  if (!isRecord(v)) return ["the file is not an object"];
  if (v["schema"] !== SPACE_FILE_SCHEMA) out.push(`the schema is not ${SPACE_FILE_SCHEMA}`);
  need(out, v, "source", "string", "space file");
  need(out, v, "date", "date", "space file");
  if (v["example"] !== undefined) need(out, v, "example", "boolean", "space file");
  const space = v["space"];
  if (!isRecord(space)) out.push("space file.space is not an object");
  else {
    if (space["schema"] !== "strategy-space/1") out.push("space file.space.schema is not strategy-space/1");
    need(out, space, "engine", "string", "space file.space");
    need(out, space, "stages", "array", "space file.space");
  }
  return out;
}

/**
 * This function gives the problems of one data file, from its path below `data/` and its text.
 * It reads the JSON, and it picks the check from the folder. A joint file has the name `<run>.json`.
 */
export function checkDataFile(path: string, text: string): Problems {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return [`the file is not valid JSON: ${(error as Error).message}`];
  }
  const name = path.split("/").pop() ?? path;
  if (path.startsWith("joint/")) {
    const out = checkJoint(value);
    if (isRecord(value) && `${String(value["run"])}.json` !== name) out.push(`the file name is not <run>.json for the run ${String(value["run"])}`);
    return out;
  }
  if (path.startsWith("spaces/") || path.startsWith("examples/")) return checkSpaceFile(value);
  if (path === "news.json") return checkNews(value);
  if (path === "joint-exact.json") return checkExactReference(value);
  if (path === "joint-compact.json") return checkCompaction(value);
  if (path === "stamps.json") return isRecord(value) && value["schema"] === "data-stamp/1" ? [] : ["the file does not have the schema data-stamp/1"];
  return [`the path ${path} is not a known data file`];
}

/** This function gives the runs in the order of their age: the newest date first, and then the largest run id. */
export function newestFirst(files: readonly JointData[]): JointData[] {
  return [...files].sort((a, b) => (a.date === b.date ? b.run.localeCompare(a.run, "en", { numeric: true }) : b.date.localeCompare(a.date)));
}

/** This function gives the latest joint result, which is the first run of `newestFirst`. A cover run comes first as each other run does. Its floors do not compare with older runs, so the page tells this. */
export function latestJoint(files: readonly JointData[]): JointData | undefined {
  return newestFirst(files)[0];
}

/** This function gives the newest run that is not a short run, or the newest run when each run is short. It is the headline of the page (L132). */
export function latestFull(files: readonly JointData[]): JointData | undefined {
  return latestJoint(files.filter((file) => file.short !== true)) ?? latestJoint(files);
}

/** The kind of a run: a short run has only some chosen pairs, and a full run has the pairs of its plan (L132). */
export type RunKind = "short" | "full";

/** This function gives the kind of a run, for the mark next to its id. */
export function runKind(run: Pick<JointData, "short">): RunKind {
  return run.short === true ? "short" : "full";
}

/** This function gives the pairs of a run: the members of the groups of its two rankings, each pair one time. */
export function pairsOf(run: JointData): string[] {
  return [...new Set([run.headline, run.stress].flatMap((view) => view.ranking.flatMap((row) => row.members)))];
}

/**
 * This function gives the runs that the page shows: the headline run of `latestFull`, and each short run of its date or later.
 * An older short run does not show, because the headline run has newer data.
 */
export function shownRuns(files: readonly JointData[]): JointData[] {
  const full = latestFull(files);
  if (full === undefined) return [];
  return [full, ...files.filter((file) => file.short === true && file.run !== full.run && file.date >= full.date)];
}

/** This function gives the newest run that measured each of its records: not a short run, and not a carry. It gives undefined when each run is one of them. */
export function lastMeasured(files: readonly JointData[]): JointData | undefined {
  return latestJoint(files.filter((file) => file.short !== true && file.carry === undefined));
}

/** The age of the data that the page shows. It has the dates of the oldest pair and of the median pair, and the count of the pairs. */
export interface ShownAge {
  readonly oldest: string;
  readonly median: string;
  readonly pairs: number;
}

/**
 * This function gives the age of the shown data (L132). The date of a pair is the date of the newest shown run that has it.
 * So a short run refreshes only its own pairs, and the oldest pair gives the age of the page. It gives undefined with no pair.
 */
export function shownAge(files: readonly JointData[]): ShownAge | undefined {
  const newest = new Map<string, string>();
  for (const run of shownRuns(files)) {
    for (const pair of pairsOf(run)) {
      const seen = newest.get(pair);
      if (seen === undefined || run.date > seen) newest.set(pair, run.date);
    }
  }
  const dates = [...newest.values()].sort();
  if (dates.length === 0) return undefined;
  return { oldest: dates[0]!, median: dates[Math.floor((dates.length - 1) / 2)]!, pairs: dates.length };
}

/** This function tells what a view has of one packer: no pair of it, only skipped pairs, or a result. */
function packerInView(view: CellView, id: string): "none" | "skipped" | "ran" {
  const rows = view.ranking.filter((row) => row.members.some((pair) => partsOfPair(pair).pack === id));
  const row = rows[0];
  if (row === undefined) return "none";
  const routers = new Set(row.members.map((pair) => partsOfPair(pair).router));
  return rows.length === 1 && row.misses === view.inputs && row.score === 0 && routers.size > 1 ? "skipped" : "ran";
}

/**
 * This function gives the packers that have rows in the run, but no result: the run skipped each of their inputs.
 * The ranking puts the pairs with the same output on each input in one group, and a skip is an output too.
 * Thus all the pairs of such a packer are in one group of different routers, which misses each input with the score 0.
 * A packer that ran and missed each input is not in the list, because its routers gave different outputs.
 */
export function skippedPacks(run: JointData): string[] {
  return run.stress.byPacker
    .map((packer) => packer.id)
    .filter((id) => {
      const seen = [run.headline, run.stress].map((view) => packerInView(view, id));
      return seen.includes("skipped") && !seen.includes("ran");
    });
}
