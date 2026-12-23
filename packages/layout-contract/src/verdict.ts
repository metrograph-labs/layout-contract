// The verdict over families (`docs/VERDICT.md`). highways, packing and the joint bench use the same rule, so they give the same verdict.
import { deriveSeed } from "@mark1russell7/rigor-generators";
import { bootstrap, bootstrapStrata, type Interval, mean, signFlipTest, signTest } from "@mark1russell7/rigor-statistics";
import { compareMeasure, type MeasureSpec } from "./measures.ts";
import type { LayoutRecord } from "./record.ts";

/**
 * The largest count of inputs for the exact permutation test. Up to this count, the test enumerates all `2^n` sign sets.
 * At 16 inputs, that is 65 536 sign sets, approximately 3 times the default draws. Above it, the cost doubles with each input, so the test uses seeded draws.
 */
export const VERDICT_EXACT_MAX = 16;

/** The largest value of the option `exactMax`. At 20 inputs, the exact test has approximately 1 million sign sets. */
export const VERDICT_EXACT_CAP = 20;

/** The default count of the samples of each bootstrap. It is the parameter `bootstrapRuns` of `docs/PROMOTION.md`. */
export const VERDICT_RUNS = 10000;

/** The default count of the random sign sets of the permutation test above `VERDICT_EXACT_MAX` inputs. */
export const VERDICT_DRAWS = 20000;

/** The default seed of the bootstraps and of the random sign sets. */
export const VERDICT_SEED = 1;

/** The fields of a record that the verdict reads. */
export type VerdictRecord = Pick<LayoutRecord, "strategy" | "input" | "seed" | "measures"> & { readonly skipped?: string };

/** One side of a verdict: a strategy id, or a test that selects the records of the side. */
export type VerdictSide<R extends VerdictRecord = VerdictRecord> = string | ((record: R) => boolean);

/** The arguments of `verdict`. `tie` and `level` have no default. */
export interface VerdictOptions<R extends VerdictRecord = VerdictRecord> {
  /** The unit of the verdict. The family is the only unit. */
  readonly by: "family";
  /** The hook that gives the family of a record, for example `familyOf` of the cell of its input. */
  readonly family: (record: R) => string;
  /** The measure. Its direction tells which side is better. */
  readonly measure: Pick<MeasureSpec, "id" | "direction">;
  /** The baseline side. */
  readonly a: VerdictSide<R>;
  /** The candidate side. A positive difference tells that `b` is better than `a`. */
  readonly b: VerdictSide<R>;
  /**
   * The minimum effect of the sign of a family, as `minEffect` of `MeasureSpec`. A smaller change of the family mean is a tie.
   * `compareMeasure` compares the two family means, so the smallest tie is one grid step of `RECORD_EPS`.
   */
  readonly tie: number | { readonly rel: number };
  /** The significance level, from 0 to 1. The permutation p must be below it. The intervals have the level `1 - level`. */
  readonly level: number;
  /** The count of the samples of each bootstrap. The default is `VERDICT_RUNS`. */
  readonly runs?: number;
  /** The count of the random sign sets above the exact limit. The default is `VERDICT_DRAWS`. */
  readonly draws?: number;
  /** The seed of the bootstraps and of the random sign sets. The default is `VERDICT_SEED`. */
  readonly seed?: number;
  /** The largest count of inputs for the exact test. The default is `VERDICT_EXACT_MAX`. The value 0 always uses draws. */
  readonly exactMax?: number;
}

/** A mean with its bootstrap interval. The interval is clear of 0 when `lo > 0` or `hi < 0`, by more than the rounding error of the mean. */
export interface VerdictInterval {
  /** The mean. */
  readonly mean: number;
  /** The lower end of the interval. */
  readonly lo: number;
  /** The upper end of the interval. */
  readonly hi: number;
}

/** The difference of one family: the count of its inputs, the mean of their differences and its sign. */
export interface FamilyVerdict {
  /** The name of the family. */
  readonly family: string;
  /** The count of the inputs of the family. */
  readonly n: number;
  /** The mean of the differences of the family. */
  readonly mean: number;
  /** The value 1 tells that `b` is better, -1 that `b` is worse, and 0 a tie by `tie`. */
  readonly sign: -1 | 0 | 1;
}

/** The stratified paired permutation test. With `exact`, `draws` is the count of all the sign sets. */
export interface VerdictPermutation {
  /** The p-value of the test. */
  readonly p: number;
  /** The value `true` tells that the test used each set of signs. */
  readonly exact: boolean;
  /** The count of the sets of signs that the test used. */
  readonly draws: number;
  /** The seed of the random draws. */
  readonly seed: number;
}

