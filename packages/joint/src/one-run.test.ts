import { checkLayoutRecord, type LayoutInput, type LayoutRecord } from "@mark1russell7/layout-contract";
import { runMethod, sameResult } from "@mark1russell7/rigor-bench";
import { describe, expect, it } from "vitest";
import { auditForm } from "./carry.ts";
import { casesOfRecords, casesOfUnits, ONE_RUN_LIMIT_MS, oneRunPlan, oneRunSaving, readOneRunPlan, secondRunLine, secondRunLineOf, secondRunRule, type OneRunPlan } from "./one-run.ts";
import { FIRST_RUN_MS, joinClaims, PACK_ENTRIES, runInput, SECOND_RUN_MS, type RunOptions } from "./runner.ts";
import { recordMethod, sameTwice, sentinelRows } from "./same-twice.ts";
import { doneKey } from "./shard-run.ts";
import { iterEntries, laneEntries } from "./lanes.ts";
import { optimizeEntries } from "./optimize-pairs.ts";
import { skeletonEntries } from "./skeleton.ts";
import type { ConfigRun } from "./space.ts";

const input: LayoutInput = {
  schema: "layout-input/1",
  id: "test/three/s1",
  seed: 1,
  container: { fixed: "size", w: 200, h: 200 },
  boxes: [
    { id: "a", w: 20, h: 10 },
    { id: "b", w: 10, h: 10 },
    { id: "c", w: 30, h: 20 },
  ],
  edges: [
    { id: "e0", source: "a", target: "b" },
    { id: "e1", source: "b", target: "c" },
  ],
};

/** A limit that each pack and each route passes, in milliseconds. */
const TINY = 1e-6;

/** This function runs 2 pack entries with 2 routers. Each read of the clock adds 1 ms, so each pack takes 1 ms. */
function run(more: RunOptions = {}): LayoutRecord[] {
  let t = 0;
  return runInput(input, undefined, { packs: PACK_ENTRIES.filter((p) => p.id === "rows" || p.id === "skyline"), routers: ["straight", "corners"], now: () => t++, ...more });
}

const methods = (records: readonly LayoutRecord[]): Record<string, string> => Object.fromEntries(records.map((r) => [r.strategy, recordMethod(r)]));

