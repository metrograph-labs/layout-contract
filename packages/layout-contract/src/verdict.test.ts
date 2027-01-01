import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { mulberry32, stepRandom, type VerdictOptions, type VerdictRecord } from "./index.ts";
import { verdict, VERDICT_EXACT_MAX } from "./verdict.ts";

// The verdict over families (VERDICT, SCREEN-WEIGHT step 1). All data is made up.

const M = "x.cost";

/** The records of a made-up screen: for each family, the differences of its seeds. The baseline has the value 10. */
function recordsOf(families: Record<string, readonly number[]>, direction: "lower" | "higher" = "lower"): VerdictRecord[] {
  const out: VerdictRecord[] = [];
  for (const [family, ds] of Object.entries(families)) {
    ds.forEach((d, seed) => {
      const input = `set/${family}/s${seed}`;
      out.push({ strategy: "base", input, seed, measures: { [M]: 10 } });
      out.push({ strategy: "cand", input, seed, measures: { [M]: direction === "lower" ? 10 - d : 10 + d } });
    });
  }
  return out;
}

const familyOfRecord = (r: VerdictRecord): string => r.input.split("/")[1]!;

const options = (extra: Partial<VerdictOptions> = {}): VerdictOptions => ({
  by: "family",
  family: familyOfRecord,
  measure: { id: M, direction: "lower" },
  a: "base",
  b: "cand",
  tie: 0,
  level: 0.05,
  runs: 2000,
  ...extra,
});

describe("verdict: hand-computed cases with 2 families of 3 seeds", () => {
  it("gives p = 2/64 when each difference has the same sign", () => {
    // X = [1, 2, 3] and Y = [1, 1, 1]. Only the sign sets "all +" and "all -" reach the observed |T|.
    const v = verdict(recordsOf({ X: [1, 2, 3], Y: [1, 1, 1] }), options());
    expect(v.n).toBe(6);
    expect(v.stratified.mean).toBeCloseTo(1.5, 12);
    expect(v.pooled.mean).toBeCloseTo(1.5, 12);
    expect(v.permutation).toEqual({ p: 2 / 64, exact: true, draws: 64, seed: 1 });
    expect(v.families).toEqual([
      { family: "X", n: 3, mean: 2, sign: 1 },
      { family: "Y", n: 3, mean: 1, sign: 1 },
    ]);
    // 2 wins of 2: the two-sided p is 2 × (1/2)^2.
    expect(v.signTest).toEqual({ wins: 2, losses: 0, ties: 0, p: 0.5 });
    // Each stratified sample is from (1 + 1) / 2 to (3 + 1) / 2.
    expect(v.stratified.lo).toBeGreaterThanOrEqual(1);
    expect(v.stratified.hi).toBeLessThanOrEqual(2);
    expect(v.agree).toBe(true);
    expect(v.label).toBe("better");
  });

  it("gives p = 14/64 for the differences [1, 1, 1] and [1, 1, -1]", () => {
    // The sum of six terms of ±1 is 6 - 2k. |6 - 2k| >= 4 for k in {0, 1, 5, 6}: 1 + 6 + 6 + 1 = 14 sign sets.
    const v = verdict(recordsOf({ X: [1, 1, 1], Y: [1, 1, -1] }), options());
    expect(v.permutation.p).toBe(14 / 64);
    expect(v.stratified.mean).toBeCloseTo(2 / 3, 12);
    expect(v.pooled.mean).toBeCloseTo(2 / 3, 12);
    expect(v.families.map((f) => f.sign)).toEqual([1, 1]);
    expect(v.agree).toBe(false);
    expect(v.label).toBe("no verdict");
  });

  it("reads the direction of the measure", () => {
    const lower = verdict(recordsOf({ X: [1, 2, 3], Y: [1, 1, 1] }, "lower"), options());
    const higher = verdict(recordsOf({ X: [1, 2, 3], Y: [1, 1, 1] }, "higher"), options({ measure: { id: M, direction: "higher" } }));
    expect(higher.stratified).toEqual(lower.stratified);
    expect(higher.label).toBe("better");
    const swapped = verdict(recordsOf({ X: [1, 2, 3], Y: [1, 1, 1] }), options({ a: "cand", b: "base" }));
    expect(swapped.stratified.mean).toBeCloseTo(-1.5, 12);
    expect(swapped.label).toBe("worse");
  });

  it("makes a family a tie when its mean change is at most tie", () => {
    const v = verdict(recordsOf({ X: [1, 2, 3], Y: [0.1, 0.2, 0] }), options({ tie: 0.5 }));
    expect(v.families.map((f) => f.sign)).toEqual([1, 0]);
    expect(v.signTest).toEqual({ wins: 1, losses: 0, ties: 1, p: 1 });
  });
});

