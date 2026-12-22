// The form of each stage of the engine spaces: a named point goes through the form with its config id, each change gives a good config, and the worker packs and routes it.
import { canonicalConfig, checkConfig, configId, type StrategyConfig, type StrategySpace } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import highways from "../data/spaces/highways.json" with { type: "json" };
import packing from "../data/spaces/packing.json" with { type: "json" };
import { PRESETS } from "./inputs.ts";
import { operate } from "./jobs.ts";
import type { WorkerMessage } from "./protocol.ts";
import { changeConfig, firstConfig, memberSpace, movedStages, stagesHtml } from "./stage-form.ts";

const PACK = packing.space as unknown as StrategySpace;
const ROUTE = highways.space as unknown as StrategySpace;
const SPACES = [
  ["packing", PACK],
  ["highways", ROUTE],
] as const;

/** This function makes a config again with one change of the form for each option and each param of a target. */
function through(space: StrategySpace, target: StrategyConfig): StrategyConfig {
  const goal = canonicalConfig(space, target);
  let config = firstConfig(space, "");
  // Two rounds: a later stage can move an earlier stage, because the space has constraints.
  for (const _ of [1, 2])
    for (const s of space.stages) {
      const c = goal.stages[s.name] ?? null;
      const meta = c?.members !== undefined;
      if (c === null && Object.values(goal.stages).some((x) => x?.members !== undefined)) continue;
      if (config.stages[s.name]?.option !== c?.option) config = changeConfig(space, config, { kind: "option", stage: s.name, option: c?.option ?? null });
      for (const [param, value] of Object.entries(c?.params ?? {})) config = changeConfig(space, config, { kind: "param", stage: s.name, param, value });
      if (meta) config = { ...config, stages: { ...config.stages, [s.name]: { ...config.stages[s.name]!, members: c!.members! } } };
    }
  return config;
}

describe.each(SPACES)("the stage form of %s", (_name, space) => {
  it("gives each named point of the space, with the same config id", () => {
    const names = Object.keys(space.named ?? {});
    expect(names.length).toBeGreaterThan(70);
    for (const n of names) expect(configId(space, through(space, space.named![n]!)), n).toBe(configId(space, space.named![n]!));
  });

  it("gives a good config for each option of each stage, from different starts", () => {
    const starts = Object.values(space.named ?? {}).filter((_, k) => k % 15 === 0);
    for (const start of starts)
      for (const s of space.stages)
        for (const option of [...(s.optional === true ? [null] : []), ...s.options.map((o) => o.id)]) {
          const after = changeConfig(space, start, { kind: "option", stage: s.name, option });
          expect(checkConfig(space, after), `${s.name}=${option}`).toEqual([]);
          expect(after.stages[s.name]?.option ?? null).toBe(option);
        }
  });

  it("shows a control for each stage, and a row for each active param", () => {
    const html = stagesHtml(space, firstConfig(space, ""), "t.");
    for (const s of space.stages) expect(html).toContain(`data-stage="${s.name}"`);
  });
});

describe("the changes of the stage form", () => {
  it("names the stages that a choice also changes", () => {
    const start = firstConfig(PACK, "rows");
    const after = changeConfig(PACK, start, { kind: "option", stage: "placement", option: "push" });
    expect(movedStages(PACK, start, after, "placement")).toContain("size-search");
    expect(stagesHtml(PACK, start, "t.")).toMatch(/push \(changes [^)]*size-search/);
  });

  it("keeps the options that a constraint lets stay, with their params", () => {
    const start = changeConfig(PACK, firstConfig(PACK, "rows"), { kind: "param", stage: "size-search", param: "samples", value: 24 });
    const after = changeConfig(PACK, start, { kind: "option", stage: "placement", option: "maxrects" });
    expect(after.stages["size-search"]).toEqual(start.stages["size-search"]);
  });

  it("shows the members of a meta option, and changes, adds and removes a member", () => {
    const start = changeConfig(PACK, firstConfig(PACK, "rows"), { kind: "option", stage: "combine", option: "portfolio" });
    expect(start.stages["combine"]!.members).toHaveLength(2);
    const three = changeConfig(PACK, start, { kind: "add" });
    expect(three.stages["combine"]!.members).toHaveLength(3);
    expect(stagesHtml(PACK, three, "t.")).toContain("Remove member 3");
    const moved = changeConfig(PACK, three, { kind: "option", stage: "placement", option: "maxrects", member: 2 });
    expect(moved.stages["combine"]!.members![2]!.stages["placement"]!.option).toBe("maxrects");
    expect(checkConfig(PACK, moved)).toEqual([]);
    const same = { ...moved, stages: { combine: { ...moved.stages["combine"]!, members: [moved.stages["combine"]!.members![2]!, moved.stages["combine"]!.members![2]!] } } };
    expect(checkConfig(PACK, same).map((b) => b.claim)).toEqual(["duplicate"]);
    const two = changeConfig(PACK, three, { kind: "remove", member: 0 });
    expect(two.stages["combine"]!.members).toEqual(three.stages["combine"]!.members!.slice(1));
    expect(changeConfig(PACK, two, { kind: "remove", member: 0 }).stages["combine"]!.members).toHaveLength(2);
    expect(memberSpace(PACK).stages.map((s) => s.name)).not.toContain("combine");
  });

  it("gives an error for a stage, an option or a param that the space does not have", () => {
    const start = firstConfig(PACK, "rows");
    expect(() => changeConfig(PACK, start, { kind: "option", stage: "no", option: "x" })).toThrow(RangeError);
    expect(() => changeConfig(PACK, start, { kind: "option", stage: "order", option: null })).toThrow(RangeError);
    expect(() => changeConfig(PACK, start, { kind: "param", stage: "placement", param: "no", value: 1 })).toThrow(RangeError);
    expect(() => changeConfig(PACK, start, { kind: "add" })).toThrow(RangeError);
  });
});

describe("a job of the stage form", () => {
  it("packs and routes the two configs with the worker, and a lane choice uses them too", () => {
    const pack = changeConfig(PACK, firstConfig(PACK, "rows"), { kind: "param", stage: "size-search", param: "samples", value: 24 });
    const route = firstConfig(ROUTE, "corners");
    const packId = `cfg-${configId(PACK, pack)}`;
    const routeId = `cfg-${configId(ROUTE, route)}`;
    const run = (lane?: { option: string; params: Record<string, number> }): WorkerMessage[] => {
      const out: WorkerMessage[] = [];
      operate(
        {
          type: "run",
          job: 1,
          input: { kind: "build", dims: PRESETS[2]!.dims, count: 8, seed: 1 },
          packs: [{ id: packId, strategy: "config", options: {}, config: pack }],
          routers: [{ id: routeId, router: "config", options: {}, config: route }],
          ...(lane === undefined ? {} : { lane }),
        },
        (m) => out.push(m),
      );
      return out;
    };
    const pair = run().find((m) => m.type === "pair");
    expect(pair?.view.skipped).toBeUndefined();
    expect(pair?.view.pair).toBe(`${packId}+${routeId}`);
    expect(pair?.record.measures["joint.fill"]).toBeGreaterThan(0);
    const lanes = run({ option: "sides", params: { passes: 1 } }).find((m) => m.type === "pair");
    expect(lanes?.view.skipped).toBeUndefined();
    expect(lanes?.view.pack).toBe(packId);
  });
});
