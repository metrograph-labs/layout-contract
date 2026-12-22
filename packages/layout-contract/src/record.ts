import type { Tolerance } from "./tolerance.ts";
import type { LayoutInput } from "./input.ts";
import type { StageTrace } from "./output.ts";
import { isShapeKind, shapeKindsOf, type ShapeKind } from "./shapes.ts";

/** The stage of a record: the packer, the router, or both together. */
export type Stage = "pack" | "route" | "joint";

/** One run of one strategy on one input and seed: the format `layout-record/1`. A run writes one line of JSON Lines. */
export interface LayoutRecord {
  /** The name of the format of the record. */
  readonly schema: "layout-record/1";
  /** The stage of the run: `pack`, `route` or `joint`. */
  readonly stage: Stage;
  /** The step of the pipeline of the engine, for example `joint`. */
  readonly step: string;
  /** The id of the strategy. */
  readonly strategy: string;
  /** The options in full, with the defaults. */
  readonly options: Readonly<Record<string, unknown>>;
  /** The id of the corpus. */
  readonly corpus: string;
  /** The id of the input. */
  readonly input: string;
  /** The `hash` of the input file. */
  readonly inputHash: string;
  /** The set of the input. */
  readonly set: string;
  /** The seed of the run. */
  readonly seed: number;
  /** The count of the boxes of the input. */
  readonly nodes: number;
  /** The count of the edges of the input. */
  readonly edges: number;
  /** The shape kinds of the boxes of the input, in the order of `SHAPE_KINDS`. Without it, each box is a `rect`. */
  readonly shapes?: readonly ShapeKind[];
  /** The value of each measure, by its name: `pack.*`, `route.*` or `joint.*`. */
  readonly measures: Readonly<Record<string, number>>;
  /** The count of the breaks of each hard rule. A good run has 0 for each rule. */
  readonly hard: Readonly<Record<string, number>>;
  /** The tolerance of each hard rule of the run. */
  readonly tolerance?: Readonly<Partial<Tolerance>>;
  /** The version of the rules that made the counts of `hard`: `HARD_RULE_VERSION` at the run. `hardRuleOf` reads it. */
  readonly hardRule?: number;
  /**
   * The value is `true` when two runs with the same seed give the same positions.
   * A skipped record has `null`, because no run made a claim.
   * A record with `oneRun: true` can also have `null`: the pair had no second run to compare.
   * Each other record has a boolean.
   */
  readonly deterministic: boolean | null;
  /** The id of the prediction that was written before the run. */
  readonly prediction?: string;
  /** The median of `msRuns`, or the time of the one run. */
  readonly ms: number;
  /** The time of each timed repeat, in milliseconds. */
  readonly msRuns?: readonly number[];
  /**
   * The value is `true` when a measure of the pair chose 1 timed repeat and no warm-up.
   * Then `ms` is one time, so a time gate does not read this record.
   * A bench that runs such a pair only once writes `deterministic: null`, and its record makes no claim on determinism.
   */
  readonly oneRun?: boolean;
  /** The wall budget of the pair of a strategy and an input, in milliseconds. */
  readonly budgetMs?: number;
  /** The lower limit of the time of a pair that a stop ended, in milliseconds. This time is censored, so a mean does not read it. */
  readonly msAtLeast?: number;
  /** The bytes that one more pass allocates, after the timed repeats of the pair. Only a run that asks for the memory has it. */
  readonly allocBytes?: number;
  /** The times of a second checkout on the same pair, in the same process. Only a run with a baseline arm has it. */
  readonly baseline?: RecordBaseline;
  /** The facts of the layout that a control or a composite chose, for example the member and its width. */
  readonly choice?: Readonly<Record<string, string | number>>;
  /** The pairs that caused a skip, for example the pairs over budget that stopped the larger inputs of a strategy. */
  readonly because?: readonly string[];
  /**
   * The first 16 hex characters of the SHA-256 of the canonical output of the stage.
   * The packer hashes its placements by the order of the ids. The router hashes its routes by the order of the edge ids.
   */
  readonly outputHash?: string;
  /**
   * The facts of each stage of the strategy, in the order of the run. The trace of a `PackOutput` has the same form.
   * A move count of a stage is the measure `move.<name>`, and `exercised` reads it (`docs/PROMOTION.md`).
   */
  readonly trace?: readonly StageTrace[];
  /** The facts of the computer of the run. */
  readonly env?: RunEnv;
  /** The reason when the strategy did not run, for example an input over its `maxNodes`. Then the record has no measures. */
  readonly skipped?: string;
  /** The commit of the code that ran. */
  readonly commit?: string;
  /**
   * The facts of a carry: a later run kept this record after an engine release, with no new measure (L147).
   * Without the field, the engines of the run of the record measured it.
   * The measures, the hashes and the times stay the values of the versions of `carried.from`.
   */
  readonly carried?: Carried;
}

