import { describe, expect, it } from "vitest";
import { configId, STRATEGY_SPACE_SCHEMA, type StrategyConfig, type StrategySpace } from "@mark1russell7/layout-contract";
import { routeDrawSpace } from "@mark1russell7/highways";
import { optionFloor } from "@mark1russell7/rigor-statistics";
import { conditionText, FLOOR_DELTA, FLOOR_SIGMA, floorLines, floorReach, optionCounts, type OptionCount, rowConditions, STRATUM_SHARE, stageConditions, stageFloors, stratumTarget } from "./option-floor.ts";
import { JOINT_SPACE } from "./space.ts";
import { sampleConfigs } from "./sweep.ts";

const ROUTE = routeDrawSpace as unknown as StrategySpace;

/** A small space: a stage of 3 options, and an optional stage of 2 options. */
const SMALL: StrategySpace = {
  schema: STRATEGY_SPACE_SCHEMA,
  engine: "small",
  version: "0.0.1",
  stages: [
    { name: "a", options: [{ id: "x", params: [] }, { id: "y", params: [] }, { id: "z", params: [] }] },
    { name: "b", optional: true, options: [{ id: "p", params: [] }, { id: "q", params: [] }] },
  ],
};

/** This function gives a config of `SMALL`. */
function small(a: string, b: string | null): StrategyConfig {
  return { space: "small", stages: { a: { option: a }, b: b === null ? null : { option: b } } } as unknown as StrategyConfig;
}

/** This function gives the smallest count of the options of one stage. */
function smallest(configs: readonly StrategyConfig[], space: StrategySpace, stage: string): number {
  return Math.min(...optionCounts(configs, space).filter((r) => r.stage === stage).map((r) => r.count));
}

describe("the floor of each stage", () => {
  it("gives optionFloor with one test for each option of the stage", () => {
    const floors = stageFloors(JOINT_SPACE);
    for (const stage of JOINT_SPACE.stages) expect(floors[stage.name]).toBe(optionFloor({ sigma: FLOOR_SIGMA, delta: FLOOR_DELTA, tests: stage.options.length }));
    expect(floors).toEqual({ "packing.entry": 20, "highways.router": 19, "lanes.mode": 14 });
  });

  it("pins the floors of routeDrawSpace, and a larger difference gives lower floors", () => {
    const floors = stageFloors(ROUTE);
    expect(floors).toEqual({ grouping: 17, plugs: 18, routing: 25, gate: 16, "lane-order": 14, smoothing: 11, levels: 14, combine: 11 });
    // Flip: twice the difference needs fewer configs for each stage.
    const wide = stageFloors(ROUTE, { delta: 2 * FLOOR_DELTA });
    for (const stage of ROUTE.stages) expect(wide[stage.name]).toBeLessThan(floors[stage.name]!);
  });
});