describe("the second timed run of a slow stage", () => {
  it("runs each stage two times without a rule, and under the limit", () => {
    for (const records of [run(), run({ secondRun: { limitMs: ONE_RUN_LIMIT_MS } })]) {
      expect(records.map((r) => r.deterministic)).toEqual([true, true, true, true]);
      expect(records.every((r) => r.oneRun === undefined && r.measures[SECOND_RUN_MS] === undefined)).toBe(true);
      expect(new Set(Object.values(methods(records)))).toEqual(new Set(["two runs"]));
    }
  });

  it("drops the second run over the limit, makes no claim, and changes no other field", () => {
    const two = run();
    const once = run({ secondRun: { limitMs: TINY } });
    for (const r of once) {
      expect(r).toMatchObject({ deterministic: null, oneRun: true });
      expect(checkLayoutRecord(r)).toEqual([]);
      expect(recordMethod(r)).toBe("one run");
    }
    const form = (r: LayoutRecord): unknown => ({ ...auditForm(r), deterministic: undefined });
    expect(once.map(form)).toEqual(two.map(form));
    expect(sameTwice(once)).toMatchObject({ twice: 0, differ: 0, oneRun: 4, unstated: 0 });
  });

  it("keeps the two runs of a sentinel, with their times", () => {
    const records = run({ secondRun: { limitMs: TINY, sentinels: new Set(["skyline+corners"]) } });
    expect(methods(records)).toEqual({ "rows+straight": "one run", "rows+corners": "one run", "skyline+straight": "one run", "skyline+corners": "sentinel" });
    const sentinel = records.at(-1)!;
    expect(sentinel.deterministic).toBe(true);
    expect(sentinel.oneRun).toBeUndefined();
    expect(sentinel.measures[FIRST_RUN_MS]).toBeGreaterThan(0);
    expect(sentinelRows(records)).toEqual([{ group: "skyline", firstMs: sentinel.measures[FIRST_RUN_MS], secondMs: sentinel.measures[SECOND_RUN_MS] }]);
  });

  it("keeps the two runs of a sentinel whose routes an earlier pair shares, also with freed routes", () => {
    // Two entries with one strategy have the same pack output, so the second pair reads the routes of the first pair.
    const rows = PACK_ENTRIES.find((p) => p.id === "rows")!;
    const packs = [rows, { ...rows, id: "rows-again" }];
    for (const freeRoutes of [false, true]) {
      const records = run({ packs, routers: ["corners"], freeRoutes, secondRun: { limitMs: TINY, sentinels: new Set(["rows-again+corners"]) } });
      expect(methods(records)).toEqual({ "rows+corners": "one run", "rows-again+corners": "sentinel" });
      expect(records[0]!.outputHash).toBe(records[1]!.outputHash);
    }
  });

  it("gives no times to a sentinel under the limit", () => {
    const records = run({ secondRun: { limitMs: ONE_RUN_LIMIT_MS, sentinels: new Set(["rows+corners"]) } });
    expect(new Set(Object.values(methods(records)))).toEqual(new Set(["two runs"]));
    expect(sentinelRows(records)).toEqual([]);
  });

  it("applies the limit to each pack and route of the lane pairs, the iteration pairs, the skeleton pairs and the optimizer pairs", () => {
    const lanes = laneEntries().slice(0, 1);
    const iterate = iterEntries().slice(0, 1);
    const skeletons = skeletonEntries(["skyline"], ["corners"]);
    const optimized = optimizeEntries(["skyline"], ["corners"]);
    const extra = (limitMs: number): LayoutRecord[] => run({ lanes, iterate, skeletons, optimized, secondRun: { limitMs } }).slice(4);
    const once = extra(TINY);
    expect(once).toHaveLength(4);
    for (const r of once) expect(r).toMatchObject({ deterministic: null, oneRun: true });
    for (const r of extra(ONE_RUN_LIMIT_MS)) expect(r.deterministic).toBe(true);
  });

  it("refuses a limit that is not a number above 0", () => {
    for (const limitMs of [-1, 0, Number.NaN]) expect(() => run({ secondRun: { limitMs } })).toThrow(RangeError);
  });

  it("agrees with runMethod and sameResult of rigor-bench", () => {
    // The clock gives 1 ms for each pack. The rule of rigor-bench does not count an equal time as over the limit.
    expect(runMethod(1, { limitMs: 1 })).toBe("two runs");
    expect(runMethod(1, { limitMs: TINY })).toBe("one run");
    expect(sameResult("one run", "a")).toBeNull();
    const rule = run({ routers: ["straight"], secondRun: { limitMs: TINY } })[0]!;
    expect(recordMethod(rule)).toBe(runMethod(rule.measures["pack.ms"]!, { limitMs: TINY }));
  });

  it("joins two claims: a difference wins, then no claim", () => {
    const all = [true, false, null];
    expect(all.map((a) => all.map((b) => joinClaims(a, b)))).toEqual([
      [true, false, null],
      [false, false, false],
      [null, false, null],
    ]);
  });
});

/** This function gives a record of an earlier run with the times of its stages in seconds. */
function timed(id: string, pack: string, router: string, packS: number, routeS: number, options: Record<string, unknown> = {}): LayoutRecord {
  return { input: id, strategy: `${pack}+${router}`, options: { pack, router, ...options }, measures: { "pack.ms": packS * 1000, "route.ms": routeS * 1000 }, deterministic: true } as unknown as LayoutRecord;
}

const earlier: readonly LayoutRecord[] = [
  timed("x/s1", "rows", "a", 1, 2),
  timed("x/s1", "rows", "b", 1, 70),
  timed("x/s1", "sky", "a", 90, 3),
  timed("x/s1", "sky", "b", 90, 100),
  timed("x/s2", "sky", "a", 200, 5),
  timed("x/s2", "sky", "b", 200, 61),
  timed("x/s2", "lane", "a", 900, 900, { lanes: {} }),
  timed("x/s2", "skeleton", "a", 900, 900, { skeleton: {} }),
  timed("x/s2", "optimize", "a", 900, 900, { optimize: {} }),
];