/** The two-sided exact sign test of the family signs. It is a report only. Ties do not count. */
export interface VerdictSignTest {
  /** The count of the families where `b` is better. */
  readonly wins: number;
  /** The count of the families where `b` is worse. */
  readonly losses: number;
  /** The count of the families with a tie. The test does not count them. */
  readonly ties: number;
  /** The p-value of the test. */
  readonly p: number;
}

/** The label of a verdict. `better` and `worse` tell the side of `b`. */
export type VerdictLabel = "better" | "worse" | "depends on the mix" | "no verdict";

/**
 * The scope of a verdict. The test keeps the families of the corpus as fixed, so its claim is about these families only.
 * It is not a claim about a new kind of input.
 */
export type VerdictScope = "these families";

/**
 * The breadth of a verdict: the count of the families against its side.
 * The side is the side of the label. For `depends on the mix` and `no verdict`, it is the sign of the stratified mean.
 */
export interface VerdictBreadth {
  /** The count of the families with a sign against the side. A stratified mean of 0 has no side, so this count is 0. */
  readonly against: number;
  /** The count of the families. */
  readonly of: number;
  /** The count of the families with the sign 0. */
  readonly ties: number;
}

/** The result of `verdict`. */
export interface VerdictResult {
  /** The id of the measure. */
  readonly measure: string;
  /** The count of the paired inputs. */
  readonly n: number;
  /** The mean of the family means, with a bootstrap of the seeds inside each family. */
  readonly stratified: VerdictInterval;
  /** The mean of the inputs, with a bootstrap of the inputs. */
  readonly pooled: VerdictInterval;
  /** The stratified paired permutation test. */
  readonly permutation: VerdictPermutation;
  /** The families, in sort order. */
  readonly families: readonly FamilyVerdict[];
  /** The sign test of the families. */
  readonly signTest: VerdictSignTest;
  /** `true` only when the two means have the same sign, the two intervals are clear of 0 and the permutation p is below `level`. */
  readonly agree: boolean;
  /** The label of the verdict, from the side of `b`. */
  readonly label: VerdictLabel;
  /** The scope of the claim: the families of the corpus, not a new kind of input. */
  readonly scope: VerdictScope;
  /** The count of the families against the side of the verdict, of all the families and of the ties. */
  readonly breadth: VerdictBreadth;
  /** The label, the scope and the breadth in one line, for example `better on these families, worse on 2 of 6 (1 tie)`. */
  readonly summary: string;
  /** The inputs without a pair: one side has no record, a skipped record or no value of the measure. */
  readonly dropped: readonly string[];
}

/** One paired input: its key, its family, the two values and the difference in the direction of the measure. */
interface Pair {
  readonly key: string;
  readonly family: string;
  readonly a: number;
  readonly b: number;
  readonly d: number;
}

/** This function gives the mean of the means of the samples of the families. */
function meanOfMeans(lists: readonly (readonly number[])[]): number {
  return mean(lists.map((list) => mean(list)));
}

/** This function gives the interval of a bootstrap, with the mean of the data. */
const intervalOf = (mean: number, i: Interval): VerdictInterval => ({ mean, lo: i.low, hi: i.high });

/**
 * This function gives the largest rounding error of a mean of the differences: `(n + 3) * Number.EPSILON` times the largest absolute value.
 * A decimal value, for example 0.1, is not an exact float. Thus each value, each difference and each step of the sum adds at most one such part.
 */
function floorOf(pairs: readonly Pair[]): number {
  let scale = 0;
  for (const p of pairs) scale = Math.max(scale, Math.abs(p.a), Math.abs(p.b));
  return (pairs.length + 3) * Number.EPSILON * scale;
}

/** This function gives the side of a value: 1 above `floor`, -1 below `-floor`, and 0 inside the rounding error. */
const sideOf = (value: number, floor: number): -1 | 0 | 1 => (value > floor ? 1 : value < -floor ? -1 : 0);

/** This function tells if an interval is clear of 0 on the side `side`. Its nearest end is out of the rounding error `floor`. */
const clearOn = (i: VerdictInterval, side: -1 | 0 | 1, floor: number): boolean => side !== 0 && sideOf(side > 0 ? i.lo : i.hi, floor) === side;