describe("verdict: the permutation test", () => {
  // 4 families of 4 seeds, with made-up differences.
  const r = mulberry32(7);
  const sixteen: Record<string, number[]> = {};
  for (const f of ["A", "B", "C", "D"]) sixteen[f] = [0, 1, 2, 3].map(() => Math.round((r() - 0.35) * 1000) / 1000);

  it("gives an exact p and a drawn p that differ by less than 0.01 with 16 inputs and 20 000 draws", () => {
    const exact = verdict(recordsOf(sixteen), options());
    const drawn = verdict(recordsOf(sixteen), options({ exactMax: 0, draws: 20000 }));
    expect(exact.n).toBe(VERDICT_EXACT_MAX);
    expect(exact.permutation.exact).toBe(true);
    expect(exact.permutation.draws).toBe(65536);
    expect(drawn.permutation.exact).toBe(false);
    expect(drawn.permutation.draws).toBe(20000);
    expect(exact.permutation.p).toBeGreaterThan(0.01);
    expect(exact.permutation.p).toBeLessThan(0.99);
    expect(Math.abs(exact.permutation.p - drawn.permutation.p)).toBeLessThan(0.01);
  });

  it("uses draws above VERDICT_EXACT_MAX inputs", () => {
    const v = verdict(recordsOf({ A: [1, 2, 3, 4, 5, 6], B: [1, 2, 3, 4, 5, 6], C: [1, 2, 3, 4, 5] }), options({ draws: 500 }));
    expect(v.n).toBe(17);
    expect(v.permutation).toEqual({ p: 1 / 501, exact: false, draws: 500, seed: 1 });
    expect(v.label).toBe("better");
  });
});

describe("verdict: the bootstrap", () => {
  const data = { X: [0.4, -0.2, 1.1, 0.3], Y: [0.9, 0.1, -0.5], Z: [0.2, 0.25, 0.3, -0.1, 0.6] };

  it("gives the same intervals and p from the same seed", () => {
    const one = verdict(recordsOf(data), options({ seed: 42 }));
    const two = verdict([...recordsOf(data)].reverse(), options({ seed: 42 }));
    expect(two).toEqual(one);
  });

  it("gives other intervals from another seed", () => {
    const one = verdict(recordsOf(data), options({ seed: 42 }));
    const two = verdict(recordsOf(data), options({ seed: 43 }));
    expect(two.stratified.mean).toBe(one.stratified.mean);
    expect([two.stratified.lo, two.stratified.hi]).not.toEqual([one.stratified.lo, one.stratified.hi]);
  });
});

describe("verdict: the weight of a family", () => {
  it("does not let a large family carry the stratified mean", () => {
    // X has 30 inputs of +1. Y and Z have 3 inputs of -1 each.
    const big = (k: number): Record<string, number[]> => ({ X: Array.from({ length: k }, () => 1), Y: [-1, -1, -1], Z: [-1, -1, -1] });
    const v = verdict(recordsOf(big(30)), options());
    expect(v.stratified.mean).toBeCloseTo(-1 / 3, 12);
    expect(v.pooled.mean).toBeCloseTo(24 / 36, 12);
    expect(verdict(recordsOf(big(300)), options({ runs: 200 })).stratified.mean).toBeCloseTo(-1 / 3, 12);
    expect(v.signTest).toEqual({ wins: 1, losses: 2, ties: 0, p: 1 });
    expect(v.agree).toBe(false);
    expect(v.label).toBe("depends on the mix");
  });
});

