import { random } from "@mark1russell7/rigor-generators";
import type { StrategyConfig } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import { type ConfigValue, spreadLine, spreadRead } from "./option-spread.ts";
import { FLOOR_DELTA, FLOOR_SIGMA } from "./option-floor.ts";
import { JOINT_SPACE } from "./space.ts";
import { sampleConfigs } from "./sweep.ts";

const ROUTER = "highways.router";
const routers = JOINT_SPACE.stages.find((s) => s.name === ROUTER)!.options.map((o) => o.id);

/** This function gives configs of the joint space with a known spread: the router `i` adds `step * i`, a lane pass adds 0.05, and each value has a normal noise. */
function drawn(n: number, step: number, sigma: number, seed = "spread"): ConfigValue[] {
  const noise = random(seed);
  return sampleConfigs({ n, seed: 7, known: new Set() }).map((config: StrategyConfig) => ({
    config,
    value: step * routers.indexOf(config.stages[ROUTER]!.option) + (config.stages["lanes.mode"] === null ? 0 : 0.05) + (sigma === 0 ? 0 : noise.normal(0, sigma)),
  }));
}

describe("the spread of a config value", () => {
  it("is 0 for an additive score, and the difference is half of the range of the routers", () => {
    const read = spreadRead(drawn(300, 0.01, 0))!;
    expect(read.configs).toBe(300);
    expect(read.sigma).toBeCloseTo(0, 9);
    // The effects are 0, 0.01, 0.02 and so on, so the quarters are half of the whole range apart.
    expect(read.ranges[ROUTER]).toBeCloseTo((0.01 * (routers.length - 1)) / 2, 9);
    expect(read.delta).toBeCloseTo(read.ranges[ROUTER]! / 2, 12);
    expect(read.ranges["packing.entry"]).toBeCloseTo(0, 9);
  });

  it("is the noise of the values, not their whole spread", () => {
    const read = spreadRead(drawn(400, 0.01, 0.02))!;
    expect(read.sigma).toBeGreaterThan(0.018);
    expect(read.sigma).toBeLessThan(0.022);
  });

  it("does not read a set of configs that is too small for each effect", () => {
    expect(spreadRead([])).toBeUndefined();
    expect(spreadRead(drawn(12, 0.01, 0.02))).toBeUndefined();
    expect(spreadLine(spreadRead([]))).toBe(`The floors use the spread ${FLOOR_SIGMA} and the difference ${FLOOR_DELTA}. The configs of this epoch are too few for a new read.`);
  });

  it("goes on the page of the night beside the values in use, with the floors of each", () => {
    const text = spreadLine({ configs: 216, sigma: 0.0243, ranges: { [ROUTER]: 0.0778 }, delta: 0.0389 });
    expect(text).toContain("The floors use the spread 0.026 and the difference 0.0339: packing.entry 20, highways.router 19, lanes.mode 14.");
    // These are the values of the read of 2026-11-05 and its floors.
    expect(text).toContain("The 216 configs of this epoch have the spread 0.0243 and the difference 0.0389, which give packing.entry 14, highways.router 14, lanes.mode 10.");
  });
});
