import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CIRCLE_SCATTERED, composeFamily, createFamilyRegistry, EDGES_STEP, ownerDimension, RECT_SCATTERED, sharedDimension, UNIFORM_DRAW, type CorpusFamily } from "./families.ts";
import type { LayoutInput } from "./input.ts";
import { ASPECT_SPREADS, MAX_ASPECT, MAX_SIDE_SHARE, NO_SPREAD, SIZE_SPREAD_STEP, SIZE_SPREADS, sizeSpreadStep } from "./size-spread.ts";

const SHARED: readonly CorpusFamily<LayoutInput>[] = [RECT_SCATTERED, CIRCLE_SCATTERED];
const area = (input: LayoutInput): number => input.boxes.reduce((a, b) => a + b.w * b.h, 0);
const registry = createFamilyRegistry([...SHARED, ...SHARED.map((f) => composeFamily(f, [SIZE_SPREAD_STEP, EDGES_STEP]))]);
const RECT = "rect-scattered+size-spread+edges";
const CIRCLE = "circle-scattered+size-spread+edges";
const free = (count: number): LayoutInput => {
  const { container: _container, ...input } = RECT_SCATTERED.generate(3, { count }, { rng: () => () => 0, random: () => 0 });
  return input;
};

describe("the stated distribution of a shared family", () => {
  it.each(SHARED.map((f) => [f.name, f] as const))("%s states each size that it draws, and the sizes agree with it", (_name, family) => {
    expect(family.sizes?.length).toBeGreaterThan(0);
    const boxes = Array.from({ length: 60 }, (_, seed) => registry.generate(family.name, seed, { count: 100 }).boxes).flat();
    for (const draw of family.sizes!) {
      expect(draw.distribution).toEqual(UNIFORM_DRAW);
      const values = boxes.map((b) => (draw.of === "width" ? b.w : draw.of === "height" ? b.h : b.w / 2)).sort((a, b) => a - b);
      expect([values[0], values.at(-1)]).toEqual([draw.min, draw.max]);
      for (const q of [0.25, 0.5, 0.75]) expect(Math.abs(values[Math.floor(q * values.length)]! - (draw.min + q * (draw.max - draw.min)))).toBeLessThan(0.03 * (draw.max - draw.min) + 1);
    }
  });

  it("goes to the composed family, and each enum of the step has the spec of each of its names", () => {
    const f = registry.family(RECT);
    expect(f.sizes).toEqual(RECT_SCATTERED.sizes);
    const [size, aspect] = SIZE_SPREAD_STEP.dimensions;
    expect(size!.distributions).toEqual(SIZE_SPREADS);
    expect(aspect!.distributions).toEqual(ASPECT_SPREADS);
    expect(size!.values).toEqual([NO_SPREAD, ...Object.keys(SIZE_SPREADS)]);
  });

  it("covers the five families of the axis", () => {
    expect(new Set(Object.values(SIZE_SPREADS).map((s) => s.family))).toEqual(new Set(["lognormal", "pareto", "zipf", "beta", "mixture"]));
  });

  it("refuses a distribution of a dimension that is not an enum, and a key that is not a value", () => {
    expect(() => sharedDimension("count", { distributions: { a: UNIFORM_DRAW } })).toThrow(/for an enum/);
    expect(() => sharedDimension("sizes", { distributions: { uniform: UNIFORM_DRAW } })).not.toThrow();
    expect(() => ownerDimension("own", { kind: "enum", values: ["x"], default: "x", meaning: "A test.", engines: [], distributions: { y: UNIFORM_DRAW } })).toThrow(/not a value/);
  });
});

