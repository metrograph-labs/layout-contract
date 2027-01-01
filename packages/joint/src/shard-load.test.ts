import { describe, expect, it } from "vitest";
import { parsePairBudget } from "./pair-budget.ts";
import { budgetReading, commonStamp, runLoad, shardLoadFile, shardLoadMarkdown, shardLoads, type ShardLines } from "./shard-load.ts";
import type { PairLine } from "./shard-run.ts";

const PACKS = ["rows", "shelf", "skyline", "maxrects-cp", "tree", "columns"];
const boxes = new Map([["a1", 100], ["a2", 100], ["a3", 100], ["b1", 1000]]);
const line = (input: string, strategy: string, wallMs: number, rest: Partial<PairLine> = {}): PairLine => ({ stamp: "s", input, inputHash: `hash-${input}`, strategy, wallMs, ...rest });
/** The control lines of one input: the pack at the place `i` takes 100 times `i + 1`, times the load. */
const control = (input: string, load: number): PairLine[] => PACKS.map((pack, i) => line(input, `${pack}+straight`, 100 * (i + 1) * load));

describe("shardLoads", () => {
  it("gives the factor of each shard over the usual time of the same work", () => {
    const loads = shardLoads([{ shard: "0", lines: control("a1", 1) }, { shard: "1", lines: control("a2", 1.6) }, { shard: "2", lines: control("a3", 0.8) }], boxes);
    expect(loads.map((l) => l.shard)).toEqual(["0", "1", "2"]);
    [1, 1.6, 0.8].forEach((f, i) => {
      expect(loads[i]!.factor).toBeCloseTo(f, 12);
      expect(loads[i]!.keys).toBe(PACKS.length);
    });
  });

  it("takes the median of two inputs of one key in a shard, which controlFactor alone refuses", () => {
    const loads = shardLoads([{ shard: "0", lines: [...control("a1", 1), ...control("a2", 3)] }, { shard: "1", lines: control("a3", 2) }], boxes);
    expect(loads.map((l) => l.factor)).toEqual([1, 1]);
  });

  it("reads only the control: no other router, no tagged line and no unknown input", () => {
    const noise = [line("a1", "rows+portfolio", 9e6), line("a1", "rows+straight", 9e6, { tag: "over-budget", stage: "pack" }), line("other", "rows+straight", 9e6)];
    const loads = shardLoads([{ shard: "0", lines: [...noise, ...control("a1", 1)] }, { shard: "1", lines: control("a2", 1) }], boxes);
    expect(loads.map((l) => l.factor)).toEqual([1, 1]);
  });

  it("gives a reason and no factor to a shard with too few keys, and the other shards keep theirs", () => {
    const loads = shardLoads([{ shard: "0", lines: control("a1", 1) }, { shard: "1", lines: control("a2", 1) }, { shard: "2", lines: control("a3", 1).slice(0, 2) }, { shard: "3", lines: [] }], boxes);
    expect(loads.slice(0, 2).map((l) => l.factor)).toEqual([1, 1]);
    for (const l of loads.slice(2)) {
      expect(l.factor).toBeUndefined();
      expect(l.reason).toBeTruthy();
    }
    // No shard shares a key, so no shard has a factor.
    for (const l of shardLoads([{ shard: "0", lines: control("a1", 1) }], boxes).concat(shardLoads([{ shard: "0", lines: [] }], boxes))) expect(l.reason).toBeTruthy();
  });
});

describe("runLoad", () => {
  it("compares the same input and pack of two runs", () => {
    const load = runLoad(control("a1", 1), control("a1", 1.6));
    expect(load.factor).toBeCloseTo(1.6, 12);
    expect(load.keys).toBe(PACKS.length);
  });

  it("tells that the times do not compare when the inputs changed", () => {
    const load = runLoad(control("a1", 1), control("a1", 1.6).map((l) => ({ ...l, inputHash: "new" })));
    expect(load.factor).toBeUndefined();
    expect(load.keys).toBe(0);
  });
});

describe("budgetReading", () => {
  const budget = parsePairBudget("5");
  const loads = [{ shard: "slow", factor: 1.6, low: 1.5, high: 1.7, keys: 6 }, { shard: "fast", factor: 0.8, low: 0.75, high: 0.85, keys: 6 }, { shard: "none", keys: 1, reason: "few keys" }];
  const read = (shard: string, ...lines: PairLine[]) => budgetReading([{ shard, lines }], loads, budget, boxes);
  const overrun = line("b1", "maxrects-cp+corners", 300_000, { tag: "over-budget", stage: "pack" });

  it("does not take an overrun of a slow shard for a verdict, and keeps the overrun of a fast shard", () => {
    expect(read("slow", overrun)).toMatchObject({ over: 0, near: [{ shard: "slow", pair: "maxrects-cp+corners", overrun: true, budgetMs: 300_000 }] });
    expect(read("fast", overrun)).toMatchObject({ over: 1, near: [] });
  });

  it("marks a finished pair of a fast shard that can pass the budget on the usual load", () => {
    expect(read("fast", line("b1", "rows+corners", 230_000)).near).toHaveLength(1);
    expect(read("fast", line("b1", "rows+corners", 200_000))).toMatchObject({ under: 1, near: [] });
    expect(read("slow", line("b1", "rows+corners", 299_000))).toMatchObject({ under: 1, near: [] });
  });

  it("leaves out a pair that ended its process, because the load does not change that result", () => {
    const ended = line("b1", "rows+corners", 20_000, { tag: "over-budget", stage: "route", cause: "process ended" });
    for (const shard of ["slow", "fast", "none"]) expect(read(shard, ended)).toEqual({ near: [], over: 0, under: 0, unread: 0 });
  });

  it("counts a pair of a shard with no factor as unread, and leaves out a pair that did not run", () => {
    expect(read("none", overrun)).toEqual({ near: [], over: 0, under: 0, unread: 1 });
    expect(read("slow", line("b1", "rows+corners", 0, { tag: "not-run" }))).toEqual({ near: [], over: 0, under: 0, unread: 0 });
  });
});

describe("the file of the load", () => {
  const shards: ShardLines[] = [{ shard: "0", lines: control("a1", 1) }, { shard: "1", lines: [...control("a2", 2), line("b1", "maxrects-cp+corners", 300_000, { tag: "over-budget", stage: "pack" })] }];

  it("holds the stamp, the factors and the pairs near the budget, and its text names them", () => {
    const file = shardLoadFile({ stamp: "s", shards, boxes, budget: parsePairBudget("5"), base: [] });
    expect(file).toMatchObject({ format: "joint-shard-load/1", stamp: "s", control: "straight", budget: "5" });
    expect(file.pairs!.near.map((p) => p.pair)).toEqual(["maxrects-cp+corners"]);
    const text = shardLoadMarkdown(file);
    expect(text).toContain("| 1 | b1 | maxrects-cp+corners | at least 300 | 300 |");
    expect(text).toContain("do not compare");
    // A run with no budget and no base has only the factors.
    expect(Object.keys(shardLoadFile({ stamp: "s", shards, boxes }))).toEqual(["format", "stamp", "control", "shards"]);
  });

  it("takes the stamp of the most lines", () => {
    expect(commonStamp([{ stamp: "a" }, { stamp: "b" }, { stamp: "b" }])).toBe("b");
    expect(commonStamp([])).toBeUndefined();
  });
});