describe("verdict: the arguments and the pairs", () => {
  it("refuses a missing tie or level", () => {
    const records = recordsOf({ X: [1, 2, 3] });
    const { tie: _tie, ...noTie } = options();
    const { level: _level, ...noLevel } = options();
    expect(() => verdict(records, noTie as VerdictOptions)).toThrow(/tie is a required/);
    expect(() => verdict(records, noLevel as VerdictOptions)).toThrow(/level is a required/);
    expect(() => verdict(records, options({ level: 1 }))).toThrow(RangeError);
    expect(() => verdict(records, options({ tie: -1 }))).toThrow(RangeError);
  });

  it("drops an input without a pair, a skipped record and a missing measure", () => {
    const records = recordsOf({ X: [1, 2, 3, 4], Y: [1, 1, 1] });
    records.push({ strategy: "base", input: "set/X/s9", seed: 9, measures: { [M]: 1 } });
    const at = records.findIndex((r) => r.strategy === "cand" && r.input === "set/X/s3");
    records[at] = { ...records[at]!, skipped: "too large", measures: {} };
    const k = records.findIndex((r) => r.strategy === "cand" && r.input === "set/Y/s2");
    records[k] = { ...records[k]!, measures: {} };
    const v = verdict(records, options());
    expect(v.n).toBe(5);
    expect(v.dropped).toEqual(["set/X/s3#3", "set/X/s9#9", "set/Y/s2#2"]);
  });

  it("refuses two records of one side for one input, and a value that is not finite", () => {
    const records = recordsOf({ X: [1, 2, 3] });
    expect(() => verdict([...records, records[0]!], options())).toThrow(/two records/);
    const bad = [...records, { strategy: "base", input: "set/X/s7", seed: 7, measures: { [M]: Infinity } }, { strategy: "cand", input: "set/X/s7", seed: 7, measures: { [M]: 1 } }];
    expect(() => verdict(bad, options())).toThrow(/not finite/);
    expect(() => verdict([], options())).toThrow(/no pair/);
  });

  it("accepts a test as a side", () => {
    const v = verdict(recordsOf({ X: [1, 2, 3], Y: [1, 1, 1] }), options({ a: (r) => r.strategy === "base", b: (r) => r.strategy === "cand" }));
    expect(v.permutation.p).toBe(2 / 64);
  });
});

