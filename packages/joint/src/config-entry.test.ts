// The pack entries with a config of `packSpace` and the router entries with a config of `routeSpace` (roadmap item L148, step 7).
// A pack entry packs with `packConfig`, and a router entry routes with `routeConfig`.
// The test pins that the config of a registry entry gives the records of that entry, and that a refusal of `packConfig` is a skip.
import { configId, type LayoutInput, type LayoutRecord, type StrategyConfig, type StrategySpace } from "@mark1russell7/layout-contract";
import { configOfMember, routeSpace } from "@mark1russell7/highways";
import { configOfStrategy, packSpace } from "@mark1russell7/packing";
import { describe, expect, it } from "vitest";
import { packFacts, packProbe } from "./carry-probe.ts";
import { jointInput, jointSpecs, SET } from "./corpus.ts";
import { CONFIG_ID_PREFIX, CONFIG_PACK, CONFIG_ROUTER, configEntry, fullOptions, PACK_ENTRIES, readsLinks, routeConfigEntry, routerEntryOf, routerOf, runInput, type PackEntry } from "./runner.ts";

/** The strategy space of `packing`, with the type of `layout-contract`. */
const SPACE = packSpace as unknown as StrategySpace;

/** The strategy space of `highways`, with the type of `layout-contract`. */
const ROUTES = routeSpace as unknown as StrategySpace;

/** The routers of the node limit test: a router with a limit, a router with none, a highway strategy, and a member form with a gate. */
const ROUTERS_WITH_POINT: readonly string[] = ["straight", "corners", "hw:diffusion", "w2a:shared-ways+stretch"];

/** The registry entries of the test: single strategies, a graph order, and two meta strategies. */
const IDS: readonly string[] = ["rows", "skyline", "shelf-next", "maxrects-bl", "rows-graph-bfs", "select", "pack"];

/** The largest count of boxes of an input of the test. */
const MAX_BOXES = 30;

/** The count of inputs of `joint-v1` in the test. */
const INPUT_COUNT = 4;

/** The routers of the test. */
const ROUTERS: readonly string[] = ["straight", "corners"];

/** This function gives the registry entry with an id. */
function entryOf(id: string): PackEntry {
  const entry = PACK_ENTRIES.find((e) => e.id === id);
  if (entry === undefined) throw new RangeError(`There is no pack entry "${id}".`);
  return entry;
}

/** This function gives the config of `packSpace` of a registry entry. */
function pointOf(entry: PackEntry): StrategyConfig {
  const point = configOfStrategy(entry.strategy, entry.options);
  if (!point.ok) throw new RangeError(`The entry "${entry.id}" has no point: ${point.reason}`);
  return point.config;
}

/** This function gives the config of `routeSpace` of a router of the bench. */
function routePoint(router: string): StrategyConfig {
  const named = ROUTES.named?.[router];
  if (named !== undefined) return named;
  const member = configOfMember(router);
  if (!member.ok) throw new RangeError(`The router "${router}" has no point: ${member.reason}`);
  return member.config as StrategyConfig;
}

/** This function gives the first inputs of `joint-v1` with at most `MAX_BOXES` boxes, each with the first seed of its spec. */
function testInputs(): LayoutInput[] {
  const out: LayoutInput[] = [];
  for (const spec of jointSpecs(SET)) {
    const { input } = jointInput(spec, spec.seeds[0]!, SET);
    if (input.boxes.length <= MAX_BOXES) out.push(input);
    if (out.length === INPUT_COUNT) break;
  }
  return out;
}

/** This function gives the facts that a config entry and its registry entry share. These are the hashes, the skip and the measures without the times. */
function sameFacts(record: LayoutRecord): Record<string, unknown> {
  const measures = Object.fromEntries(Object.entries(record.measures).filter(([key]) => !key.endsWith(".ms") && !key.startsWith("time.")));
  return { input: record.input, outputHash: record.outputHash, skipped: record.skipped, hard: record.hard, measures };
}