describe("the way of a stage to its floor", () => {
  /** This function gives the rows of one stage from its counts. */
  const stage = (name: string, floor: number, counts: readonly number[]): OptionCount[] =>
    counts.map((count, i) => ({ stage: name, option: `o${i}`, count, uniform: counts.reduce((s, c) => s + c, 0) / counts.length, floor }));

  it("counts the nights at the rate of the option with the fewest configs", () => {
    // 4 configs in 2 nights: 2 a night, so 10 more configs need 5 nights.
    expect(floorReach(stage("a", 14, [4, 8, 20]), 2, 10)).toEqual([{ stage: "a", options: 3, floor: 14, low: { option: "o0", count: 4 }, under: 2, nights: 5, reads: "options" }]);
    expect(floorReach(stage("a", 14, [14, 15]), 3, 3)[0]).toMatchObject({ under: 0, nights: 0, reads: "options" });
    expect(floorReach(stage("a", 14, [0, 28]), 3, 30)[0]!.nights).toBe(Infinity);
  });

  it("reads families when the epoch ends before the floor, and nothing when two families do not fit", () => {
    // Each of 12 options has 2 configs after 1 night, so 6 after the 3 nights of an epoch. A family of 3 has 18.
    const slow = stage("a", 14, Array.from({ length: 12 }, () => 2));
    expect(floorReach(slow, 1, 3)[0]).toMatchObject({ nights: 6, reads: 3 });
    // Flip: a longer epoch reads each option.
    expect(floorReach(slow, 1, 7)[0]!.reads).toBe("options");
    expect(floorReach(slow.slice(0, 5), 1, 3)[0]!.reads).toBe("none");
    expect(floorReach(stage("a", 14, [0, 0]), 1, 3)[0]!.reads).toBe("none");
  });

  it("uses only the count so far when the length of an epoch is not known, or is over", () => {
    expect(floorReach(stage("a", 14, [13, 14]), 5)[0]!.reads).toBe("none");
    expect(floorReach(stage("a", 14, [13, 14]), 5, 3)).toEqual(floorReach(stage("a", 14, [13, 14]), 5));
    expect(() => floorReach([], 0)).toThrow(RangeError);
  });

  it("leaves out an option that the draw refuses, and names it below the table", () => {
    const rows = [...stage("a", 14, [0, 7, 14]), ...stage("b", 14, [0, 0])];
    const reach = floorReach(rows, 1, 3, new Set(["a=o0", "b=o0", "b=o1"]));
    expect(reach[0]).toEqual({ stage: "a", options: 2, floor: 14, low: { option: "o1", count: 7 }, under: 1, nights: 1, reads: "options", refused: ["o0"] });
    // A stage with only refused options keeps its row, and reads nothing.
    expect(reach[1]).toMatchObject({ stage: "b", options: 0, reads: "none", refused: ["o0", "o1"] });
    expect(floorLines(reach, 1, 3, SMALL).at(-1)).toBe("The table does not count these options, because no config in a sample of each packs an input of the screen: `a=o0`, `b=o0`, `b=o1`.");
    // Flip: with no refused option, the count 0 gives no end.
    expect(floorReach(rows, 1, 3)[0]).toMatchObject({ options: 3, nights: Infinity });
  });

  it("gives one table row for each stage, with what the stage reads", () => {
    const rows = [...stage("a", 14, Array.from({ length: 12 }, () => 2)), ...stage("b", 10, [0, 3])];
    const text = floorLines(floorReach(rows, 1, 3), 1, 3, SMALL).join("\n");
    expect(text).toContain("after 1 night of this epoch. The expected length of an epoch is 3 nights");
    expect(text).toContain("| a | 14 | 12 of 12 | 2 (`o0`) | 6 | families of 3 options | none |");
    expect(text).toContain("| b | 10 | 2 of 2 | 0 (`o0`) | not known, an option has no config | no comparison in this epoch | none |");
    expect(floorLines([], 1).join("\n")).toContain("No earlier epoch gives a length");
  });
});

