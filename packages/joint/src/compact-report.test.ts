import type { LayoutRecord } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import { compactReport, type CompactRow } from "./compact-report.ts";

/** This function gives a row with the area and the length before and after the compaction. */
function row(input: string, pair: string, area: readonly [number, number], options: { readonly shaped?: boolean; readonly boxes?: number; readonly measures?: Record<string, number>; readonly skipped?: string } = {}): CompactRow {
  const record = (strategy: string, measures: Record<string, number>, skipped?: string): LayoutRecord => ({ input, strategy, measures, ...(skipped === undefined ? {} : { skipped }) }) as unknown as LayoutRecord;
  const moved = area[0] === area[1] ? 0 : 2;
  return {
    base: record(pair, { "pack.area": area[0], "joint.route.length": 100, "route.crossings.pairs": 3 }),
    after: record(`compact.${pair}`, { "pack.area": area[1], "joint.route.length": 90, "route.crossings.pairs": 3, "compact.moved": moved, "compact.refused": 0, ...options.measures }, options.skipped),
    boxes: options.boxes ?? 10,
    shaped: options.shaped === true,
  };
}

describe("compactReport", () => {
  it("gives the spread of the ratios of each pair, and the inputs with a shape", () => {
    const report = compactReport("joint-v2", [
      row("a", "p+r", [100, 50], { shaped: true }),
      row("b", "p+r", [100, 100], { boxes: 60 }),
      row("c", "p+r", [100, 75]),
      row("a", "q+r", [100, 80]),
    ]);
    expect([report.inputs, report.maxBoxes, report.skipped, report.pairs.map((p) => p.pair)]).toEqual([3, 60, 0, ["p+r", "q+r"]]);
    expect(report.pairs[0]).toMatchObject({ inputs: 3, moved: 2, refused: 0, crossed: 0, area: { least: 0.5, low: 0.625, median: 0.75, high: 0.875, most: 1 }, shaped: { inputs: 1, moved: 1, area: 0.5 } });
    expect(report.pairs[0]!.length.median).toBe(0.9);
    expect(report.pairs[1]).not.toHaveProperty("shaped");
  });

  it("counts a skipped layout, a refused layout and a changed crossing", () => {
    const report = compactReport("joint-v2", [
      row("a", "p+r", [100, 100], { skipped: "The layout has 2050 parts." }),
      row("b", "p+r", [100, 100], { measures: { "compact.refused": 1 } }),
      row("c", "p+r", [0, 0], { measures: { "route.crossings.pairs": 4 } }),
    ]);
    expect(report).toMatchObject({ inputs: 3, skipped: 1, pairs: [{ inputs: 2, refused: 1, crossed: 1 }] });
    // An area of 0 gives no ratio.
    expect(report.pairs[0]!.area.median).toBe(1);
    expect(compactReport("joint-v2", [])).toMatchObject({ inputs: 0, maxBoxes: 0, pairs: [] });
  });
});
