// The test and the interval of the best of many configs against one reference (`docs/SWEEP.md`, "The rule of a win region").
// The best config of many is a little lucky, because the same specs choose it and measure it. So the two statistics read the maximum over all configs in each draw.
import { random } from "@mark1russell7/rigor-generators";
import { mean, quantileSorted, sd } from "@mark1russell7/rigor-statistics";

/** The read of the best of many configs against a reference. */
export interface BestOfMany {
  /** The place of the config with the largest mean difference. The first place wins a tie. */
  readonly index: number;
  /** The mean difference of this config, with its interval. The interval holds for all configs together at `level`, so the choice does not break it. */
  readonly estimate: number;
  readonly low: number;
  readonly high: number;
  /** The one-sided p of the claim "this config is better than the reference". It is corrected for the choice of the config. */
  readonly p: number;
}

/** The options of `bestOfMany`. */
export interface BestOfManyOptions {
  /** The level of the interval. The default is 0.95. */
  readonly level?: number;
  /** The count of the draws of each statistic. The default is 20 000. When there are no more sign sets than this, the test reads each set. */
  readonly runs?: number;
  /** The default is 1. */
  readonly seed?: number;
}

/**
 * This function tests the best of many configs against one reference. Each item of `differences` has the differences of one config, with one value for each spec.
 * - The test flips the sign of all differences of a spec together, so the relation of the configs stays. Each sign set gives the largest standardized mean of all configs. The p is the share of the sets where it is at or above the standardized mean of the chosen config.
 *   The p is thus of the same config as the estimate. Another config with a smaller mean and less spread does not lend it its evidence.
 * - The interval is `estimate ± q * se`. The value `q` is the quantile of the largest standardized distance of a bootstrap mean from its mean, over all configs.
 * A config with no difference on each spec does not count. When no config counts, the p is 1 and the interval is 0 to 0.
 */
export function bestOfMany(differences: readonly (readonly number[])[], options: BestOfManyOptions = {}): BestOfMany {
  const level = options.level ?? 0.95;
  const runs = options.runs ?? 20_000;
  const n = differences[0]?.length ?? 0;
  if (n < 2) throw new RangeError(`bestOfMany: a read needs 2 specs or more, not ${n}.`);
  const means = differences.map((d) => mean(d));
  let index = 0;
  for (let c = 1; c < means.length; c++) if (means[c]! > means[index]!) index = c;
  const used = differences.flatMap((d, c) => (d.some((v) => v !== 0) ? [c] : []));
  const estimate = means[index]!;
  if (used.length === 0) return { index, estimate: 0, low: 0, high: 0, p: 1 };

  // The largest weighted sum of a draw over the configs. The rows of a table are the specs, so the inner loop reads the memory in its order.
  const k = used.length;
  const sums = new Float64Array(k);
  const largest = (table: Float64Array, weights: ArrayLike<number>, absolute: boolean): number => {
    sums.fill(0);
    for (let s = 0; s < n; s++) {
      const w = weights[s]!;
      if (w === 0) continue;
      const at = s * k;
      for (let c = 0; c < k; c++) sums[c]! += w * table[at + c]!;
    }
    let top = -Infinity;
    for (let c = 0; c < k; c++) {
      const v = absolute ? Math.abs(sums[c]!) : sums[c]!;
      if (v > top) top = v;
    }
    return top;
  };
  const tableOf = (value: (c: number, s: number) => number): Float64Array => Float64Array.from({ length: n * k }, (_, i) => value(used[i % k]!, Math.floor(i / k)));

  // The sum of the squares of a config does not change with the signs. So the order of the t values is the order of sum(d) / sqrt(sum(d²)).
  const norms = differences.map((d) => Math.sqrt(d.reduce((s, v) => s + v * v, 0)));
  const signed = tableOf((c, s) => differences[c]![s]! / norms[c]!);
  const signs = new Float64Array(n).fill(1);
  // The chosen config can have no difference at all, when each other config is worse. Its standardized mean is then 0.
  const observed = norms[index]! > 0 ? differences[index]!.reduce((s, v) => s + v / norms[index]!, 0) : 0;
  const exact = 2 ** n <= runs;
  const count = exact ? 2 ** n : runs;
  const rng = random(options.seed ?? 1);
  let extreme = 0;
  for (let r = 0; r < count; r++) {
    for (let s = 0; s < n; s++) signs[s] = (exact ? (r >> s) & 1 : rng.below(2)) === 1 ? 1 : -1;
    if (largest(signed, signs, false) >= observed - 1e-12) extreme++;
  }
  const p = exact ? extreme / count : (extreme + 1) / (count + 1);

  // A config with one equal difference on each spec has no spread, so its interval has no width.
  const errors = differences.map((d) => sd(d) / Math.sqrt(n));
  const spread = tableOf((c, s) => (errors[c]! > 1e-12 ? (differences[c]![s]! - means[c]!) / (errors[c]! * n) : 0));
  const counts = new Uint16Array(n);
  const tops = new Float64Array(runs);
  for (let r = 0; r < runs; r++) {
    counts.fill(0);
    for (let s = 0; s < n; s++) counts[rng.below(n)]! += 1;
    tops[r] = largest(spread, counts, true);
  }
  const half = quantileSorted([...tops.sort()], level) * errors[index]!;
  return { index, estimate, low: estimate - half, high: estimate + half, p };
}