describe("the condition of a row", () => {
  /** `SMALL` with 2 constraints: `x` removes the stage b, and `y` does not occur with `p`. */
  const tied: StrategySpace = {
    ...SMALL,
    constraints: [
      { if: { stage: "a", option: "x" }, then: { stage: "b", option: null } },
      { if: { stage: "a", option: "y" }, then: { not: { stage: "b", option: "p" } } },
    ],
  };

  it("names the options of the other stages that a config with the row can have", () => {
    expect(rowConditions(tied, "b", "p")).toEqual([{ stage: "a", options: ["z"] }]);
    expect(rowConditions(tied, "b", "q")).toEqual([{ stage: "a", options: ["y", "z"] }]);
    expect(rowConditions(tied, "a", "x")).toEqual([{ stage: "b", options: [null] }]);
    expect(rowConditions(tied, "a", "z")).toEqual([]);
    // Flip: with no constraint, no row has a condition.
    expect(rowConditions(SMALL, "b", "p")).toEqual([]);
  });

  it("gives a stage the condition that all its rows have", () => {
    expect(stageConditions(tied, "b")).toEqual([{ stage: "a", options: ["y", "z"] }]);
    // The option z of a permits each option of b, so the stage a has no condition.
    expect(stageConditions(tied, "a")).toEqual([]);
    const rows = [{ stage: "b", option: "p", count: 3, uniform: 3, floor: 2 }];
    expect(floorLines(floorReach(rows, 1), 1, undefined, tied).at(-1)).toContain("| a has `y` or `z` |");
  });

  it("finds that the levels of routeDrawSpace are behind sections, and the plugs behind corners", () => {
    expect(stageConditions(ROUTE, "levels")).toEqual([{ stage: "routing", options: ["sections"] }]);
    expect(stageConditions(ROUTE, "plugs")).toEqual([{ stage: "routing", options: ["corners"] }]);
    expect(conditionText(ROUTE, stageConditions(ROUTE, "gate"))).toBe("routing has 67 of its 84 choices");
    // The bench space has no constraint, so each of its rows reads all configs.
    for (const stage of JOINT_SPACE.stages) expect(stageConditions(JOINT_SPACE, stage.name)).toEqual([]);
  });

  it("is true for each config of a sample", () => {
    for (const config of sampleConfigs({ n: 60, seed: 3, known: new Set(), draw: "walk" }, ROUTE))
      for (const [stage, choice] of Object.entries(config.stages))
        if (choice !== null) for (const c of rowConditions(ROUTE, stage, choice.option)) expect(c.options, `${stage}=${choice.option}`).toContain(config.stages[c.stage]?.option ?? null);
  });
});

describe("the count of each option", () => {
  it("counts each option beside the uniform count, with 0 for an option that no config has", () => {
    const rows = optionCounts([small("x", "p"), small("x", null), small("y", "p")], SMALL, { a: 2, b: 2 });
    expect(rows).toEqual([
      { stage: "a", option: "x", count: 2, uniform: 1, floor: 2 },
      { stage: "a", option: "y", count: 1, uniform: 1, floor: 2 },
      { stage: "a", option: "z", count: 0, uniform: 1, floor: 2 },
      // The config with no option for b does not count for b.
      { stage: "b", option: "p", count: 2, uniform: 1, floor: 2 },
      { stage: "b", option: "q", count: 0, uniform: 1, floor: 2 },
    ]);
  });
});

describe("the target of the stratum", () => {
  const counts = (pairs: Record<string, number>): Map<string, number> => new Map(Object.entries(pairs));

  it("takes the stage nearest to full, and in it the option with the smallest count", () => {
    // The gap of a is 3 (0 + 1 + 2), the gap of b is 1 (0 + 1). So b goes first, with its option q.
    const c = counts({ "a=x": 2, "a=y": 1, "b=p": 2, "b=q": 1 });
    expect(stratumTarget(SMALL, c, { a: 2, b: 2 })).toEqual({ stage: "b", option: "q" });
    // With q at the floor, a is the only stage under it, and z has the smallest count.
    expect(stratumTarget(SMALL, counts({ "a=x": 2, "a=y": 1, "b=p": 2, "b=q": 2 }), { a: 2, b: 2 })).toEqual({ stage: "a", option: "z" });
  });

  it("skips the named options, and gives no target when each option is at its floor", () => {
    const c = counts({ "a=x": 2, "a=y": 1, "b=p": 2, "b=q": 1 });
    expect(stratumTarget(SMALL, c, { a: 2, b: 2 }, new Set(["b=q"]))).toEqual({ stage: "a", option: "z" });
    expect(stratumTarget(SMALL, counts({ "a=x": 2, "a=y": 2, "a=z": 2, "b=p": 2, "b=q": 2 }), { a: 2, b: 2 })).toBeUndefined();
  });
});

