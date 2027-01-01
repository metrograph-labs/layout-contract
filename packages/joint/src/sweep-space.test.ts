// The spaces of a sweep by name: the name of an epoch gives its space, and a whole night plans and races on the space of the engines.
import { configId, type LayoutRecord, type StrategyConfig, type StrategySpace } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import { engineAdapter, engineJointSpace } from "./engine-space.ts";
import { applyRecords, checkStateSpace, emptyState, type NightPlan, planDesign, planRound1, planRound2, raceNight, statusCounts, type SweepState } from "./night.ts";
import { PORTFOLIO_ROUTER } from "./runner.ts";
import { adapterOf, BENCH_ADAPTER, BENCH_SPACE_VERSION, configRun, JOINT_SPACE, withAdapter } from "./space.ts";
import { armWithNoPoint, checkSweepSpace, ENGINE_SPACE_VERSION, epochNameOf, readSweepSpace, spaceNameOf, spaceOfState, SWEEP_SPACE, SWEEP_SPACES, sweepSpace, sweepSpaceVersion } from "./sweep-space.ts";
import { BASELINE_ARM, drawOf, sampleConfigs, type SweepInput } from "./sweep.ts";

const VERSIONS = { packing: "0.21.1", highways: "0.23.2" };
const ENGINES = sweepSpace("engines");

/** The inputs of a test: 8 specs with 3 seeds each. */
const INPUTS: SweepInput[] = ["a", "b", "c", "d", "e", "f", "g", "h"].flatMap((s) =>
  [1, 2, 3].map((seed) => ({ id: `test/${s}.k/s${seed}`, hash: `h-${s}-${seed}`, spec: `test/${s}.k`, kind: "cards", seed, stress: false, boxes: 20, edges: 19 })),
);

/**
 * This function gives the space of the engines with a config for each name of the baseline arm.
 * A name of the router `portfolio` with no point gets the config of its pair with `corners`, or a sampled config when that config is taken.
 * Thus the test has the same meaning before and after the version of `highways` with that point.
 */
function engineSpaceForNight(): StrategySpace {
  const named: Record<string, StrategyConfig> = { ...ENGINES.named };
  const used = new Set(BASELINE_ARM.flatMap((name) => (named[name] === undefined ? [] : [configId(ENGINES, named[name])])));
  const spare = sampleConfigs({ n: 8, seed: 7, known: new Set() }, ENGINES);
  for (const name of armWithNoPoint(ENGINES)) {
    const config = [named[name.replace(PORTFOLIO_ROUTER, "corners")], ...spare].find((c) => c !== undefined && !used.has(configId(ENGINES, c)))!;
    named[name] = config;
    used.add(configId(ENGINES, config));
  }
  return withAdapter({ ...ENGINES, named }, engineAdapter());
}

/** This function gives a record for each pair of a plan. The fill comes from the id of the config, so each run gives the same values. */
function recordsOf(plan: NightPlan): LayoutRecord[] {
  return plan.plan.units.flatMap((u) =>
    u.configs.map((strategy) => {
      const fill = 0.3 + (Number.parseInt(strategy.slice(0, 6), 16) % 97) / 200 + u.input.length / 1000;
      return { strategy, input: u.input, seed: 1, ms: 5, measures: { "joint.fill": fill, "route.cap.1.25": 0, "pack.overflow.excessArea": 0, "joint.spill": 0, "joint.straight.crossings": 0, "route.crossings": 3 }, hard: {} } as unknown as LayoutRecord;
    }),
  );
}

