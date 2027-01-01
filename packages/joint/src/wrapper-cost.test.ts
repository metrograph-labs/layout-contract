import { configId, type LayoutInput, type StrategyConfig, type StrategySpace } from "@mark1russell7/layout-contract";
import { packSpace } from "@mark1russell7/packing";
import { describe, expect, it } from "vitest";
import { CONFIG_COST, configFactor } from "./config-cost.ts";
import { jointCorpus } from "./corpus.ts";
import { configEntry } from "./runner.ts";
import { jobCost } from "./sweep.ts";
import { capWrapper, enteringWrappers, limitWrapper, sampleWrapper, wrapperIds, wrapperInputs, wrapperMiss, wrapperOf, wrapperRead, type WrapperRow, wrapperRows } from "./wrapper-cost.ts";
import { PACK_LOOPS, WALK_LOOPS, WRAPPER_PACKS, WRAPPER_STAGE, WRAPPER_STEPS, wrapperFactor } from "./wrapper-factor.ts";

const SPACE = packSpace as unknown as StrategySpace;
const INPUTS = wrapperInputs(jointCorpus("joint-v2", { seeds: [1] }).inputs);
const SMALL = INPUTS.reduce((a, b) => (b.boxes.length < a.boxes.length ? b : a));
/** A small input with a fixed width. Most packers refuse the free area of `SMALL`. */
const STRIP = INPUTS.find((i) => i.container?.fixed === "width" && i.boxes.length <= 30)!;
const id = (c: StrategyConfig): string => configId(SPACE, c);
const iterations = (c: StrategyConfig): unknown => c.stages[WRAPPER_STAGE]?.params?.["iterations"];

/** This function gives a config with only the stage of the wrapper. The factor reads no other stage. */
const only = (option: string, params: Record<string, number> = {}): StrategyConfig => ({ space: "s", stages: { [WRAPPER_STAGE]: { option, params } } }) as unknown as StrategyConfig;

describe("the sample of a wrapper", () => {
  it("gives different configs of the one wrapper, and the same configs for the same seed", () => {
    expect(wrapperIds()).toEqual(expect.arrayContaining([...PACK_LOOPS, "portfolio", "overlap-min"]));
    for (const wrapper of wrapperIds()) {
      const drawn = sampleWrapper(wrapper, 4, 7);
      expect(new Set(drawn.map(id)).size).toBe(4);
      expect(drawn.every((c) => wrapperOf(c) === wrapper)).toBe(true);
      expect(sampleWrapper(wrapper, 4, 7).map(id)).toEqual(drawn.map(id));
    }
    expect(sampleWrapper("anneal", 4, 8).map(id)).not.toEqual(sampleWrapper("anneal", 4, 7).map(id));
  });

  it("refuses an option that is no wrapper", () => {
    expect(() => sampleWrapper("rows", 1, 1)).toThrow(/has no wrapper "rows"/);
  });
});

describe("the wrappers with a pack loop", () => {
  it("are each wrapper with the param iterations, apart from the two that move boxes, so each loop gets the cap", () => {
    const options = SPACE.stages.find((s) => s.name === WRAPPER_STAGE)!.options;
    const counted = options.filter((o) => o.params?.some((p) => p.name === "iterations")).map((o) => o.id);
    expect(counted.filter((o) => !PACK_LOOPS.includes(o)).sort()).toEqual(["force", "overlap-min"]);
    expect(PACK_LOOPS.filter((o) => !counted.includes(o))).toEqual([]);
  });
});

describe("the wrappers that enter a night", () => {
  it("get the cap of the packs, and a config under the cap or with no loop stays", () => {
    const capped = PACK_LOOPS.flatMap((w) => sampleWrapper(w, 6, 3)).map((c) => [iterations(c) as number, iterations(capWrapper(c)) as number] as const);
    expect(capped.some(([before]) => before > WRAPPER_PACKS)).toBe(true);
    for (const [before, after] of capped) expect(after).toBe(Math.min(before, WRAPPER_PACKS));
    const other = sampleWrapper("overlap-min", 1, 3)[0]!;
    expect(id(capWrapper(other))).toBe(id(other));
  });

  it("get a cap of the steps of overlap-min and no limit of the time", () => {
    const drawn = wrapperIds().flatMap((w) => sampleWrapper(w, 12, 1));
    const param = (c: StrategyConfig, name: string): unknown => c.stages[WRAPPER_STAGE]?.params?.[name];
    expect(drawn.some((c) => param(c, "limitTime") === true)).toBe(true);
    expect(drawn.some((c) => wrapperOf(c) === "overlap-min" && (iterations(c) as number) > WRAPPER_STEPS)).toBe(true);
    const limited = drawn.map((c) => limitWrapper(c));
    expect(limited.filter((c) => param(c, "limitTime") === true || param(c, "budgetMs") !== undefined)).toEqual([]);
    expect(limited.every((c) => wrapperOf(c) !== "overlap-min" || (iterations(c) as number) <= WRAPPER_STEPS)).toBe(true);
    expect(limited.map((c) => id(limitWrapper(c)))).toEqual(limited.map(id));
  });

  // It packs up to eight configs of each wrapper: 2.4 to 5.1 seconds in eight CI runs, so the default limit of 5 seconds is too near.
  it("all pack the probe, although the sample has configs that refuse it", { timeout: 30_000 }, () => {
    const raw = wrapperIds().flatMap((w) => sampleWrapper(w, 4, 5));
    expect(raw.some((c) => wrapperMiss(c, SMALL) !== undefined)).toBe(true);
    const entering = enteringWrappers({ perWrapper: 1, seed: 5, probe: SMALL });
    expect(entering.length).toBeGreaterThan(5);
    expect(entering.length).toBeLessThanOrEqual(wrapperIds().length);
    expect(entering.filter((c) => wrapperMiss(c, SMALL) !== undefined)).toEqual([]);
    expect(entering.every((c) => !PACK_LOOPS.includes(wrapperOf(c)!) || (iterations(c) as number) <= WRAPPER_PACKS)).toBe(true);
  });
});

