// The joint space of the published spaces of the two engines: its names, its adapter and its records.
import { checkConfig, checkSpace, enumerateSpace, type LayoutInput, type LayoutRecord, type StrategySpace } from "@mark1russell7/layout-contract";
import { ROUTE_SPACE_NOT_DRAWN, routeSpace } from "@mark1russell7/highways";
import { packSpace } from "@mark1russell7/packing";
import { describe, expect, it } from "vitest";
import { jointInput, jointSpecs, SET } from "./corpus.ts";
import { benchPackPoints, benchRoutePoints, configsWithNoPoint, engineAdapter, engineJointSpace } from "./engine-space.ts";
import { PACK_ENTRIES, PORTFOLIO_ROUTER, routeConfigEntry, routerEntryOf, routerOf, ROUTERS, runInput } from "./runner.ts";
import { configRun, type ConfigRun, entriesOfRuns, JOINT_SPACE, LANE_STAGE } from "./space.ts";

const SPACE = engineJointSpace();
const ADAPTER = engineAdapter();
const ROUTE_SPACE = routeSpace as unknown as StrategySpace;

/** This function gives the first input of `joint-v1` with 5 to 30 boxes, an edge or more and a rectangle container of fixed size. Most packers of `packSpace` refuse a container of free area. */
function smallInput(): LayoutInput {
  for (const spec of jointSpecs(SET)) {
    const { input } = jointInput(spec, spec.seeds[0]!, SET);
    if (input.container?.fixed === "size" && input.container.shape === undefined && input.boxes.length >= 5 && input.boxes.length <= 30 && (input.edges?.length ?? 0) > 0) return input;
  }
  throw new RangeError("joint-v1 has no small input.");
}

/** This function runs one config on an input, as a unit of the sweep does. */
function runOfConfig(input: LayoutInput, run: ConfigRun): LayoutRecord {
  const plain = run.lane === undefined && run.iter === undefined;
  const records = runInput(input, undefined, { ...entriesOfRuns([run]), pairs: plain ? [run.pair] : [], lanes: run.lane === undefined ? [] : [run.lane], iterate: run.iter === undefined ? [] : [run.iter] });
  const record = records.find((r) => r.strategy === run.pair);
  if (record === undefined) throw new RangeError(`The runner gave no record for ${run.pair}.`);
  return record;
}

describe("the joint space of the two engine spaces", () => {
  it("has no break, and has each stage of the two spaces and the stage of the lanes", () => {
    expect(checkSpace(SPACE)).toEqual([]);
    const parts = [packSpace as unknown as StrategySpace, ROUTE_SPACE].flatMap((part) => part.stages.map((stage) => `${part.engine}.${stage.name}`));
    expect(SPACE.stages.map((stage) => stage.name)).toEqual([...parts, LANE_STAGE]);
  });

  it("leaves out each router that highways does not draw, and keeps each other router", () => {
    const optionsOf = (space: StrategySpace, name: string): readonly string[] => space.stages.find((stage) => stage.name === name)!.options.map((option) => option.id);
    const routing = optionsOf(SPACE, "highways.routing");
    const notDrawn = Object.keys(ROUTE_SPACE_NOT_DRAWN);
    expect(notDrawn.length).toBeGreaterThan(0);
    expect(notDrawn.filter((id) => routing.includes(id))).toEqual([]);
    expect(optionsOf(ROUTE_SPACE, "routing").filter((id) => !routing.includes(id)).sort()).toEqual([...notDrawn].sort());
  });

  it("names each config of the bench, also the configs with the router portfolio", () => {
    expect(Object.keys(benchPackPoints())).toEqual(PACK_ENTRIES.map((e) => e.id));
    expect(ROUTERS.filter((r) => benchRoutePoints()[r] === undefined)).toEqual([]);
    const all = Object.keys(JOINT_SPACE.named!);
    expect(all).toHaveLength(336);
    // The router portfolio has 20 pairs, 9 lane pairs and 9 iteration pairs. Before `highways` 0.23.2, these 38 configs had no point.
    expect(all.filter((name) => name.endsWith(`+${PORTFOLIO_ROUTER}`))).toHaveLength(38);
    expect(configsWithNoPoint(SPACE)).toEqual([]);
    expect(Object.keys(SPACE.named!)).toHaveLength(336);
    for (const [name, config] of Object.entries(SPACE.named!)) expect(checkConfig(SPACE, config), name).toEqual([]);
  });

  it("gives the point of each router of the bench the node limit of that router, so a large graph is a skip and not a long run", () => {
    for (const [name, point] of Object.entries(benchRoutePoints())) expect(routerOf(routeConfigEntry(point)).maxNodes, name).toBe(routerOf(routerEntryOf(name)).maxNodes);
  });

  it("gives each named config the run of the bench: the same pair id, lanes and rounds, and no entry of its own", () => {
    for (const [name, config] of Object.entries(SPACE.named!)) expect(configRun(config, SPACE, ADAPTER), name).toEqual(configRun(JOINT_SPACE.named![name]!));
    expect(entriesOfRuns(Object.values(SPACE.named!).map((c) => configRun(c, SPACE, ADAPTER)))).toEqual({});
  });

  it("runs seeded new configs through their entries, with a record for each", () => {
    const input = smallInput();
    const configs = enumerateSpace(SPACE, { mode: "sample", n: 12, seed: 20261222, draw: "walk" });
    const runs = configs.map((c) => configRun(c, SPACE, ADAPTER));
    // The plan of a round goes through JSON, so a run and its entries are plain data.
    expect(JSON.parse(JSON.stringify(runs))).toEqual(runs);
    const entries = entriesOfRuns(runs);
    expect(entries.packs!.length).toBeGreaterThan(PACK_ENTRIES.length);
    expect(entries.routers!.length).toBeGreaterThan(ROUTERS.length);
    let good = 0;
    for (const [i, run] of runs.entries()) {
      const record = runOfConfig(input, run);
      // A point can refuse an input. It gives a skip with a reason, and the unit continues.
      if (record.skipped === undefined) good += 1;
      else expect(record.skipped, run.pair).toMatch(/\S/);
      expect(run.passes > 0 || run.rounds > 0, run.pair).toBe((configs[i]!.stages[LANE_STAGE] ?? null) !== null);
    }
    expect(good).toBeGreaterThan(0);
  }, 120_000);
});
