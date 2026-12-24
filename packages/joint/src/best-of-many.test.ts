import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { bestOfMany } from "./best-of-many.ts";

/** This function gives the differences of configs from one reference config, with a mean gain for each config and noise on each spec. */
function draws(seed: number, configs: number, specs: number, gain: (config: number) => number = () => 0): number[][] {
  const rng = random(seed);
  const reference = Array.from({ length: specs }, () => rng.normal(0, 0.1));
  return Array.from({ length: configs }, (_, c) => reference.map((r) => gain(c) + rng.normal(0, 0.1) - r));
}

describe("bestOfMany", () => {
  it("gives the exact p of one config: the share of the sign sets", () => {
    // Of the 2^4 sign sets, only the observed one has a sum of 4 or more.
    expect(bestOfMany([[1, 1, 1, 1]], { runs: 100 })).toMatchObject({ index: 0, estimate: 1, low: 1, high: 1, p: 1 / 16 });
    // The sum is 5. The sum is 5 or more in 3 sets: 7 with no minus, and 5 with a minus on one of the two values of size 1.
    expect(bestOfMany([[1, 2, 3, -1]], { runs: 100 }).p).toBe(3 / 16);
  });

  it("gives the p of the chosen config, and not of a config with a smaller mean and less spread", () => {
    // The first config has the largest mean and much noise. The second config has a small gain on each spec.
    const noisy = Array.from({ length: 12 }, (_, s) => 0.02 + (s % 2 === 0 ? 0.3 : -0.3));
    const steady = Array.from({ length: 12 }, () => 0.01);
    const read = bestOfMany([noisy, steady], { runs: 4096 });
    expect(read).toMatchObject({ index: 0, estimate: expect.closeTo(0.02) });
    expect(read.low).toBeLessThan(0);
    expect(read.p).toBeGreaterThan(0.3);
    // The steady config alone has the smallest p of 12 specs.
    expect(bestOfMany([steady], { runs: 4096 }).p).toBe(2 ** -12);
    // A chosen config with no difference is no gain, when each other config is worse.
    const zero = bestOfMany([steady.map(() => 0), steady.map((v) => -v)], { runs: 4096 });
    expect(zero).toMatchObject({ index: 0, estimate: 0, low: 0, high: 0 });
    expect(zero.p).toBeGreaterThan(0.4);
  });

  it("gives a larger p when the same gain is the best of more configs", () => {
    const one = draws(5, 1, 24, () => 0.08);
    const many = [...one, ...draws(6, 80, 24).map((d) => d.map((v) => v - 0.001))];
    const alone = bestOfMany(one, { runs: 4000 });
    const chosen = bestOfMany(many, { runs: 4000 });
    expect(chosen.p).toBeGreaterThan(2 * alone.p);
    expect(chosen.high - chosen.low).toBeGreaterThan(alone.high - alone.low);
  });

  it("keeps the rate of the false claims and the coverage under noise, for a choice from 60 configs", () => {
    const rounds = 100;
    let claims = 0;
    let covered = 0;
    let naive = 0;
    for (let seed = 1; seed <= rounds; seed++) {
      const differences = draws(seed, 60, 16);
      const read = bestOfMany(differences, { runs: 1000, seed });
      if (read.p < 0.05) claims++;
      if (read.low <= 0 && read.high >= 0) covered++;
      if (bestOfMany([differences[read.index]!], { runs: 1000, seed }).p < 0.05) naive++;
    }
    expect(claims).toBeLessThanOrEqual(11);
    expect(covered).toBeGreaterThanOrEqual(88);
    // The same test on the chosen config alone calls much of the noise a gain.
    expect(naive).toBeGreaterThan(30);
  });

  it("finds a real gain, gives a tie for no difference, and refuses one spec", () => {
    const read = bestOfMany(draws(3, 60, 24, (c) => (c === 7 ? 0.3 : 0)), { runs: 4000 });
    expect(read.index).toBe(7);
    expect(read.p).toBeLessThan(0.001);
    expect(read.low).toBeGreaterThan(0);
    expect(bestOfMany([[0, 0], [0, 0]])).toEqual({ index: 0, estimate: 0, low: 0, high: 0, p: 1 });
    expect(() => bestOfMany([[1]])).toThrow(RangeError);
    expect(() => bestOfMany([])).toThrow(RangeError);
  });
});