/**
 * The baseline arm of a record: the times of another commit of the engine on the same input.
 * The timed repeats of the two arms alternate, so a drift of the computer cancels in `ratio`.
 */
export interface RecordBaseline {
  /** The commit of the baseline. */
  readonly commit: string;
  /** The median of `msRuns` of the baseline, in milliseconds. */
  readonly ms: number;
  /** The time of each timed repeat of the baseline, in milliseconds. */
  readonly msRuns: readonly number[];
  /** The median over the repeats of the time of the record over the time of the baseline. A value below 1 is faster than the baseline. */
  readonly ratio: number;
  /** The value is `true` when the two arms give the same output. Only then does `ratio` compare the same work. */
  readonly sameOutput: boolean;
}

/**
 * The facts of a record that a run kept from an older run after an engine release (L147).
 * The run kept it because each strategy of the record has the same fingerprint at the two versions.
 */
export interface Carried {
  /** The version of each engine at the measure, by the name of the engine. */
  readonly from: Readonly<Record<string, string>>;
  /** The version of each engine of the run that keeps the record. The names are the names of `from`. */
  readonly to: Readonly<Record<string, string>>;
  /** The fingerprint of each strategy of the record, by its name: `fingerprintOf` of its probes, the same at the two versions. */
  readonly fingerprints: Readonly<Record<string, string>>;
  /** The id of the run that measured the record. */
  readonly run?: string;
  /** The facts of a change of the measure code between the measure and the run that keeps the record. Without the field, the measure code did not change. */
  readonly code?: CarriedCode;
}

/**
 * The facts of a carry over a change of the measure code (L147 rule B). A run kept the record because a code audit gave no difference.
 * Such a record is a bridge only: the next full run at the commit `to` or later measures it again.
 */
export interface CarriedCode {
  /** The commit of the measure code of the record. A record that a run carried before keeps this commit. */
  readonly from: string;
  /** The commit of the run that keeps the record. */
  readonly to: string;
  /** The count of the pairs of the code audit. Each pair had the same record, without the times, at the two commits. */
  readonly audit: number;
  /** The 95 % upper bound of the rate of a difference, from 0 differences in `audit` pairs (the Wilson interval). It is above 0 and not above 1. */
  readonly upper: number;
}

/**
 * The values that a strategy supports, for each dimension of a taxonomy.
 * The dimension names are in `docs/FORMAT.md` of `packing` and `docs/LAYOUT-RECORDS.md` of `highways`.
 */
export type Supports = Readonly<Record<string, readonly string[]>>;

/** The facts of the computer of a run. */
export interface RunEnv {
  /** The version of Node.js. */
  readonly node: string;
  /** The operating system. */
  readonly os: string;
  /** The architecture of the processor. */
  readonly arch: string;
  /** The name of the runner, for example `ubuntu-latest` or `local`. */
  readonly runner: string;
  /** The model of the processor. */
  readonly cpu: string;
  /** The count of the logical processors. */
  readonly cpus: number;
  /** The mode of the timing, for example `process` or `fresh` of `paired-time/1`. Each timing record names its mode. */
  readonly mode?: string;
  /** The context of the run, for example `ci` or `local`, with the Node flags. */
  readonly context?: string;
}

/** The facts of a run that the input does not give. */
export type RunFacts = Omit<LayoutRecord, "schema" | "input" | "inputHash" | "set" | "nodes" | "edges" | "shapes">;

/**
 * This function gives the record of a run. The input gives its id, its hash, its set and the counts of the nodes and the edges.
 * The input also gives `shapes`. An input with only `rect` boxes gets no `shapes`, so its record does not change.
 */
export function toLayoutRecord(input: LayoutInput, run: RunFacts): LayoutRecord {
  const shapes = shapeKindsOf(input);
  const onlyRect = shapes.length === 0 || (shapes.length === 1 && shapes[0] === "rect");
  return {
    schema: "layout-record/1",
    ...run,
    input: input.id,
    inputHash: input.hash ?? "",
    set: input.set ?? "",
    nodes: input.boxes.length,
    edges: input.edges?.length ?? 0,
    ...(onlyRect ? {} : { shapes }),
  };
}

type Fields = Readonly<Record<string, unknown>>;

const isFields = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);