/** This function gives the breadth of a verdict with the side `side`: 1, -1, or 0 for no side. */
function breadthOf(families: readonly FamilyVerdict[], side: number): VerdictBreadth {
  const ties = families.filter((f) => f.sign === 0).length;
  const against = side === 0 ? 0 : families.filter((f) => f.sign === -side).length;
  return { against, of: families.length, ties };
}

/** This function gives the line of a verdict: its label, its scope and its breadth (`docs/VERDICT.md`). */
function summaryOf(label: VerdictLabel, side: number, breadth: VerdictBreadth): string {
  const ties = breadth.ties === 0 ? "" : ` (${breadth.ties} ${breadth.ties === 1 ? "tie" : "ties"})`;
  const word = side > 0 ? "better" : "worse";
  const other = side > 0 ? "worse" : "better";
  const count = breadth.against === 0 ? "none" : String(breadth.against);
  if (label === "better" || label === "worse") return `${label} on these families, ${other} on ${count} of ${breadth.of}${ties}`;
  if (side === 0) return `${label}: the family mean is 0, on ${breadth.of} families${ties}`;
  return `${label}: ${word} on the family mean, ${other} on ${count} of ${breadth.of}${ties}`;
}

/** This function tells if a value is a positive whole number. */
const isCount = (v: number): boolean => Number.isInteger(v) && v > 0;

/** This function gives the test of one side. */
function sideTest<R extends VerdictRecord>(side: VerdictSide<R>): (record: R) => boolean {
  return typeof side === "string" ? (r) => r.strategy === side : side;
}

