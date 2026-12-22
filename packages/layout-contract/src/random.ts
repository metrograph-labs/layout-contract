import { deriveSeed, fnv1a32 as homeFnv1a32, mulberry32 as homeMulberry32, randomOf, type Random } from "@mark1russell7/rigor-generators";

/**
 * This function gives a generator of random numbers in [0, 1). It is `mulberry32`, as in `docs/FORMAT.md` of `packing`.
 * Its home is `@mark1russell7/rigor-generators`. This function keeps the name and the signature of the API.
 */
export function mulberry32(seed: number): () => number {
  return homeMulberry32(seed);
}

/**
 * This function gives the FNV-1a hash of 32 bits of the UTF-8 bytes of a string. A lone surrogate gives the 3 bytes of its code.
 * Its home is `fnv1a32` of `@mark1russell7/rigor-generators`, with the option `input: "wtf8"`. This function keeps the name and the signature of the API.
 */
export function fnv1a32(text: string): number {
  return homeFnv1a32(text, { input: "wtf8" });
}

/**
 * This function gives the generator of one step of a seeded generator: `mulberry32(deriveSeed(seed, step))`.
 * The seed of the step is `deriveSeed` of `@mark1russell7/rigor-generators`: the hash of the text `<seed>:<step>`.
 */
export function stepRandom(seed: number, step: string): () => number {
  return mulberry32(deriveSeed(seed, step));
}

/** The `Random` of each generator that `randomInt` has read. A generator is a function, so it has one `Random` for its whole life. */
const draws = new WeakMap<() => number, Random>();

/**
 * This function gives a whole number from `lo` to `hi`, both included. It is `int` of `Random` of `@mark1russell7/rigor-generators`.
 * A bound that is not a whole number, and a `lo` above `hi`, give a `RangeError`.
 */
export function randomInt(r: () => number, lo: number, hi: number): number {
  let draw = draws.get(r);
  if (draw === undefined) {
    draw = randomOf(r, 0);
    draws.set(r, draw);
  }
  return draw.int(lo, hi);
}