const STAGES: readonly string[] = ["pack", "route", "joint"];
const RECORD_STRINGS = ["step", "strategy", "corpus", "input", "inputHash", "set"] as const;
/** The number fields of a record, each with its rule. A number that is not finite is not a good value. */
const RECORD_NUMBERS: readonly (readonly [string, (n: number) => boolean, string])[] = [
  ["seed", (n) => Number.isInteger(n), "a whole number"],
  ["nodes", (n) => Number.isInteger(n) && n >= 0, "a count"],
  ["edges", (n) => Number.isInteger(n) && n >= 0, "a count"],
  ["ms", (n) => Number.isFinite(n) && n >= 0, "a finite number of 0 or more"],
];
const RECORD_OPTIONAL_STRINGS = ["prediction", "outputHash", "skipped", "commit"] as const;
const RECORD_OPTIONAL_NUMBERS: readonly (readonly [string, (n: number) => boolean, string])[] = [
  ["budgetMs", (n) => Number.isFinite(n) && n >= 0, "a finite number of 0 or more"],
  ["msAtLeast", (n) => Number.isFinite(n) && n >= 0, "a finite number of 0 or more"],
  ["hardRule", (n) => Number.isInteger(n) && n >= 1, "a whole number of 1 or more"],
];
const ENV_STRINGS = ["node", "os", "arch", "runner", "cpu"] as const;
const ENV_OPTIONAL_STRINGS = ["mode", "context"] as const;

/** This function tells if a value is a number that is not `NaN` and not infinite. */
const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** This function adds a problem for a field that is not a number, or that is a number outside its rule. */
function numberProblem(out: string[], key: string, value: unknown, ok: (n: number) => boolean, what: string): void {
  if (typeof value !== "number") out.push(`${key} is not a number`);
  else if (!ok(value)) out.push(`${key} is not ${what}`);
}

/** This function adds a problem for each value of a map that is not a finite number. A count of a rule break is also 0 or more, with `counts`. */
function numberMap(out: string[], v: unknown, name: string, counts = false): void {
  if (!isFields(v)) {
    out.push(`${name} is not an object`);
    return;
  }
  for (const [key, n] of Object.entries(v)) {
    if (typeof n !== "number") out.push(`${name}.${key} is not a number`);
    else if (!Number.isFinite(n)) out.push(`${name}.${key} is not a finite number`);
    else if (counts && n < 0) out.push(`${name}.${key} is below 0`);
  }
}

/** This function tells if a value is an object whose values are strings. */
const isStringMap = (v: unknown): v is Readonly<Record<string, string>> => isFields(v) && Object.values(v).every((s) => typeof s === "string");

/** This function gives the problems of the field `carried.code` of a record. */
function codeProblems(code: unknown): string[] {
  if (!isFields(code)) return ["carried.code is not an object"];
  const out: string[] = [];
  for (const key of ["from", "to"] as const) if (typeof code[key] !== "string" || code[key] === "") out.push(`carried.code.${key} is not a commit`);
  if (out.length === 0 && code["from"] === code["to"]) out.push("carried.code.to is the commit of carried.code.from");
  if (!Number.isInteger(code["audit"]) || (code["audit"] as number) < 1) out.push("carried.code.audit is not a count of 1 or more");
  const upper = code["upper"];
  if (typeof upper !== "number" || !(upper > 0 && upper <= 1)) out.push("carried.code.upper is not above 0 and at most 1");
  return out;
}

/** This function gives the problems of the field `carried` of a record. */
function carriedProblems(carried: unknown): string[] {
  if (!isFields(carried)) return ["carried is not an object"];
  const out: string[] = [];
  for (const key of ["from", "to", "fingerprints"] as const) if (!isStringMap(carried[key])) out.push(`carried.${key} is not a map of strings`);
  if (carried["run"] !== undefined && typeof carried["run"] !== "string") out.push("carried.run is not a string");
  if (carried["code"] !== undefined) out.push(...codeProblems(carried["code"]));
  if (out.length > 0) return out;
  const from = carried["from"] as Readonly<Record<string, string>>;
  const to = carried["to"] as Readonly<Record<string, string>>;
  const names = (m: Readonly<Record<string, string>>): string => Object.keys(m).sort().join(",");
  if (names(from) === "" || names(from) !== names(to)) out.push("carried.from and carried.to do not name the same engines");
  // A carry over a change of the measure code can keep the engine versions. Each other carry needs a change of a version.
  else if (carried["code"] === undefined && Object.keys(from).every((name) => from[name] === to[name])) out.push("carried.to has no other version than carried.from");
  if (Object.keys(carried["fingerprints"] as object).length === 0) out.push("carried.fingerprints is empty");
  return out;
}