describe("sizeSpreadStep", () => {
  it("keeps the boxes of the family with no spread", () => {
    const base = registry.generate("rect-scattered", 5);
    expect(sizeSpreadStep(base, { sizeSpread: NO_SPREAD, aspectSpread: NO_SPREAD })).toBe(base);
    expect(registry.generate(RECT, 5).boxes.map((b) => [b.w, b.h])).toEqual(base.boxes.map((b) => [b.w, b.h]));
  });

  it("gives the same input at two runs, and another input for another seed", async () => {
    await fc.assert(
      fc.property(fc.nat(500), fc.constantFrom(...Object.keys(SIZE_SPREADS)), fc.constantFrom(...Object.keys(ASPECT_SPREADS)), (seed, sizeSpread, aspectSpread) => {
        const dims = { count: 30, sizeSpread, aspectSpread };
        const a = registry.generate(RECT, seed, dims);
        expect(registry.generate(RECT, seed, dims)).toEqual(a);
        expect(registry.generate(RECT, seed + 1, dims).hash).not.toBe(a.hash);
      }),
      { numRuns: 60 },
    );
  });

  it("holds each side in the limit of the container, and a whole side of 1 or more", async () => {
    await fc.assert(
      fc.property(fc.nat(500), fc.constantFrom(NO_SPREAD, ...Object.keys(SIZE_SPREADS)), fc.constantFrom(...Object.keys(ASPECT_SPREADS)), (seed, sizeSpread, aspectSpread) => {
        const input = registry.generate(RECT, seed, { count: 30, sizeSpread, aspectSpread });
        for (const b of input.boxes) {
          expect(Number.isInteger(b.w) && Number.isInteger(b.h)).toBe(true);
          expect(Math.min(b.w, b.h)).toBeGreaterThanOrEqual(1);
          expect(b.w).toBeLessThanOrEqual(Math.ceil(MAX_SIDE_SHARE * input.container!.w!));
          expect(b.h).toBeLessThanOrEqual(Math.ceil(MAX_SIDE_SHARE * input.container!.h!));
        }
      }),
      { numRuns: 60 },
    );
  });

  it.each(Object.keys(SIZE_SPREADS))("%s keeps the total area with no container", (sizeSpread) => {
    const input = free(400);
    expect(Math.abs(area(sizeSpreadStep(input, { sizeSpread, aspectSpread: NO_SPREAD })) / area(input) - 1)).toBeLessThan(0.05);
  });

  it("keeps the area of each box when only the aspect changes", () => {
    const input = free(400);
    const out = sizeSpreadStep(input, { sizeSpread: NO_SPREAD, aspectSpread: "lognormal-wide" });
    out.boxes.forEach((b, i) => {
      if (Math.min(b.w, b.h) >= 20) expect(Math.abs((b.w * b.h) / (input.boxes[i]!.w * input.boxes[i]!.h) - 1)).toBeLessThan(0.06);
      expect(b.w / b.h).toBeLessThan(MAX_ASPECT * 1.5);
    });
    const aspects = out.boxes.map((b) => b.w / b.h).sort((a, b) => a - b);
    expect(Math.abs(Math.log(aspects[200]!))).toBeLessThan(0.2);
    expect(aspects[380]! / aspects[20]!).toBeGreaterThan(4);
  });

  it("gives a heavier tail for a wide spread than for a narrow spread", () => {
    const share = (sizeSpread: string): number => {
      const areas = sizeSpreadStep(free(400), { sizeSpread, aspectSpread: NO_SPREAD }).boxes.map((b) => b.w * b.h).sort((a, b) => b - a);
      return areas.slice(0, 40).reduce((a, b) => a + b, 0) / areas.reduce((a, b) => a + b, 0);
    };
    expect(share("lognormal-narrow")).toBeLessThan(share("lognormal-wide"));
    expect(share("two-modes")).toBeGreaterThan(0.3);
  });

  it("keeps a circle a circle", () => {
    const input = registry.generate(CIRCLE, 2, { count: 20, sizeSpread: "pareto-heavy", aspectSpread: "pareto-labels", containerShape: "circle" });
    for (const b of input.boxes) expect(b).toMatchObject({ h: b.w, shape: { kind: "circle", cx: b.w / 2, cy: b.w / 2, r: b.w / 2 } });
    expect(new Set(input.boxes.map((b) => b.w)).size).toBeGreaterThan(5);
  });

  it("refuses an unknown name and a shape that does not follow the size", () => {
    const input = free(2);
    expect(() => sizeSpreadStep(input, { sizeSpread: "normal", aspectSpread: NO_SPREAD })).toThrow(/not "normal"/);
    expect(() => sizeSpreadStep(input, { sizeSpread: NO_SPREAD, aspectSpread: "toString" })).toThrow(RangeError);
    const shaped: LayoutInput = { ...input, boxes: [{ id: "e", w: 10, h: 20, shape: { kind: "ellipse", cx: 5, cy: 10, rx: 5, ry: 10 } }] };
    expect(() => sizeSpreadStep(shaped, { sizeSpread: "zipf-ranks", aspectSpread: NO_SPREAD })).toThrow(/shape ellipse/);
  });

  it("appends its stamp and removes the hash", () => {
    const out = sizeSpreadStep({ ...free(3), hash: "old" }, { sizeSpread: "beta-bowl", aspectSpread: NO_SPREAD }, 9);
    expect(out.steps?.at(-1)).toEqual({ name: "size-spread", version: 1, params: { sizeSpread: "beta-bowl", aspectSpread: NO_SPREAD }, seed: 9 });
    expect(out.hash).toBeUndefined();
  });
});
