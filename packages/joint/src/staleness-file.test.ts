// The tests of the verdict file of a staleness read.
import { describe, expect, it } from "vitest";
import { readStalenessVerdict, STALENESS_VERDICT_SCHEMA, stalenessCounts, type StalenessVerdictFile } from "./staleness-file.ts";

const good: StalenessVerdictFile = { schema: STALENESS_VERDICT_SCHEMA, run: "42", engines: { packing: "0.21.1" }, at: "2026-12-20T10:00:00Z", outcome: "changed", cases: 300, compared: 290, moved: 12, measuresOnly: 3, over: 8 };

describe("stalenessCounts", () => {
  it("counts a case as compared only with a base and one hash in both runs", () => {
    const reads = [
      { base: "a", runs: ["a", "a"] as const },
      { base: "a", runs: ["b", "b"] as const },
      { base: "a", runs: ["a", "b"] as const },
      { runs: ["a", "a"] as const },
      { base: "a" },
      { base: "a", over: true as const },
    ];
    expect(stalenessCounts(reads, ["x"])).toEqual({ cases: 6, compared: 2, moved: 1, measuresOnly: 1, over: 1 });
  });
});

describe("readStalenessVerdict", () => {
  it("gives a good file back", () => {
    expect(readStalenessVerdict(JSON.parse(JSON.stringify(good)))).toEqual(good);
    expect(readStalenessVerdict({ ...good, outcome: "same", moved: 0, measuresOnly: 0 })).toMatchObject({ outcome: "same" });
    expect(readStalenessVerdict({ ...good, outcome: "no read", compared: 0, moved: 0, measuresOnly: 0 })).toMatchObject({ outcome: "no read" });
  });

  it("refuses an outcome that does not agree with the counts", () => {
    expect(readStalenessVerdict({ ...good, outcome: "same" })).toEqual(["The outcome is same, with 12 moved cases of 290."]);
    expect(readStalenessVerdict({ ...good, outcome: "same", compared: 0, moved: 0, measuresOnly: 0 })).toEqual(["The outcome is same, with 0 moved cases of 0."]);
    expect(readStalenessVerdict({ ...good, moved: 0, measuresOnly: 0 })).toEqual(["The outcome is changed, and no case moved."]);
  });

  it("refuses each bad field", () => {
    expect(readStalenessVerdict(null)).toEqual(["The file is not an object."]);
    for (const bad of [{ schema: "x" }, { run: "main" }, { at: "soon" }, { engines: {} }, { outcome: "maybe" }, { cases: -1 }, { over: 11 }, { moved: 291 }, { measuresOnly: 13 }]) {
      expect(readStalenessVerdict({ ...good, ...bad }), JSON.stringify(bad)).toHaveLength(1);
    }
  });
});