/** This function tells if a value is a finite number that is 0 or more. */
const isAmount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

/** This function gives the problems of the field `baseline` of a record. */
function baselineProblems(baseline: unknown): string[] {
  if (!isFields(baseline)) return ["baseline is not an object"];
  const out: string[] = [];
  if (typeof baseline["commit"] !== "string" || baseline["commit"] === "") out.push("baseline.commit is not a commit");
  for (const key of ["ms", "ratio"] as const) if (!isAmount(baseline[key])) out.push(`baseline.${key} is not a number of 0 or more`);
  const runs = baseline["msRuns"];
  if (!Array.isArray(runs) || runs.length === 0 || !runs.every(isAmount)) out.push("baseline.msRuns is not a list of numbers");
  if (typeof baseline["sameOutput"] !== "boolean") out.push("baseline.sameOutput is not a boolean");
  return out;
}

/** This function gives the problems of the field `trace` of a record. */
function traceProblems(trace: unknown): string[] {
  if (!Array.isArray(trace)) return ["trace is not a list"];
  const out: string[] = [];
  trace.forEach((stage: unknown, i) => {
    if (!isFields(stage)) {
      out.push(`trace[${i}] is not an object`);
      return;
    }
    if (typeof stage["id"] !== "string") out.push(`trace[${i}].id is not a string`);
    if (stage["ms"] !== undefined && typeof stage["ms"] !== "number") out.push(`trace[${i}].ms is not a number`);
    if (stage["measures"] !== undefined) numberMap(out, stage["measures"], `trace[${i}].measures`);
  });
  return out;
}

/** This function gives the problems of the field `env` of a record. */
function envProblems(env: unknown): string[] {
  if (!isFields(env)) return ["env is not an object"];
  const out: string[] = [];
  for (const key of ENV_STRINGS) if (typeof env[key] !== "string") out.push(`env.${key} is not a string`);
  if (typeof env["cpus"] !== "number") out.push("env.cpus is not a number");
  else if (!Number.isInteger(env["cpus"]) || env["cpus"] < 1) out.push("env.cpus is not a count of 1 or more");
  for (const key of ENV_OPTIONAL_STRINGS) if (env[key] !== undefined && typeof env[key] !== "string") out.push(`env.${key} is not a string`);
  return out;
}

/**
 * This function gives the version of the rules that made the counts of `hard` of a record. A record without `hardRule` has version 1.
 * On version 1, a count on a circle is by its bounding box. So it is an upper bound, and a count over 0 proves nothing.
 */
export function hardRuleOf(record: Pick<LayoutRecord, "hardRule">): number {
  return record.hardRule ?? 1;
}

/**
 * This function gives the problems of one `layout-record/1` value. An empty list means a good record.
 * A record that has `skipped` has `deterministic: null`. An old skipped record with a boolean is also correct.
 * A record without `skipped` has a boolean, or `null` when it has `oneRun: true`. The check accepts fields that the format does not know.
 */
export function checkLayoutRecord(value: unknown): string[] {
  if (!isFields(value)) return ["the record is not an object"];
  const out: string[] = [];
  const v = value;
  if (v["schema"] !== "layout-record/1") out.push("schema is not layout-record/1");
  if (typeof v["stage"] !== "string" || !STAGES.includes(v["stage"])) out.push("stage is not pack, route or joint");
  for (const key of RECORD_STRINGS) if (typeof v[key] !== "string") out.push(`${key} is not a string`);
  for (const [key, ok, what] of RECORD_NUMBERS) numberProblem(out, key, v[key], ok, what);
  for (const key of RECORD_OPTIONAL_STRINGS) if (v[key] !== undefined && typeof v[key] !== "string") out.push(`${key} is not a string`);
  if (!isFields(v["options"])) out.push("options is not an object");
  numberMap(out, v["measures"], "measures");
  numberMap(out, v["hard"], "hard", true);
  if (v["tolerance"] !== undefined) numberMap(out, v["tolerance"], "tolerance");
  const shapes = v["shapes"];
  if (shapes !== undefined && (!Array.isArray(shapes) || !shapes.every(isShapeKind))) out.push("shapes is not a list of shape kinds");
  const msRuns = v["msRuns"];
  if (msRuns !== undefined && (!Array.isArray(msRuns) || !msRuns.every((n) => typeof n === "number"))) out.push("msRuns is not a list of numbers");
  else if (Array.isArray(msRuns) && !msRuns.every((n) => isFiniteNumber(n) && n >= 0)) out.push("msRuns is not a list of finite numbers of 0 or more");
  if (v["oneRun"] !== undefined && typeof v["oneRun"] !== "boolean") out.push("oneRun is not a boolean");
  for (const [key, ok, what] of RECORD_OPTIONAL_NUMBERS) if (v[key] !== undefined) numberProblem(out, key, v[key], ok, what);
  const because = v["because"];
  if (because !== undefined && (!Array.isArray(because) || !because.every((s) => typeof s === "string"))) out.push("because is not a list of strings");
  if (v["allocBytes"] !== undefined && !isAmount(v["allocBytes"])) out.push("allocBytes is not a number of 0 or more");
  if (v["baseline"] !== undefined) out.push(...baselineProblems(v["baseline"]));
  const choice = v["choice"];
  if (choice !== undefined && (!isFields(choice) || !Object.values(choice).every((x) => typeof x === "string" || typeof x === "number"))) out.push("choice is not a map of strings and numbers");
  if (v["trace"] !== undefined) out.push(...traceProblems(v["trace"]));
  if (v["env"] !== undefined) out.push(...envProblems(v["env"]));
  if (v["carried"] !== undefined) {
    out.push(...carriedProblems(v["carried"]));
    if (v["skipped"] !== undefined) out.push("a skipped record has carried");
  }
  const deterministic = v["deterministic"];
  if (v["skipped"] === undefined) {
    const noClaim = deterministic === null && v["oneRun"] === true;
    if (typeof deterministic !== "boolean" && !noClaim) out.push("deterministic is not a boolean, and the record has no skipped");
  } else if (deterministic !== null && typeof deterministic !== "boolean") out.push("deterministic of a skipped record is not null or a boolean");
  return out;
}