/** This function pairs the records of `a` and `b` by input and seed, and gives the pairs in the order of family and key. */
function pairsOf<R extends VerdictRecord>(records: Iterable<R>, options: VerdictOptions<R>): { pairs: Pair[]; dropped: string[] } {
  const isA = sideTest(options.a);
  const isB = sideTest(options.b);
  const sides = new Map<string, { a?: R; b?: R }>();
  for (const r of records) {
    const inA = isA(r);
    const inB = isB(r);
    if (inA && inB) throw new RangeError(`verdict: the record of the input "${r.input}" is in the two sides`);
    if (!inA && !inB) continue;
    const key = `${r.input}#${r.seed}`;
    const entry = sides.get(key) ?? {};
    const side = inA ? "a" : "b";
    if (entry[side] !== undefined) throw new RangeError(`verdict: the side ${side} has two records of the input "${r.input}" and the seed ${r.seed}`);
    entry[side] = r;
    sides.set(key, entry);
  }
  const pairs: Pair[] = [];
  const dropped: string[] = [];
  const id = options.measure.id;
  for (const [key, { a, b }] of sides) {
    const va = a?.skipped === undefined ? a?.measures[id] : undefined;
    const vb = b?.skipped === undefined ? b?.measures[id] : undefined;
    if (a === undefined || b === undefined || va === undefined || vb === undefined) {
      dropped.push(key);
      continue;
    }
    if (!Number.isFinite(va) || !Number.isFinite(vb)) throw new RangeError(`verdict: the measure ${id} of the input "${a.input}" is not finite`);
    const family = options.family(a);
    if (options.family(b) !== family) throw new RangeError(`verdict: the two records of the input "${a.input}" have different families`);
    pairs.push({ key, family, a: va, b: vb, d: options.measure.direction === "higher" ? vb - va : va - vb });
  }
  pairs.sort((x, y) => (x.family < y.family ? -1 : x.family > y.family ? 1 : x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
  dropped.sort();
  return { pairs, dropped };
}

/**
 * This function gives the verdict of the candidate `b` against the baseline `a` on one measure, with the family as the unit (`docs/VERDICT.md`).
 *
 * - It pairs the records by input and seed. The difference of a pair is `b - a` for a measure where more is better, else `a - b`.
 * - `stratified` is the mean of the family means. Its bootstrap draws the seeds inside each family. `pooled` is the mean of the inputs.
 * - The permutation test changes the sign of each difference inside its family. Its statistic is the mean of the family means.
 * - The label is `better` or `worse` only when `agree` is `true`. Opposite signs of the two means give `depends on the mix`.
 * - A mean inside the rounding error of its sum has the sign 0. Thus the label does not change with the unit of the measure.
 * - `scope`, `breadth` and `summary` tell that the claim is about these families, and how many families are against it.
 *
 * It throws a `RangeError` for a missing `tie` or `level`, and for no pair. Two records of one side and input, or a value that is not finite, also cause a `RangeError`.
 */
export function verdict<R extends VerdictRecord>(records: Iterable<R>, options: VerdictOptions<R>): VerdictResult {
  const { tie, level, measure } = options;
  if (options.by !== "family") throw new RangeError(`verdict: the unit is "family", not "${String(options.by)}"`);
  if (tie === undefined || (typeof tie === "number" ? !(tie >= 0) : !(tie.rel >= 0))) throw new RangeError("verdict: tie is a required number of 0 or more, or { rel } of 0 or more");
  if (level === undefined || !(level > 0 && level < 1)) throw new RangeError("verdict: level is a required number between 0 and 1");
  const runs = options.runs ?? VERDICT_RUNS;
  const draws = options.draws ?? VERDICT_DRAWS;
  const seed = options.seed ?? VERDICT_SEED;
  const exactMax = options.exactMax ?? VERDICT_EXACT_MAX;
  if (!isCount(runs) || !isCount(draws)) throw new RangeError("verdict: runs and draws are whole numbers above 0");
  if (!Number.isInteger(exactMax) || exactMax < 0 || exactMax > VERDICT_EXACT_CAP) throw new RangeError(`verdict: exactMax is a whole number from 0 to ${VERDICT_EXACT_CAP}`);

  const { pairs, dropped } = pairsOf(records, options);
  const n = pairs.length;
  if (n === 0) throw new RangeError(`verdict: the records give no pair of the measure ${measure.id}`);

  const groups = new Map<string, Pair[]>();
  for (const p of pairs) groups.set(p.family, [...(groups.get(p.family) ?? []), p]);
  const lists = [...groups.values()];
  const spec = { direction: measure.direction, minEffect: tie };
  const families: FamilyVerdict[] = lists.map((list) => {
    const verdictOf = compareMeasure(mean(list.map((p) => p.b)), mean(list.map((p) => p.a)), spec);
    return { family: list[0]!.family, n: list.length, mean: mean(list.map((p) => p.d)), sign: verdictOf === "better" ? 1 : verdictOf === "worse" ? -1 : 0 };
  });

  // The bootstraps of `@mark1russell7/rigor-statistics`. The stream of a step is `random(deriveSeed(seed, step))`, which is `stepRandom(seed, step)`.
  // `bootstrapStrata` draws the seeds of each family with replacement, in the order of the families. `bootstrap` draws all the inputs.
  const ends: readonly [number, number] = [level / 2, 1 - level / 2];
  const diffs = lists.map((list) => list.map((p) => p.d));
  const stratMean = mean(families.map((f) => f.mean));
  const stratified = intervalOf(stratMean, bootstrapStrata(diffs, meanOfMeans, { runs, ends, seed: deriveSeed(seed, "verdict.stratified") }));
  const pooledMean = mean(pairs.map((p) => p.d));
  const pooled = intervalOf(pooledMean, bootstrap(diffs.flat(), mean, { runs, ends, seed: deriveSeed(seed, "verdict.pooled") }));

  // The statistic is a weighted sum: the weight of an input is 1 / (the count of families × the count of its family).
  // `signFlipTest` enumerates the sign sets up to `exactMax` terms. Above it, a drawn p counts the observed sign set as one draw.
  const terms = lists.flatMap((list) => list.map((p) => p.d / (lists.length * list.length)));
  const flips = signFlipTest(terms, { exactMax, runs: draws, seed: deriveSeed(seed, "verdict.permutation") });
  const permutation: VerdictPermutation = { p: flips.p, exact: flips.exact, draws: flips.runs, seed };

  const wins = families.filter((f) => f.sign === 1).length;
  const losses = families.filter((f) => f.sign === -1).length;
  const signs: VerdictSignTest = { wins, losses, ties: families.length - wins - losses, p: signTest(wins, losses, 2) };

  const floor = floorOf(pairs);
  const sign = sideOf(stratified.mean, floor);
  const pooledSign = sideOf(pooled.mean, floor);
  const agree = sign !== 0 && sign === pooledSign && clearOn(stratified, sign, floor) && clearOn(pooled, sign, floor) && permutation.p < level;
  const label: VerdictLabel = agree ? (sign > 0 ? "better" : "worse") : sign * pooledSign < 0 ? "depends on the mix" : "no verdict";
  const breadth = breadthOf(families, sign);
  const summary = summaryOf(label, sign, breadth);
  return { measure: measure.id, n, stratified, pooled, permutation, families, signTest: signs, agree, label, scope: "these families", breadth, summary, dropped };
}
