// The select rule from the joint records: the table of the strategy `select` of `packing`, learned on the packer and the router together (`docs/JOINT-BENCH.md`, "The learned select rule").
// The records give the score of each member on each input. The learner makes the table with the largest mean score. The seeds that it does not read give the verdict.
import type { LayoutInput, LayoutRecord } from "@mark1russell7/layout-contract";
import { SELECT_MAX_DEPTH, SELECT_MEMBERS, selectFeatures, selectLeaf, type SelectFeatures, type SelectNode } from "@mark1russell7/packing";
import { bootstrap, cellValues, HEADLINE, indexRecords, scoreOf, type AnalysisInput, type Interval } from "./analysis.ts";
import { packInputOf, pairId } from "./runner.ts";

/** The format of the file with the outcomes of the members. */
export const SELECT_OUTCOMES_SCHEMA = "select-outcomes/1";
/** The format of the file with the learned rule. */
export const SELECT_RULE_SCHEMA = "select-rule/1";

/** The ids of the members that the table picks from. The pick of a leaf is an index in this list. */
export const SELECT_RULE_MEMBERS: readonly string[] = Object.freeze(SELECT_MEMBERS.map((m) => m.id));

/** The seeds that the learner reads, and the seeds that give the verdict. The default split of the corpus has the seeds 1 to 3. */
export const TRAIN_SEEDS: readonly number[] = Object.freeze([1, 2, 3]);
/** The seeds that the learner does not read. */
export const HELD_OUT_SEEDS: readonly number[] = Object.freeze([4, 5, 6]);

/** The result of one member on one input: the mean over its routers. */
export interface MemberOutcome {
  /** The share of the routers where the pair is not on the floor of the input. */
  readonly miss: number;
  /** The mean score: the `joint.fill` of a pair on the floor, and 0 for a pair that misses the floor. */
  readonly score: number;
}

/** The outcomes of the members on one input. */
export interface SelectOutcome {
  readonly input: string;
  readonly spec: string;
  readonly seed: number;
  /** The value `true` marks an input of the stress cell. */
  readonly stress: boolean;
  readonly features: SelectFeatures;
  /** The routers that ran on the input. */
  readonly routers: readonly string[];
  /** One outcome for each member, in the order of `SELECT_RULE_MEMBERS`. */
  readonly members: readonly MemberOutcome[];
}

/**
 * This function gives the outcomes of the members on one input from its joint records. The floor of a router comes from the pairs of the members with that router.
 * A member that the runner skips misses the floor. An input with no record of a member gives an outcome of 0 for each member.
 */
export function selectOutcome(input: LayoutInput, about: AnalysisInput, records: readonly LayoutRecord[], routers: readonly string[]): SelectOutcome {
  const sums = SELECT_RULE_MEMBERS.map(() => ({ miss: 0, score: 0 }));
  for (const router of routers) {
    const pairs = SELECT_RULE_MEMBERS.map((m) => pairId(m, router));
    const cell = cellValues(indexRecords(records.filter((r) => r.input === input.id && pairs.includes(r.strategy))), [about], HEADLINE.rule, HEADLINE.cap);
    pairs.forEach((pair, i) => {
      sums[i]!.miss += cell.floor.get(input.id)?.has(pair) === true ? 0 : 1;
      sums[i]!.score += scoreOf(cell, input.id, pair);
    });
  }
  const n = Math.max(1, routers.length);
  return {
    input: input.id,
    spec: about.spec,
    seed: about.seed,
    stress: about.stress === true,
    features: selectFeatures(packInputOf(input)),
    routers: [...routers],
    members: sums.map((s) => ({ miss: s.miss / n, score: s.score / n })),
  };
}

/** The limits of the learner. */
export interface SelectLearnOptions {
  /** The largest count of the tests on a path. The default is `SELECT_MAX_DEPTH`. */
  readonly depth?: number;
  /** The least count of the specs of a leaf. The seeds of one spec count one time. The default is 5. */
  readonly minSpecs?: number;
  /** The least gain of a test, in mean score over all the rows. The default is 0.001, the minimum effect of the score. */
  readonly minGain?: number;
}

type Test = { readonly feature: "count" | "spread"; readonly below: number } | { readonly feature: "fixed" | "rect" };

/** The largest count of the thresholds of one number feature. */
const MAX_CUTS = 24;

/** The least distance of two values with a threshold between them. A closer pair is one value with a rounding error, for example a spread of 0 and of 5e-15. */
const MIN_STEP = 1e-6;

/** This function rounds a threshold to the fewest digits that keep it between its two neighbours. */
function plainCut(lo: number, hi: number): number {
  for (let digits = 0; digits < 12; digits += 1) {
    const cut = Number(((lo + hi) / 2).toFixed(digits));
    if (cut > lo && cut <= hi) return cut;
  }
  return hi;
}