describe("verdict: the scope and the breadth (SCREEN-WEIGHT step 2)", () => {
  it("counts the losses of a better verdict with 3 wins, 2 losses and 1 tie", () => {
    // Three large wins, two small losses and one tie. The verdict holds, but 2 of 6 families are against it.
    const v = verdict(
      recordsOf({ A: [2, 2.1, 1.9], B: [2, 2.1, 1.9], C: [2, 2.1, 1.9], D: [-0.3, -0.2, -0.25], E: [-0.3, -0.2, -0.25], F: [0, 0, 0] }),
      options(),
    );
    expect(v.signTest).toMatchObject({ wins: 3, losses: 2, ties: 1 });
    expect(v.label).toBe("better");
    expect(v.scope).toBe("these families");
    expect(v.breadth).toEqual({ against: 2, of: 6, ties: 1 });
    expect(v.summary).toBe("better on these families, worse on 2 of 6 (1 tie)");
  });

  it("gives none for a verdict with no family against it", () => {
    const better = verdict(recordsOf({ X: [1, 2, 3], Y: [1, 1, 1] }), options());
    expect(better.breadth).toEqual({ against: 0, of: 2, ties: 0 });
    expect(better.summary).toBe("better on these families, worse on none of 2");
    const worse = verdict(recordsOf({ X: [1, 2, 3], Y: [1, 1, 1] }), options({ a: "cand", b: "base" }));
    expect(worse.label).toBe("worse");
    expect(worse.breadth).toEqual({ against: 0, of: 2, ties: 0 });
    expect(worse.summary).toBe("worse on these families, better on none of 2");
  });

  it("counts against the sign of the stratified mean for depends on the mix", () => {
    // X has 30 inputs of +1. Y and Z have 3 inputs of -1 each. The stratified mean is -1/3.
    const v = verdict(recordsOf({ X: Array.from({ length: 30 }, () => 1), Y: [-1, -1, -1], Z: [-1, -1, -1] }), options());
    expect(v.label).toBe("depends on the mix");
    expect(v.scope).toBe("these families");
    expect(v.breadth).toEqual({ against: 1, of: 3, ties: 0 });
    expect(v.summary).toBe("depends on the mix: worse on the family mean, better on 1 of 3");
  });

  it("counts against the sign of the stratified mean for no verdict", () => {
    // The stratified mean is 1/9, but the permutation p is not below the level. Z is against it.
    const v = verdict(recordsOf({ X: [1, 1, 1], Y: [1, 1, -1], Z: [-1, -1, -1] }), options());
    expect(v.label).toBe("no verdict");
    expect(v.breadth).toEqual({ against: 1, of: 3, ties: 0 });
    expect(v.summary).toBe("no verdict: better on the family mean, worse on 1 of 3");
    const tied = verdict(recordsOf({ X: [1, 1, 1], Y: [0.1, 0.2, 0] }), options({ tie: 0.5, level: 0.01 }));
    expect(tied.label).toBe("no verdict");
    expect(tied.summary).toBe("no verdict: better on the family mean, worse on none of 2 (1 tie)");
  });

  it("gives no side when the stratified mean is exactly 0", () => {
    const v = verdict(recordsOf({ X: [1, 1, 1], Y: [-1, -1, -1], Z: [0, 0, 0] }), options());
    expect(v.stratified.mean).toBe(0);
    expect(v.label).toBe("no verdict");
    expect(v.breadth).toEqual({ against: 0, of: 3, ties: 1 });
    expect(v.summary).toBe("no verdict: the family mean is 0, on 3 families (1 tie)");
  });
});

