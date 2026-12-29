import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { TEXT_MEASURES, textMeasures } from "./index.ts";
import * as text from "./text.ts";

describe("textMeasures", () => {
  it("gives the raggedness of the lines before the last line, the overflow and the cache hit share", () => {
    const measures = textMeasures({ widths: [80, 50, 10], lineCount: 3, wrapWidth: 100 }, { requests: 4, hits: 3 });
    expect(measures["text.lines"]).toBe(3);
    expect(measures["text.raggedness"]).toBeCloseTo((0.2 ** 2 + 0.5 ** 2) / 2, 12);
    expect(measures["text.overflow"]).toBe(0);
    expect(measures["text.cacheHit"]).toBe(0.75);
  });

  it("gives an overflow for a line that is wider than the wrap width, and no raggedness for it", () => {
    expect(textMeasures({ widths: [125, 100], lineCount: 2, wrapWidth: 100 })).toEqual({ "text.lines": 2, "text.raggedness": 0, "text.overflow": 0.25 });
  });

  it("gives 0 for a text on one line, and for a cache with no request", () => {
    expect(textMeasures({ widths: [40], lineCount: 1 }, { requests: 0, hits: 0 })).toEqual({ "text.lines": 1, "text.raggedness": 0, "text.overflow": 0, "text.cacheHit": 0 });
  });

  it("does not change when the widths and the wrap width get the same factor", async () => {
    const width = fc.integer({ min: 0, max: 400 });
    await fc.assert(
      fc.property(fc.array(width, { minLength: 1, maxLength: 8 }), fc.integer({ min: 1, max: 300 }), fc.constantFrom(2, 0.5, 64), (widths, wrapWidth, factor) => {
        const one = { widths, lineCount: widths.length, wrapWidth };
        expect(textMeasures({ ...one, widths: widths.map((w) => w * factor), wrapWidth: wrapWidth * factor })).toEqual(textMeasures(one));
      }),
      { seed: 20261229, numRuns: 500 },
    );
  });

  it("is the same function in the entry /text, and has a spec for each measure", () => {
    expect(text.textMeasures).toBe(textMeasures);
    expect(text.TEXT_MEASURES).toBe(TEXT_MEASURES);
    expect(TEXT_MEASURES.map((spec) => spec.id)).toEqual(["text.lines", "text.raggedness", "text.overflow", "text.cacheHit", "text.ms"]);
  });
});