/** This function gives the tests that split the rows. A number feature gives a threshold between two near values, at most `MAX_CUTS` of them. */
function testsOf(rows: readonly SelectOutcome[]): Test[] {
  const tests: Test[] = [{ feature: "fixed" }, { feature: "rect" }];
  for (const feature of ["count", "spread"] as const) {
    const values = [...new Set(rows.map((r) => r.features[feature]))].sort((a, b) => a - b);
    const gaps = values.slice(1).map((hi, i) => [values[i]!, hi] as const).filter(([lo, hi]) => hi - lo > MIN_STEP);
    const every = Math.max(1, Math.ceil(gaps.length / MAX_CUTS));
    for (let i = 0; i < gaps.length; i += every) tests.push({ feature, below: plainCut(gaps[i]![0], gaps[i]![1]) });
  }
  return tests;
}

const passes = (features: SelectFeatures, test: Test): boolean => ("below" in test ? features[test.feature] < test.below : features[test.feature]);

/** A table without the numbers of its leaves, and its sum of the scores. */
interface Fit {
  readonly sum: number;
  readonly node: { readonly pick: number } | { readonly test: Test; readonly yes: Fit; readonly no: Fit };
}

/** This function gives the best leaf of the rows. The first member wins a tie. */
function leafOf(rows: readonly SelectOutcome[]): Fit {
  const sums = SELECT_RULE_MEMBERS.map((_, i) => rows.reduce((s, r) => s + r.members[i]!.score, 0));
  const pick = sums.reduce((best, s, i) => (s > sums[best]! + 1e-9 ? i : best), 0);
  return { sum: sums[pick]!, node: { pick } };
}

/** This function gives the best table of the rows up to a depth. It tries each test at each node, so the table is the best one for the tests. */
function fitTable(rows: readonly SelectOutcome[], tests: readonly Test[], depth: number, minSpecs: number, gain: number): Fit {
  let best = leafOf(rows);
  if (depth === 0) return best;
  const base = best.sum;
  // No table can give more than the best member of each row. Thus a node with one winner needs no test.
  if (rows.reduce((s, r) => s + Math.max(...r.members.map((m) => m.score)), 0) <= base + gain) return best;
  for (const test of tests) {
    const yes = rows.filter((r) => passes(r.features, test));
    const no = rows.filter((r) => !passes(r.features, test));
    if (new Set(yes.map((r) => r.spec)).size < minSpecs || new Set(no.map((r) => r.spec)).size < minSpecs) continue;
    const a = fitTable(yes, tests, depth - 1, minSpecs, gain);
    const b = fitTable(no, tests, depth - 1, minSpecs, gain);
    const sum = a.sum + b.sum - gain;
    if (sum > best.sum + 1e-9) best = { sum, node: { test, yes: a, no: b } };
  }
  return best;
}

/** This function gives the table of a fit, with the numbers of the leaves from left to right. */
function tableOf(fit: Fit, next: { leaf: number } = { leaf: 0 }): SelectNode {
  if ("pick" in fit.node) return { leaf: next.leaf++, pick: fit.node.pick };
  const yes = tableOf(fit.node.yes, next);
  const no = tableOf(fit.node.no, next);
  return { ...fit.node.test, yes, no } as SelectNode;
}

/** This function learns the table of `select` from the outcomes: the table with the largest mean score, minus `minGain` for each test. */
export function learnSelectTable(rows: readonly SelectOutcome[], options: SelectLearnOptions = {}): SelectNode {
  const { depth = SELECT_MAX_DEPTH, minSpecs = 5, minGain = 0.001 } = options;
  return tableOf(fitTable(rows, testsOf(rows), depth, minSpecs, minGain * rows.length));
}

/** This function gives the index of the member that a table picks on a row. */
export function pickOfTable(row: SelectOutcome, table: SelectNode): number {
  return selectLeaf(row.features, table).pick;
}

/** The result of one picker on a set of rows. */
export interface SelectValue {
  readonly misses: number;
  readonly score: number;
}

/** This function gives the count of the misses and the mean score of a picker on the rows. */
export function selectValue(rows: readonly SelectOutcome[], pick: (row: SelectOutcome) => number): SelectValue {
  let misses = 0;
  let score = 0;
  for (const row of rows) {
    const m = row.members[pick(row)]!;
    misses += m.miss;
    score += m.score;
  }
  return { misses, score: rows.length === 0 ? 0 : score / rows.length };
}

/** This function gives the member with the best score of a row: the oracle of the pick. */
export const oraclePick = (row: SelectOutcome): number => row.members.reduce((best, m, i) => (m.score > row.members[best]!.score ? i : best), 0);

/** The count of the samples of each interval of the report, and the seed of the draws. */
const RESAMPLES = 2000;
const RESAMPLE_SEED = 38;

/** The read of a learned table on one set of rows. */
export interface SelectRead {
  readonly inputs: number;
  readonly learned: SelectValue;
  /** The table of the released `packing`. */
  readonly current: SelectValue;
  /** Each member alone, by its id. */
  readonly single: Readonly<Record<string, SelectValue>>;
  readonly oracle: SelectValue;
  /** The mean difference of the score, learned minus current, with a 95% interval that samples the specs. */
  readonly gain: Interval;
}