describe("verdict: the functions of rigor-statistics give the numbers of the earlier loops (L149)", () => {
  // The loops of verdict before L149, as the test oracle: the bootstraps, the sign flips and their streams.
  function earlier(lists: readonly (readonly number[])[], runs: number, draws: number, seed: number, level: number, exactMax: number) {
    const quantileOf = (v: readonly number[], q: number): number => {
      const at = (v.length - 1) * q;
      const lo = Math.floor(at);
      return v[lo]! + (v[Math.ceil(at)]! - v[lo]!) * (at - lo);
    };
    const ends = (samples: number[]): [number, number] => {
      samples.sort((x, y) => x - y);
      return [quantileOf(samples, level / 2), quantileOf(samples, 1 - level / 2)];
    };
    const rs = stepRandom(seed, "verdict.stratified");
    const strat: number[] = [];
    for (let run = 0; run < runs; run++) {
      let sum = 0;
      for (const list of lists) {
        let t = 0;
        for (let j = 0; j < list.length; j++) t += list[Math.floor(rs() * list.length)]!;
        sum += t / list.length;
      }
      strat.push(sum / lists.length);
    }
    const all = lists.flat();
    const n = all.length;
    const rp = stepRandom(seed, "verdict.pooled");
    const pooled: number[] = [];
    for (let run = 0; run < runs; run++) {
      let t = 0;
      for (let j = 0; j < n; j++) t += all[Math.floor(rp() * n)]!;
      pooled.push(t / n);
    }
    const terms = lists.flatMap((list) => list.map((d) => d / (lists.length * list.length)));
    const observed = Math.abs(terms.reduce((x, t) => x + t, 0));
    const slack = 1e-12 * terms.reduce((x, t) => x + Math.abs(t), 0);
    const exact = n <= exactMax;
    const total = exact ? 2 ** n : draws;
    const rf = stepRandom(seed, "verdict.permutation");
    let hits = 0;
    for (let k = 0; k < total; k++) {
      let t = 0;
      for (let i = 0; i < n; i++) t += (exact ? k & (1 << i) : rf() < 0.5) ? -terms[i]! : terms[i]!;
      if (Math.abs(t) >= observed - slack) hits++;
    }
    return { stratified: ends(strat), pooled: ends(pooled), permutation: { p: exact ? hits / total : (hits + 1) / (total + 1), exact, draws: total, seed } };
  }

  it("gives the same text of the intervals and of the permutation for 24 made-up screens, exact and drawn", () => {
    const r = mulberry32(149);
    let drawn = 0;
    for (let k = 0; k < 24; k++) {
      const count = 1 + Math.floor(r() * 4);
      const data: Record<string, number[]> = {};
      for (let f = 0; f < count; f++) data[`F${f}`] = Array.from({ length: 1 + Math.floor(r() * 7) }, () => Math.round((r() - 0.4) * 1000) / 1000);
      const seed = 1 + Math.floor(r() * 1000);
      const lists = Object.keys(data)
        .sort()
        // A difference of verdict is the baseline minus the candidate, as the records give it: 10 - (10 - d).
        .map((f) => data[f]!.map((d) => 10 - (10 - d)));
      const v = verdict(recordsOf(data), options({ runs: 300, draws: 400, seed, exactMax: 12 }));
      const want = earlier(lists, 300, 400, seed, 0.05, 12);
      const got = { stratified: [v.stratified.lo, v.stratified.hi], pooled: [v.pooled.lo, v.pooled.hi], permutation: v.permutation };
      expect(JSON.stringify(got), JSON.stringify(data)).toBe(JSON.stringify(want));
      if (!v.permutation.exact) drawn++;
    }
    // The screens test the two kinds of the permutation test.
    expect(drawn).toBeGreaterThan(0);
    expect(drawn).toBeLessThan(24);
  });
});

describe("verdict: the signs of the two means", () => {
  /** The records of a screen from its differences in grid steps. One side of each pair has the value 0, and the other side has the size of the difference over `scale`. */
  const screen = (families: Record<string, readonly number[]>, scale: number): VerdictRecord[] =>
    Object.entries(families).flatMap(([family, steps]) =>
      steps.flatMap((d, seed) => {
        const input = `set/${family}/s${seed}`;
        return [
          { strategy: "base", input, seed, measures: { [M]: Math.max(d, 0) / scale } },
          { strategy: "cand", input, seed, measures: { [M]: Math.max(-d, 0) / scale } },
        ];
      }),
    );

  it("gives no verdict when the pooled mean is 0 only without the rounding of its sum", () => {
    // 0.1 + 0.2 - 0.3 is 5.6e-17 in floats, and the stratified mean is -0.075.
    const v = verdict(screen({ A: [100, 200], B: [-300] }, 1000), options());
    expect(v.stratified.mean).toBeCloseTo(-0.075, 12);
    expect(Math.abs(v.pooled.mean)).toBeLessThan(1e-15);
    expect(v.label).toBe("no verdict");
    expect(verdict(screen({ A: [100, 200], B: [-300] }, 1), options()).label).toBe("no verdict");
  });

  it("gives no side to a stratified mean that is 0 only without the rounding of its sum", () => {
    const v = verdict(screen({ A: [100], B: [200], C: [-300], D: [100, 100, -100, -100] }, 1000), options());
    expect(v.breadth.against).toBe(0);
    expect(v.summary).toContain("the family mean is 0");
  });

  it("keeps the sign of a mean of one grid step at a large value", () => {
    const records = recordsOf({ X: [0.001], Y: [0.001] }).map((r) => ({ ...r, measures: { [M]: r.measures[M]! + 1e9 } }));
    const v = verdict(records, options());
    expect(v.summary).toContain("better on the family mean");
  });
});

