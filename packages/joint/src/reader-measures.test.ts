import { describe, expect, it } from "vitest";
import { jointInput, jointSpecs, SET } from "./corpus.ts";
import { READER_ROUTE_MEASURES, readerMeasures } from "./reader-measures.ts";
import { pairRuns } from "./runner.ts";

describe("readerMeasures", () => {
  const input = jointSpecs(SET).map((s) => jointInput(s, s.seeds[0]!, SET).input).find((i) => i.boxes.length <= 30 && (i.edges?.length ?? 0) > 5)!;

  it("adds each measure of the list, with a finite value, and the same value for a measure that the record has", () => {
    for (const run of pairRuns(input, undefined, { pairs: ["maxrects-cp+corners", "rows+straight"] })) {
      const added = readerMeasures(run);
      expect(Object.keys(added)).toEqual(expect.arrayContaining([...READER_ROUTE_MEASURES]));
      for (const [id, v] of Object.entries(added)) {
        expect(Number.isFinite(v), id).toBe(true);
        // Since `highways` 0.23.2, the record holds the two clearance measures. The page then writes the same value again.
        expect(run.record.measures[id] ?? v, id).toBe(v);
      }
      expect(added["route.ink"]!).toBeGreaterThan(0);
      expect(added["structure.neighbors.kept"]!).toBeGreaterThan(0);
      expect(added["structure.node.ink"]!).toBeLessThanOrEqual(added["route.ink"]! + 1e-6);
    }
  });

  it("gives nothing for a skipped pair", () => {
    expect(readerMeasures({})).toEqual({});
  });
});
