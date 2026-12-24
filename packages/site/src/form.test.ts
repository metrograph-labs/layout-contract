// The numbers of the forms: each position of a slider gives a number that the space takes.
import { checkConfig, type SpaceParam, type StrategySpace } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import manifestText from "../../joint/corpus/joint-v2/corpus.json?raw";
import highways from "../data/spaces/highways.json" with { type: "json" };
import packing from "../data/spaces/packing.json" with { type: "json" };
import { buildCatalog } from "./build-catalog.ts";
import { parseValue, sliderNumber, sliderPosition } from "./form.ts";

const catalog = buildCatalog(manifestText, { packing: "test", highways: "test", contract: "test" });
const spaces = [catalog.pack, catalog.route, catalog.lanes, packing.space, highways.space] as unknown as StrategySpace[];
const numbers: SpaceParam[] = spaces.flatMap((s) => s.stages.flatMap((stage) => stage.options.flatMap((o) => o.params.filter((p) => p.kind === "int" || p.kind === "real"))));

describe("sliderNumber", () => {
  it("gives a number that the space takes at each end and in the middle of each slider of the pages", () => {
    expect(numbers.length).toBeGreaterThan(1000);
    const bad: string[] = [];
    for (const p of numbers) {
      const step = p.step ?? (p.kind === "int" ? 1 : undefined);
      const log = p.scale === "log";
      const [low, high] = log ? [Math.log(p.min!), Math.log(p.max!)] : [p.min!, p.max!];
      const { when: _, ...param } = p;
      const space = { schema: "strategy-space/1", engine: "test", version: "0", stages: [{ name: "s", options: [{ id: "o", params: [param] }] }] } as unknown as StrategySpace;
      for (const at of [0, 0.25, 0.5, 0.75, 1]) {
        const value = sliderNumber(low + (high - low) * at, { min: p.min!, max: p.max!, log, ...(step === undefined ? {} : { step }) });
        for (const b of checkConfig(space, { space: "test", stages: { s: { option: "o", params: { [p.name]: value } } } })) bad.push(`${p.name} at ${at}: ${b.detail}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("stays below a limit that is not on the grid of the step, and keeps a limit with 4 digits", () => {
    expect(sliderNumber(0.99, { min: 0.5, max: 0.99, step: 0.05, log: false })).toBe(0.95);
    expect(sliderNumber(Math.log(4096), { min: 1, max: 4096, log: true })).toBe(4096);
  });
});

describe("the text of a number box", () => {
  it("gives no number and no position for an empty box", () => {
    expect(parseValue("int", "", false)).toBeNaN();
    expect(parseValue("real", " ", false)).toBeNaN();
    expect(parseValue("int", "0", false)).toBe(0);
    expect(sliderPosition("", false)).toBeUndefined();
    expect(sliderPosition("0", true)).toBeUndefined();
    expect(sliderPosition("0", false)).toBe(0);
  });
});