describe("verdict: the laws for each screen", () => {
  /** One pair of a screen: the values of the two sides in grid steps, from 0 to 2 units. */
  const pair = fc.record({ a: fc.integer({ min: 0, max: 2000 }), b: fc.integer({ min: 0, max: 2000 }) });
  /** A screen of 1 to 4 families with 1 to 5 seeds. A part of the screens has equal and opposite differences, so a mean can be 0. */
  const free = fc.array(fc.array(pair, { minLength: 1, maxLength: 5 }), { minLength: 1, maxLength: 4 });
  const balanced = free.map((screen) => [...screen, ...screen.map((list) => list.map((p) => ({ a: p.b, b: p.a })))]);
  const screens = fc.oneof(free, balanced);
  type Screen = readonly (readonly { readonly a: number; readonly b: number }[])[];
  const recordsAt = (screen: Screen, scale: number): VerdictRecord[] =>
    screen.flatMap((list, f) =>
      list.flatMap((p, seed) => [
        { strategy: "base", input: `set/F${f}/s${seed}`, seed, measures: { [M]: p.a / scale } },
        { strategy: "cand", input: `set/F${f}/s${seed}`, seed, measures: { [M]: p.b / scale } },
      ]),
    );
  const small = options({ runs: 60, draws: 60, exactMax: 6 });
  const mirror = { better: "worse", worse: "better", "depends on the mix": "depends on the mix", "no verdict": "no verdict" } as const;

  it("gives the negative of each mean and the mirror of the label after a swap of the sides", async () => {
    await fc.assert(
      fc.property(screens, (screen) => {
        const records = recordsAt(screen, 1000);
        const v = verdict(records, small);
        const w = verdict(records, { ...small, a: "cand", b: "base" });
        expect(w.label).toBe(mirror[v.label]);
        expect(w.agree).toBe(v.agree);
        expect(w.permutation).toEqual(v.permutation);
        expect(w.breadth).toEqual(v.breadth);
        expect(w.signTest).toEqual({ ...v.signTest, wins: v.signTest.losses, losses: v.signTest.wins });
        for (const key of ["stratified", "pooled"] as const) {
          expect(w[key].mean).toBeCloseTo(-v[key].mean, 12);
          expect(w[key].lo).toBeCloseTo(-v[key].hi, 12);
          expect(w[key].hi).toBeCloseTo(-v[key].lo, 12);
        }
        w.families.forEach((f, i) => expect(f.sign + v.families[i]!.sign).toBe(0));
      }),
    );
  });

  it("gives the same result for each order of the records", async () => {
    const shuffled = screens.chain((screen) => {
      const records = recordsAt(screen, 1000);
      return fc.record({ records: fc.constant(records), order: fc.shuffledSubarray(records, { minLength: records.length, maxLength: records.length }) });
    });
    await fc.assert(
      fc.property(shuffled, ({ records, order }) => {
        expect(verdict(order, small)).toEqual(verdict(records, small));
      }),
    );
  });

  // The family signs are not in this law: `compareMeasure` puts each family mean on the grid of `RECORD_EPS`, so a part of a step can be a tie in units only.
  it("gives the same label for whole grid steps and for the same values in units", async () => {
    await fc.assert(
      fc.property(screens, (screen) => {
        const steps = verdict(recordsAt(screen, 1), { ...small, tie: 1 });
        const units = verdict(recordsAt(screen, 1000), { ...small, tie: 0.001 });
        expect(units.label).toBe(steps.label);
        expect(units.agree).toBe(steps.agree);
      }),
    );
  });
});