/**
 * This function reads one `layout-record/1` value, for example one parsed line of a JSON Lines file.
 * It throws a `TypeError` with the problems of `checkLayoutRecord`.
 * An old skipped record has a boolean `deterministic`. The result has `null` in its place, because no run made that claim.
 */
export function parseLayoutRecord(value: unknown): LayoutRecord {
  const problems = checkLayoutRecord(value);
  if (problems.length > 0) throw new TypeError(`The record is not a layout-record/1: ${problems.join(", ")}.`);
  const record = value as LayoutRecord;
  return record.skipped !== undefined && record.deterministic !== null ? { ...record, deterministic: null } : record;
}

/** The facts of one carry, for `carryRecord`. */
export interface CarryFacts {
  /** The version of each engine of the run that keeps the record. */
  readonly to: Readonly<Record<string, string>>;
  /** The fingerprint of each strategy of the record, the same at the two versions. */
  readonly fingerprints: Readonly<Record<string, string>>;
  /** The version of each engine at the measure. A record that a run carried before keeps its `carried.from`, and the function ignores this value. */
  readonly from?: Readonly<Record<string, string>>;
  /** The id of the run that measured the record. A record that a run carried before keeps its `carried.run`. */
  readonly run?: string;
  /**
   * The facts of a change of the measure code, for a carry over such a change. A record with `carried.code` keeps its `carried.code.from`.
   * Without this value, a record keeps its `carried.code`.
   */
  readonly code?: CarriedCode;
}

/**
 * This function gives a record that a run keeps after an engine release, with the field `carried` (L147).
 * With `facts.code`, the run keeps the record over a change of the measure code. Then the engine versions can be the same.
 * A record that a run carried before keeps the versions and the run of its measure, so `carried.from` always names the measure.
 * The function throws a `RangeError` for a skipped record: a skip makes no claim on an output, so the run measures the pair again.
 * It also throws a `RangeError` when `checkLayoutRecord` refuses the field `carried` of the result.
 */
export function carryRecord(record: LayoutRecord, facts: CarryFacts): LayoutRecord {
  if (record.skipped !== undefined) throw new RangeError(`The record of ${record.strategy} on ${record.input} is skipped, so a run measures it again.`);
  const from = record.carried?.from ?? facts.from;
  if (from === undefined) throw new RangeError(`The record of ${record.strategy} on ${record.input} has no carried.from, so the carry needs from.`);
  const run = record.carried?.run ?? facts.run;
  const before = record.carried?.code;
  const code = facts.code === undefined ? before : { ...facts.code, from: before?.from ?? facts.code.from };
  const carried: Carried = { from, to: facts.to, fingerprints: facts.fingerprints, ...(run === undefined ? {} : { run }), ...(code === undefined ? {} : { code }) };
  const problems = carriedProblems(carried);
  if (problems.length > 0) throw new RangeError(`The carry of ${record.strategy} on ${record.input} is bad: ${problems.join(", ")}.`);
  return { ...record, carried };
}