describe("the spaces of a sweep", () => {
  it("has the space of the engines as its default, so each night searches the two engine spaces", () => {
    expect([SWEEP_SPACE, sweepSpace() === ENGINES, sweepSpaceVersion()]).toEqual(["engines", true, ENGINE_SPACE_VERSION]);
    expect(epochNameOf("joint-v2", VERSIONS)).toBe("joint-v2_packing-0.21.1_highways-0.23.2_space-engines-1");
  });

  it("reads the name of a space, and refuses another name", () => {
    expect([undefined, ...SWEEP_SPACES].map(readSweepSpace)).toEqual([SWEEP_SPACE, "bench", "engines"]);
    expect(() => readSweepSpace("engine")).toThrow(new RangeError('The space of a sweep is one of bench, engines, not "engine".'));
  });

  it("gives the space of a state from the name of its epoch, and each older epoch has the bench space", () => {
    for (const name of SWEEP_SPACES) {
      const epoch = epochNameOf("joint-v2", VERSIONS, name);
      expect([spaceNameOf({ epoch }), spaceOfState({ epoch })]).toEqual([name, sweepSpace(name)]);
    }
    for (const epoch of ["joint-v2_packing-0.12.0_highways-0.9.1_space-bench-1", "old_space-1", "no-version", "engines-1", "engines-corpus_space-bench-3"]) expect(spaceNameOf({ epoch }), epoch).toBe("bench");
    // An epoch of the engine space keeps its space after a later version.
    expect(spaceNameOf({ epoch: "joint-v2_packing-1.0.0_highways-1.0.0_space-engines-12" })).toBe("engines");
    expect(ENGINE_SPACE_VERSION).not.toBe(BENCH_SPACE_VERSION);
  });

  it("gives each space its adapter and its draw, so no caller names them", () => {
    expect(adapterOf(JOINT_SPACE)).toBe(BENCH_ADAPTER);
    expect([drawOf(JOINT_SPACE), drawOf(ENGINES)]).toEqual(["reject", "walk"]);
    const [config] = sampleConfigs({ n: 1, seed: 3, known: new Set() }, ENGINES);
    expect(configRun(config!, ENGINES)).toEqual(configRun(config!, engineJointSpace(), engineAdapter()));
    // The bench adapter reads the stages of the bench, which this space does not have.
    expect(() => configRun(config!, ENGINES, BENCH_ADAPTER)).toThrow();
  });

  it("refuses the space of the engines while a name of the baseline arm has no config, and states the version that has it", () => {
    expect(() => checkSweepSpace("bench")).not.toThrow();
    const none = armWithNoPoint(ENGINES);
    expect(none.every((name) => name.includes(PORTFOLIO_ROUTER))).toBe(true);
    const epoch = epochNameOf("joint-v2", VERSIONS, "engines");
    if (none.length === 0) {
      expect(() => checkSweepSpace("engines")).not.toThrow();
      expect(emptyState(epoch, "joint-v2", INPUTS).epoch).toBe(epoch);
    } else {
      expect(() => checkSweepSpace("engines")).toThrow(/has no config for .*portfolio.* of the baseline arm.*from highways 0\.23\.2/);
      expect(() => emptyState(epoch, "joint-v2", INPUTS)).toThrow(/of the baseline arm, so the epoch .* cannot start/);
    }
  });
});

describe("a night on the space of the engines", () => {
  const space = engineSpaceForNight();
  const epoch = epochNameOf("test", VERSIONS, "engines");
  const options = { target: 60000, maxShards: 2, maxConfigs: 30, date: "2026-12-26", space };

  it("plans round 1, races, and plans round 2 with configs of the engines, through JSON as the jobs do", { timeout: 60_000 }, () => {
    let state: SweepState = emptyState(epoch, "test", INPUTS, space, options.date);
    checkStateSpace(state, space);
    const first = JSON.parse(JSON.stringify(planRound1(state, INPUTS, options))) as NightPlan;
    const fresh = Object.entries(state.configs).filter(([, c]) => c.status === "screened");
    expect(fresh.length).toBeGreaterThan(10);
    // A new config is a point of the engines: its stages are the stages of `packSpace` and `routeSpace`, not the entries of the bench.
    for (const [id, c] of fresh) {
      expect(configId(space, c.config)).toBe(id);
      expect(Object.keys(c.config.stages)).not.toContain("packing.entry");
    }
    const added = applyRecords(state, recordsOf(first), INPUTS, options.date, space);
    expect(added).toBe(first.plan.units.reduce((s, u) => s + u.configs.length, 0));
    state = JSON.parse(JSON.stringify(state)) as SweepState;
    // The space of a state after JSON is the same, so the plan of the race does not stop.
    checkStateSpace(state, space);
    const outcomes = raceNight(state, INPUTS, { date: options.date, space, runs: 100, draws: 100 });
    expect(outcomes.length).toBeGreaterThan(10);
    const second = planRound2(state, INPUTS, options);
    expect(second.plan.units.length).toBeGreaterThan(0);
    expect(applyRecords(state, recordsOf(second), INPUTS, options.date, space)).toBeGreaterThan(0);
    expect(statusCounts(state).baseline).toBe(BASELINE_ARM.length);
  });

  it("stops the plan of a state whose space changed, and names the version to change", () => {
    const state = emptyState(epoch, "test", INPUTS, space);
    checkStateSpace(state, space);
    expect(() => checkStateSpace(state, JOINT_SPACE)).toThrow(/takes a new ENGINE_SPACE_VERSION/);
  });

  it("refuses a Saltelli design, because a constraint does not permit each mix of two configs", () => {
    const state = emptyState(epoch, "test", INPUTS, space);
    expect(() => planDesign(state, INPUTS, { ...options, n: 4 })).toThrow(/needs a space with no constraints/);
  });
});