describe("the cost factor of a wrapper", () => {
  const model = { ...CONFIG_COST, pack: { "a-k16": 4, "b-k16": 2.5, "c-k16": 3.25, rows: 9 } };

  it("is 1 with no pack loop, and has one share for each more pack", () => {
    expect(wrapperFactor(undefined, model)).toBe(1);
    expect(wrapperFactor(only("portfolio"), model)).toBe(1);
    expect(wrapperFactor(only("tabu", { iterations: 1 }), model)).toBe(1);
    expect(wrapperFactor(only("tabu", { iterations: 16 }), model)).toBeCloseTo(3.25, 10);
    expect(wrapperFactor(only("tabu", { iterations: 61 }), model)).toBeCloseTo(10, 10);
    expect(wrapperFactor(only("tabu", { iterations: 16 }), { ...model, pack: { rows: 9 } })).toBe(1);
  });

  it("is in the planned cost of a night, for a config that the bench does not name", () => {
    const config = sampleWrapper("anneal", 8, 1).find((c) => (iterations(c) as number) > 1)!;
    const run = { passes: 0, pack: "cfg-x", router: "corners" };
    const at = { spec: "tree/ary.k3", boxes: 40, edges: 39 };
    expect(jobCost({ ...run, packEntry: configEntry(config) }, at)).toBeCloseTo(jobCost(run, at) * wrapperFactor(config), 6);
    expect(wrapperFactor(config)).toBeGreaterThan(1);
    expect(configFactor(run)).toBeGreaterThan(0);
  });
});

describe("the read", () => {
  it("counts the refused configs, and takes the median of a config over its inputs", () => {
    const row = (wrapper: string, config: string, more: Partial<WrapperRow>): WrapperRow => ({ wrapper, config, input: "i", ...more });
    const read = wrapperRead([
      row("tabu", "a", { ms: [40, 10, 10], packs: 4 }),
      row("tabu", "a", { ms: [80, 10, 10], packs: 8, input: "j" }),
      row("tabu", "a", { refused: "no", input: "k" }),
      row("select", "b", { ms: [10, 10, 10] }),
      row("select", "c", { refused: "no" }),
    ]);
    expect(read).toMatchObject({ inputs: 3, configs: 3, refused: 1, loops: { packs: 6, packFactor: 6, pairFactor: 3.5 }, topTenth: 0.7778 });
    expect(read.wrappers.map((w) => [w.wrapper, w.configs, w.run, w.packs?.max])).toEqual([["tabu", 1, 1, 6], ["select", 2, 1, undefined]]);
    expect(() => wrapperRead([row("select", "b", { ms: [1, 1, 1] })])).toThrow(/no wrapper with a pack loop/);
  });

  it("keeps the packs of the trace and the smallest of the times", () => {
    let t = 0;
    let step = 9;
    // Each pair of reads of this clock is shorter than the pair before it, to a limit of 1.
    const now = (): number => (t += step = Math.max(1, step - 0.5));
    const rows = wrapperRows([STRIP], { perWrapper: 4, seed: 1, limit: (c) => capWrapper(c, 4), now, repeats: 2 });
    expect(new Set(rows.map((r) => r.wrapper))).toEqual(new Set(wrapperIds()));
    for (const r of rows) expect(r.refused === undefined).toBe(r.ms !== undefined);
    const loops = rows.filter((r) => r.packs !== undefined);
    expect(loops.length).toBeGreaterThan(0);
    expect(loops.every((r) => PACK_LOOPS.includes(r.wrapper))).toBe(true);
    // Each loop that runs has its count of packs, also a loop of the strategy `walk`.
    expect(rows.filter((r) => PACK_LOOPS.includes(r.wrapper) && r.refused === undefined && r.packs === undefined)).toEqual([]);
    expect(loops.some((r) => WALK_LOOPS.includes(r.wrapper))).toBe(true);
    expect(rows.at(-1)!.ms ?? [1, 1]).toEqual(expect.arrayContaining([1]));
  });
});

describe("the inputs of the read", () => {
  it("are small, with edges and no obstacle, one for each family", () => {
    expect(INPUTS.length).toBeGreaterThan(2);
    expect(INPUTS.every((i: LayoutInput) => i.boxes.length <= 100 && (i.edges?.length ?? 0) > 0 && (i.obstacles?.length ?? 0) === 0)).toBe(true);
    expect(new Set(INPUTS.map((i) => i.id.split(/[/.]/)[1])).size).toBe(INPUTS.length);
  });
});