describe("the plan of the slow stages", () => {
  const plan = oneRunPlan(casesOfRecords(earlier), { limitMs: ONE_RUN_LIMIT_MS, seed: "2026-12-22" });

  it("chooses the smallest pair over the limit and one pair of each other pack entry, with no lane pair", () => {
    expect(plan.sentinels[0]).toEqual({ key: doneKey("x/s1", "rows+b"), group: "rows", reason: "smallest" });
    expect(plan.sentinels.filter((s) => s.group === "sky")).toHaveLength(1);
    expect(plan.sentinels.some((s) => s.group === "lane")).toBe(false);
    expect(oneRunPlan(casesOfRecords([...earlier].reverse()), { limitMs: ONE_RUN_LIMIT_MS, seed: "2026-12-22" })).toEqual(plan);
  });

  it("rotates the sentinel of a pack entry with the seed", () => {
    const keys = Array.from({ length: 20 }, (_, i) => oneRunPlan(casesOfRecords(earlier), { limitMs: ONE_RUN_LIMIT_MS, seed: `night-${i}` }).sentinels.find((s) => s.group === "sky")!.key);
    expect(new Set(keys).size).toBeGreaterThan(1);
  });

  it("gives the most minutes that the plan saves: a pack one time for each input, and no stage of a sentinel", () => {
    const none: OneRunPlan = { ...plan, sentinels: [] };
    // The packs of 90 s and 200 s, and the routes of 70 s, 100 s and 61 s.
    expect(oneRunSaving(earlier, none)).toEqual({ rows: 5, stages: 5, minutes: (90 + 200 + 70 + 100 + 61) / 60 });
    const one: OneRunPlan = { ...plan, sentinels: [{ key: doneKey("x/s1", "sky+b"), group: "sky", reason: "rotating" }] };
    expect(oneRunSaving(earlier, one)).toEqual({ rows: 5, stages: 3, minutes: (200 + 70 + 61) / 60 });
  });

  it("gives the sentinel pairs of one input", () => {
    const pairs = new Map([["cfg1", "rows+b"], ["cfg2", "rows+a"]]);
    const one: OneRunPlan = { ...plan, sentinels: [{ key: doneKey("x/s1", "cfg1"), group: "rows", reason: "smallest" }] };
    expect(secondRunRule(one, "x/s1", pairs)).toEqual({ limitMs: ONE_RUN_LIMIT_MS, sentinels: new Set(["rows+b"]) });
    expect(secondRunRule(one, "x/s2", pairs).sentinels).toEqual(new Set());
  });

  it("reads its own JSON, and refuses each other form", () => {
    expect(readOneRunPlan(JSON.parse(JSON.stringify(plan)))).toEqual(plan);
    for (const bad of [null, {}, { ...plan, schema: "other/1" }, { ...plan, limitMs: 0 }, { ...plan, sentinels: [null] }, { ...plan, sentinels: undefined }]) expect(() => readOneRunPlan(bad)).toThrow(/joint-one-run\/1/);
    expect(() => oneRunPlan([], { limitMs: 0, seed: "s" })).toThrow(RangeError);
  });

  it("takes half of the planned time of a plain config of a sweep round", () => {
    const configRun = (pack: string, more: object = {}): ConfigRun => ({ pack, router: "a", pair: `${pack}+a`, passes: 0, rounds: 0, ...more }) as ConfigRun;
    const runs = { c1: configRun("rows"), c2: configRun("sky", { lane: {} }), c3: configRun("sky", { iter: {} }) };
    expect(casesOfUnits([{ input: "x/s1", configs: ["c1", "c2", "c3"] }], runs, () => 130_000)).toEqual([{ key: doneKey("x/s1", "c1"), group: "rows", ms: 65_000 }]);
  });

  it("prints the first time against the second time for each packer, and nothing without a sentinel", () => {
    expect(secondRunLine([])).toBeUndefined();
    expect(secondRunLineOf(earlier)).toBeUndefined();
    const line = secondRunLine([{ group: "rows", firstMs: 100, secondMs: 80 }])!;
    expect(line).toContain("1 sentinel pairs");
    expect(line).toContain("rows");
    expect(line).toContain("0.80");
  });
});