describe("a pack entry with a config of packSpace", () => {
  const inputs = testInputs();

  it("has the canonical config, the strategy CONFIG_PACK, no options, and an id from configId", () => {
    const point = pointOf(entryOf("skyline"));
    const entry = configEntry(point);
    expect(entry.strategy).toBe(CONFIG_PACK);
    expect(entry.options).toEqual({});
    expect(entry.id).toBe(`${CONFIG_ID_PREFIX}${configId(SPACE, point)}`);
    expect(entry.id).toMatch(/^cfg-[0-9a-f]{16}$/);
    expect(configEntry(point, "my-skyline").id).toBe("my-skyline");
    expect(fullOptions(entry)).toEqual({ config: entry.config });
  });

  it("refuses a config with a break, and an id with the pair separator", () => {
    expect(() => configEntry({ space: SPACE.engine, stages: { placement: { option: "no-such-placement" } } })).toThrow(RangeError);
    expect(() => configEntry(pointOf(entryOf("rows")), "rows+corners")).toThrow(/pair separator/);
  });

  it("reads the links only for a config with a graph order", () => {
    expect(readsLinks(configEntry(pointOf(entryOf("rows-graph-bfs"))))).toBe(true);
    expect(readsLinks(configEntry(pointOf(entryOf("rows"))))).toBe(false);
    expect(readsLinks(configEntry(pointOf(entryOf("select"))))).toBe(false);
  });

  it("gives the records of its registry entry on each input, with the config in the options of the record", () => {
    expect(inputs).toHaveLength(INPUT_COUNT);
    for (const id of IDS) {
      const named = entryOf(id);
      const config = configEntry(pointOf(named));
      for (const input of inputs) {
        const a = runInput(input, undefined, { packs: [named], routers: ROUTERS });
        const b = runInput(input, undefined, { packs: [config], routers: ROUTERS });
        expect(b.map((r) => r.strategy)).toEqual(ROUTERS.map((router) => `${config.id}+${router}`));
        expect(b.map(sameFacts), `${id} ${input.id}`).toEqual(a.map(sameFacts));
        for (const r of b) {
          expect(r.options["packStrategy"]).toBe(CONFIG_PACK);
          expect(r.options["packOptions"]).toEqual({ config: config.config });
        }
      }
    }
  });

  it("gives the pack probe and the pack facts of the carry from the config", () => {
    const named = entryOf("maxrects-bl");
    const config = configEntry(pointOf(named));
    for (const input of inputs) expect(packProbe(config, input, undefined), input.id).toBe(packProbe(named, input, undefined));
    expect(packFacts([config]).get(config.id)).toEqual({ strategy: CONFIG_PACK, options: { config: config.config } });
  });

  it("skips a pair when packConfig refuses the shape kinds of the input", () => {
    const point = configOfStrategy("hole-degree", {});
    expect(point.ok).toBe(true);
    if (!point.ok) return;
    const [record] = runInput(inputs[0]!, undefined, { packs: [configEntry(point.config)], routers: ["straight"] });
    expect(record?.skipped).toMatch(/^The strategy does not support itemShape /);
  });
});

describe("a router entry with a config of routeSpace", () => {
  it("has the canonical config, the router CONFIG_ROUTER, no options, and an id from configId", () => {
    const point = routePoint("corners");
    const entry = routeConfigEntry(point);
    expect([entry.router, entry.options, entry.id]).toEqual([CONFIG_ROUTER, {}, `${CONFIG_ID_PREFIX}${configId(ROUTES, point)}`]);
    expect(routeConfigEntry(point, "mine").id).toBe("mine");
    expect(() => routeConfigEntry({ space: "highways", stages: { routing: { option: "no-such-router" } } })).toThrow(RangeError);
  });

  it("has the node limit of the router of its point, so a large graph is a skip and not a long run", () => {
    for (const [name, point] of ROUTERS_WITH_POINT.map((r): [string, StrategyConfig] => [r, routePoint(r)])) expect(routerOf(routeConfigEntry(point)).maxNodes, name).toBe(routerOf(routerEntryOf(name)).maxNodes);
    expect(routerOf(routeConfigEntry(routePoint("corners"))).maxNodes).toBe(10000);
  });

  it("writes the config in the options of its records, and gives the measures of the named router", () => {
    const input = testInputs().find((i) => (i.edges?.length ?? 0) > 0)!;
    const entry = routeConfigEntry(routePoint("corners"));
    const pack = PACK_ENTRIES[0]!;
    const [named, config] = runInput(input, undefined, { packs: [pack], routers: ["corners", entry] });
    expect(config!.options["routerStrategy"]).toBe(CONFIG_ROUTER);
    expect(config!.options["routerOptions"]).toEqual({ config: entry.config });
    expect(named!.options["routerStrategy"]).toBeUndefined();
    expect(sameFacts(config!)).toEqual(sameFacts(named!));
  });
});
