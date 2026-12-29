import * as fc from "fast-check";
import { coveringRows, random, tupleCoverage } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";

/** The options of each property: a constant seed, so a failure repeats, and many runs. */
const RUNS = { seed: 1222, numRuns: 300 };

/** Dimensions as the arrays of the corpus have them: 1 to 5 dimensions, each with 1 to 5 values, with the names `d0`, `d1` and so on. */
const dimensions = fc
  .array(fc.integer({ min: 1, max: 5 }), { minLength: 2, maxLength: 5 })
  .map((sizes) => Object.fromEntries(sizes.map((size, i) => [`d${i}`, Array.from({ length: size }, (_, v) => `v${v}`)])) as Record<string, readonly string[]>);

/** This function gives the rows of the covering array of the corpus for a seed: the stream `pairwise` of `rigor-generators`. */
const rowsOf = (dims: Record<string, readonly string[]>, seed: number, candidates?: number) => coveringRows(dims, random(seed).fork("pairwise"), candidates === undefined ? {} : { candidates });

describe("the laws of the covering array of the corpus", () => {
  it("holds each pair of values of 2 dimensions in a row, and gives only values of the dimensions", async () => {
    await fc.assert(
      fc.property(dimensions, fc.integer({ min: 0, max: 2 ** 31 }), (dims, seed) => {
        const rows = rowsOf(dims, seed);
        const coverage = tupleCoverage(rows, dims);
        expect(coverage.missing).toEqual([]);
        expect(coverage.share).toBe(1);
        for (const row of rows) for (const [name, values] of Object.entries(dims)) expect(values).toContain(row[name]);
      }),
      RUNS,
    );
  });

  it("gives the same rows for the same seed, and no more rows than the full product", async () => {
    await fc.assert(
      fc.property(dimensions, fc.integer({ min: 0, max: 2 ** 31 }), (dims, seed) => {
        const rows = rowsOf(dims, seed);
        expect(rowsOf(dims, seed)).toEqual(rows);
        const sizes = Object.values(dims).map((v) => v.length).sort((a, b) => b - a);
        // The two largest dimensions need each of their pairs in its own row.
        expect(rows.length).toBeGreaterThanOrEqual(sizes[0]! * sizes[1]!);
        expect(rows.length).toBeLessThanOrEqual(sizes.reduce((p, n) => p * n, 1));
      }),
      RUNS,
    );
  });

  it("refuses a count of candidates that is not a whole number of 1 or more, and covers each pair with any other count", async () => {
    await fc.assert(
      fc.property(dimensions, fc.oneof(fc.integer({ min: -20, max: 0 }), fc.double({ noNaN: false }).filter((x) => !Number.isInteger(x))), (dims, candidates) => {
        expect(() => rowsOf(dims, 1, candidates)).toThrow(RangeError);
      }),
      RUNS,
    );
    await fc.assert(
      fc.property(dimensions, fc.integer({ min: 1, max: 60 }), (dims, candidates) => {
        expect(tupleCoverage(rowsOf(dims, 3, candidates), dims).share).toBe(1);
      }),
      RUNS,
    );
  });
});