/** This function reads a learned table against the current table, each member alone and the oracle. */
export function readSelect(rows: readonly SelectOutcome[], learned: SelectNode, current: SelectNode): SelectRead {
  const diff = rows.map((r) => ({ cluster: r.spec, value: r.members[pickOfTable(r, learned)]!.score - r.members[pickOfTable(r, current)]!.score }));
  return {
    inputs: rows.length,
    learned: selectValue(rows, (r) => pickOfTable(r, learned)),
    current: selectValue(rows, (r) => pickOfTable(r, current)),
    single: Object.fromEntries(SELECT_RULE_MEMBERS.map((id, i) => [id, selectValue(rows, () => i)])),
    oracle: selectValue(rows, oraclePick),
    gain: bootstrap(diff, RESAMPLES, RESAMPLE_SEED),
  };
}

/** The learned rule as data: the table that `packing` can take, and the reads that show its value. */
export interface SelectRule {
  readonly schema: typeof SELECT_RULE_SCHEMA;
  readonly corpus: string;
  readonly versions: Readonly<Record<string, string>>;
  readonly members: readonly string[];
  readonly table: SelectNode;
  readonly seeds: { readonly train: readonly number[]; readonly heldOut: readonly number[] };
  /** The read on the seeds that the learner used. */
  readonly train: SelectRead;
  /** The read on the held-out seeds, for the inputs outside the stress cell. This read gives the verdict. */
  readonly heldOut: SelectRead;
  /** The read on the inputs of the stress cell of the held-out seeds. */
  readonly stress: SelectRead;
  /** Each spec is held out one time in 5 folds. This read shows if the rule holds on new specs, and not only on new seeds. */
  readonly newSpecs: SelectRead;
  /**
   * The verdict on the held-out seeds. `better`: the interval of the gain is above 0, and the misses do not rise in the headline or in the stress cell.
   * `worse`: the interval is below 0, or the misses rise. `open`: each other result.
   */
  readonly verdict: "better" | "worse" | "open";
}

/** The file with the outcomes of the members. */
export interface SelectOutcomes {
  readonly schema: typeof SELECT_OUTCOMES_SCHEMA;
  readonly corpus: string;
  readonly versions: Readonly<Record<string, string>>;
  readonly rows: readonly SelectOutcome[];
}

/** The count of the folds of the read `newSpecs`. */
const SPEC_FOLDS = 5;

/** This function gives the read of the tables that did not see the specs of their rows. */
function readNewSpecs(rows: readonly SelectOutcome[], current: SelectNode, options: SelectLearnOptions): SelectRead {
  const specs = [...new Set(rows.map((r) => r.spec))].sort();
  const foldOf = new Map(specs.map((s, i) => [s, i % SPEC_FOLDS]));
  const tables = Array.from({ length: SPEC_FOLDS }, (_, f) => learnSelectTable(rows.filter((r) => foldOf.get(r.spec) !== f), options));
  const learned = (r: SelectOutcome): number => pickOfTable(r, tables[foldOf.get(r.spec)!]!);
  const diff = rows.map((r) => ({ cluster: r.spec, value: r.members[learned(r)]!.score - r.members[pickOfTable(r, current)]!.score }));
  return { ...readSelect(rows, tables[0]!, current), learned: selectValue(rows, learned), gain: bootstrap(diff, RESAMPLES, RESAMPLE_SEED) };
}

/** This function learns the rule on the train seeds, and reads it on the held-out seeds against the current table of `packing`. */
export function learnSelectRule(outcomes: SelectOutcomes, current: SelectNode, options: SelectLearnOptions = {}): SelectRule {
  const train = outcomes.rows.filter((r) => TRAIN_SEEDS.includes(r.seed));
  const rest = outcomes.rows.filter((r) => HELD_OUT_SEEDS.includes(r.seed));
  if (train.length === 0 || rest.length === 0) throw new RangeError(`The outcomes have ${train.length} rows of the train seeds and ${rest.length} rows of the held-out seeds. The learner needs both.`);
  const table = learnSelectTable(train, options);
  const heldOut = readSelect(rest.filter((r) => !r.stress), table, current);
  const stress = readSelect(rest.filter((r) => r.stress), table, current);
  const moreMisses = heldOut.learned.misses > heldOut.current.misses || stress.learned.misses > stress.current.misses;
  const verdict = moreMisses || heldOut.gain.hi < 0 ? "worse" : heldOut.gain.lo > 0 ? "better" : "open";
  return {
    schema: SELECT_RULE_SCHEMA,
    corpus: outcomes.corpus,
    versions: outcomes.versions,
    members: SELECT_RULE_MEMBERS,
    table,
    seeds: { train: TRAIN_SEEDS, heldOut: HELD_OUT_SEEDS },
    train: readSelect(train, table, current),
    heldOut,
    stress,
    newSpecs: readNewSpecs(train, current, options),
    verdict,
  };
}
