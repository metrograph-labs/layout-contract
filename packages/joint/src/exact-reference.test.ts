import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { exactReference, type ExactReference } from "./exact-reference.ts";

const shown = JSON.parse(readFileSync(new URL("../../site/data/joint-exact.json", import.meta.url), "utf8")) as ExactReference;
const PAIRS = ["maxrects-bl-graph-bfs+plugs", "maxrects-bl-graph-bfs+streets", "rows+corners"];
const read = exactReference({ count: 6, pairs: PAIRS });

describe("exactReference", () => {
  it("gives one row for each pair, with a ratio or a miss for each input", () => {
    expect(read.inputs).toHaveLength(6);
    expect(read.pairs.map((p) => p.pair).sort()).toEqual(PAIRS);
    expect(read.none).toEqual([]);
    for (const p of read.pairs) {
      expect(p.inputs + p.misses, p.pair).toBe(6);
      expect(p.least <= p.median && p.median <= p.most, p.pair).toBe(true);
    }
  });

  it("puts the pairs with the fewest misses first, so a pair with few inputs does not lead", () => {
    const last = read.pairs.at(-1)!;
    expect([last.pair, last.inputs]).toEqual(["maxrects-bl-graph-bfs+plugs", 1]);
    // The median ratio alone puts this pair first, from 1 input.
    expect(last.median).toBeLessThan(Math.min(...read.pairs.slice(0, -1).map((p) => p.median)));
  });

  it("names a pair with a miss on each input", () => {
    const straight = exactReference({ count: 6, pairs: ["rows+straight"] });
    expect(straight.pairs).toEqual([]);
    expect(straight.none).toEqual(["rows+straight"]);
    expect(straight.best).toBeUndefined();
    expect(straight.inputs.every((i) => i.best === undefined)).toBe(true);
  });

  it("gives the best ratio of each input from the pairs of the call", () => {
    for (const input of read.inputs) expect(input.best!).toBeGreaterThanOrEqual(read.best!.least);
    expect(read.best!.least).toBe(Math.min(...read.pairs.map((p) => p.least)));
  });

  it("agrees with the file of the site on the costs of the inputs", () => {
    // The costs come from the solver alone. A change of the family or of the solver makes the file old.
    const strip = ({ best: _, ...input }: ExactReference["inputs"][number]): unknown => input;
    expect(read.inputs.map(strip)).toEqual(shown.inputs.slice(0, 6).map(strip));
    expect([shown.schema, shown.seed, shown.cell, shown.gap]).toEqual([read.schema, read.seed, read.cell, read.gap]);
  });
});
