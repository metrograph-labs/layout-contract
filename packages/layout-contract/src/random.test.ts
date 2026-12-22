import { deriveSeed, mulberry32 as homeMulberry32, random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { fnv1a32, mulberry32, randomInt, stepRandom } from "./random.ts";

const draw = (r: () => number, n: number): number[] => Array.from({ length: n }, () => r());

describe("stepRandom", () => {
  it("is the stream of the seed that `deriveSeed` of the home gives, for each seed and step", () => {
    for (const seed of [0, 1, 7, -3, 2 ** 32 + 5, 12.5]) {
      for (const step of ["edges", "ports", "boxes", "verdict.pooled", ""]) {
        expect(draw(stepRandom(seed, step), 5), `${seed}:${step}`).toEqual(draw(homeMulberry32(deriveSeed(seed, step)), 5));
        // The rule of the seed is the hash of the text `<seed>:<step>`, as before the move to the home.
        expect(draw(stepRandom(seed, step), 5), `${seed}:${step}`).toEqual(draw(mulberry32(fnv1a32(`${seed}:${step}`)), 5));
      }
    }
  });

  it("is the fork of the generator of the home for a seed of 32 bits", () => {
    const fork = random(9).fork("edges");
    expect(draw(stepRandom(9, "edges"), 5)).toEqual(draw(() => fork.next(), 5));
  });

  it("keeps the pinned stream of the step `edges` of the seed 1", () => {
    const r = stepRandom(1, "edges");
    expect([r(), r(), r()].map((v) => Math.floor(v * 2 ** 32))).toEqual([3115590279, 1768759722, 654251102]);
  });
});

describe("randomInt", () => {
  it("gives a whole number from lo to hi, both included, with the same formula as before", () => {
    const seen = new Set<number>();
    const r = stepRandom(5, "int");
    const again = stepRandom(5, "int");
    for (let i = 0; i < 400; i++) {
      const v = randomInt(r, 3, 6);
      seen.add(v);
      expect(v).toBe(3 + Math.floor(again() * 4));
    }
    expect([...seen].sort()).toEqual([3, 4, 5, 6]);
    expect(randomInt(stepRandom(5, "int"), 4, 4)).toBe(4);
  });

  it("refuses a range with lo above hi and a bound that is not a whole number", () => {
    const r = stepRandom(1, "int");
    expect(() => randomInt(r, 5, 3)).toThrow(RangeError);
    expect(() => randomInt(r, 0.5, 3)).toThrow(RangeError);
    expect(() => randomInt(r, 0, Number.NaN)).toThrow(RangeError);
    expect(() => randomInt(r, 0, Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});