describe("a sample with a stratum", () => {
  it("gives the same sample as before with no stratum and with a share of 0, and refuses a share outside 0 to 1", () => {
    const known = new Set<string>();
    const ids = (xs: readonly StrategyConfig[]): string[] => xs.map((x) => configId(JOINT_SPACE, x));
    const none = sampleConfigs({ n: 20, seed: 20261028, known });
    expect(ids(sampleConfigs({ n: 20, seed: 20261028, known, stratum: { share: 0, floors: stageFloors() } }))).toEqual(ids(none));
    expect(() => sampleConfigs({ n: 20, seed: 1, known, stratum: { share: 1.5, floors: {} } })).toThrow("The share of the stratum is from 0 to 1, not 1.5.");
  });

  it("takes the count of the stratum picks from picks, by default round(share * n), and refuses picks outside 0 to n", () => {
    const known = new Set<string>();
    const ids = (xs: readonly StrategyConfig[]): string[] => xs.map((x) => configId(JOINT_SPACE, x));
    const floors = stageFloors();
    const none = ids(sampleConfigs({ n: 20, seed: 20261028, known }));
    const byShare = ids(sampleConfigs({ n: 20, seed: 20261028, known, stratum: { share: STRATUM_SHARE, floors } }));
    expect(ids(sampleConfigs({ n: 20, seed: 20261028, known, stratum: { share: STRATUM_SHARE, floors, picks: 5 } }))).toEqual(byShare);
    // Flip: 0 picks give the sample with no stratum, and the default of 5 picks does not.
    expect(ids(sampleConfigs({ n: 20, seed: 20261028, known, stratum: { share: STRATUM_SHARE, floors, picks: 0 } }))).toEqual(none);
    expect(byShare).not.toEqual(none);
    expect(() => sampleConfigs({ n: 20, seed: 1, known, stratum: { share: 0.25, floors, picks: 21 } })).toThrow("The picks of the stratum are an integer from 0 to 20, not 21.");
    expect(() => sampleConfigs({ n: 20, seed: 1, known, stratum: { share: 0.25, floors, picks: 2.5 } })).toThrow("The picks of the stratum are an integer from 0 to 20, not 2.5.");
  });

  it("gives the joint space a sample of the full count with a stratum, and none of the known configs", () => {
    const known = new Set(sampleConfigs({ n: 10, seed: 5, known: new Set() }).map((c) => configId(JOINT_SPACE, c)));
    const out = sampleConfigs({ n: 40, seed: 20261105, known, stratum: { share: STRATUM_SHARE, floors: stageFloors() } });
    expect(out).toHaveLength(40);
    for (const c of out) expect(known.has(configId(JOINT_SPACE, c))).toBe(false);
  });

  // The counts are for `highways` 0.23.2. They stay the same in 0.26.0, because `routeDrawSpace` leaves out each router that came later. With 0.15.0, the stratum gave 11 configs to the smallest option of `levels`.
  // The floors of the read of 2026-12-25 are higher, so 216 picks do not take `levels` to its floor. 324 picks do.
  // Local time of the samples: approximately 3 s. The limit has a margin for a slow shared runner.
  it("pins the smallest counts of levels and grouping in a routeDrawSpace sample of 216 picks", { timeout: 30000 }, () => {
    const floors = stageFloors(ROUTE);
    const base = { n: 216, seed: 20261105, known: new Set<string>(), draw: "walk" } as const;
    const withStratum = sampleConfigs({ ...base, stratum: { share: STRATUM_SHARE, floors } }, ROUTE);
    expect(withStratum).toHaveLength(216);
    expect(smallest(withStratum, ROUTE, "levels")).toBe(8);
    // The version 0.23.2 has 84 routers, so the walk gives fewer picks to the configs with a grouping.
    expect(smallest(withStratum, ROUTE, "grouping")).toBe(2);
    const larger = sampleConfigs({ ...base, n: 324, stratum: { share: STRATUM_SHARE, floors } }, ROUTE);
    expect(smallest(larger, ROUTE, "levels")).toBeGreaterThanOrEqual(floors["levels"]!);
    // Flip: with no stratum, the walk balances only the largest stage, and levels has fewer configs.
    const without = sampleConfigs(base, ROUTE);
    expect(smallest(without, ROUTE, "levels")).toBe(3);
    expect(smallest(without, ROUTE, "grouping")).toBe(1);
  });
});
