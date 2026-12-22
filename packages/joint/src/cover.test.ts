import { allStrategies } from "@mark1russell7/packing";
import { KEYED_STRATEGIES, listStrategies, MEMBER_FORMS, routerStrategies, STRATEGIES } from "@mark1russell7/highways";
import { describe, expect, it } from "vitest";
import { BASELINE } from "./analysis.ts";
import { chosenOptions, COVER_EXCEPTIONS, COVER_PACKS, COVER_ROUTERS, coverEntries, coverOptions, coverPairs, coverRouters, fullCoverPairs, packStrategyIds } from "./cover.ts";
import { jointInput, jointSpecs, SET_V2, SET_V3 } from "./corpus.ts";
import { jointRegistry } from "./families.ts";
import { OPEN_ROUTERS, PACK_ENTRIES, pairId, pairRuns, ROUTERS } from "./runner.ts";

/** This function gives the pack part of a pair id. A router name can hold the separator, and a pack id does not. */
const packOf = (pair: string): string => pair.slice(0, pair.indexOf("+"));
/** This function gives the router part of a pair id. */
const routerOf = (pair: string): string => pair.slice(pair.indexOf("+") + 1);

describe("the cover of the catalogs", () => {
  it("reads each list of the registry of packing", () => {
    const ids = packStrategyIds();
    for (const s of allStrategies) expect(ids).toContain(s.id);
  });

  it("names a strategy of the registry in each entry", () => {
    const known = new Set(packStrategyIds());
    expect([...PACK_ENTRIES, ...coverEntries()].filter((e) => !known.has(e.strategy)).map((e) => e.id)).toEqual([]);
  });

  it("gives each strategy an entry, with only the listed exceptions", () => {
    const entries = new Set([...PACK_ENTRIES, ...coverEntries()].map((e) => e.strategy));
    expect(packStrategyIds().filter((id) => !entries.has(id)).sort()).toEqual(Object.keys(COVER_EXCEPTIONS).sort());
  });

  it("keeps the list of exceptions closed", () => {
    // The list is empty since L94: the array shapes of joint-v3 has inputs for the 3 old exceptions.
    expect(Object.keys(COVER_EXCEPTIONS)).toEqual([]);
    for (const e of Object.values(COVER_EXCEPTIONS)) {
      expect(e.reason).not.toBe("");
      expect(e.removedBy).toMatch(/^L\d+$/);
    }
  });

  it("fails on a router of the registry of highways that no list holds", () => {
    const held = new Set([...ROUTERS, ...coverRouters()]);
    const names = [...Object.keys(routerStrategies), ...listStrategies(STRATEGIES, "highway").map((s) => s.name), ...Object.keys(MEMBER_FORMS)];
    expect(names.filter((name) => !held.has(name))).toEqual([]);
  });

  it("gives no pair of the product, and each pair once", () => {
    const product = new Set(PACK_ENTRIES.flatMap((e) => ROUTERS.map((r) => pairId(e.id, r))));
    const pairs = coverPairs();
    expect(new Set(pairs).size).toBe(pairs.length);
    expect(pairs.filter((p) => product.has(p))).toEqual([]);
  });

  it("gives each new entry the headline routers and each new router the anchor packs", () => {
    const pairs = new Set(coverPairs());
    for (const entry of coverEntries()) for (const router of COVER_ROUTERS) expect(pairs.has(pairId(entry.id, router)), entry.id).toBe(true);
    for (const router of coverRouters()) for (const pack of COVER_PACKS) expect(pairs.has(pairId(pack, router)), router).toBe(true);
  });

  it("names only known packs and routers, and holds each open router", () => {
    const { packs, routers, pairs } = coverOptions();
    const packIds = new Set(packs!.map((p) => p.id));
    const routerIds = new Set(routers as readonly string[]);
    expect(pairs!.filter((p) => !packIds.has(packOf(p)) || !routerIds.has(routerOf(p)))).toEqual([]);
    for (const name of OPEN_ROUTERS) expect(routerIds.has(name), name).toBe(true);
  });

  it("is far smaller than the full cross product", () => {
    const { packs, routers, pairs } = coverOptions();
    expect(pairs!.length).toBeLessThan((packs!.length * routers!.length) / 4);
  });
});

describe("a cover that grows", () => {
  const plain = coverOptions().pairs!;
  const strategies = new Map([...PACK_ENTRIES, ...coverEntries()].map((e) => [e.id, e.strategy]));
  const keyOf = (pair: string): string => pairId(strategies.get(packOf(pair))!, routerOf(pair));

  it("ends with each strategy and each keyed router as a pair, and gives each id once", () => {
    const full = fullCoverPairs();
    const registry = [...listStrategies(KEYED_STRATEGIES, "router"), ...listStrategies(KEYED_STRATEGIES, "highway")].map((s) => s.name);
    const wanted = packStrategyIds().flatMap((strategy) => [...new Set(registry)].map((router) => pairId(strategy, router)));
    const have = new Set(full.map(keyOf));
    expect(wanted.filter((pair) => !have.has(pair))).toEqual([]);
    // The growth adds no member form of the portfolio, because a member form is not in the registry.
    expect(full.slice(plain.length).filter((pair) => !registry.includes(routerOf(pair)))).toEqual([]);
    expect(new Set(full).size).toBe(full.length);
  });

  it("starts with the plain cover, and adds only pairs that no entry of the strategy has", () => {
    const full = fullCoverPairs();
    expect(full.slice(0, plain.length)).toEqual(plain);
    const seen = new Set(plain.map(keyOf));
    const twice = full.slice(plain.length).filter((pair) => seen.has(keyOf(pair)) || seen.add(keyOf(pair)) === undefined);
    expect(twice).toEqual([]);
  });

  it("keeps each pair of a smaller size, so a carry keeps their records", () => {
    const small = coverOptions(plain.length + 40).pairs!;
    const large = coverOptions(plain.length + 90).pairs!;
    expect(small).toHaveLength(plain.length + 40);
    expect(large.slice(0, small.length)).toEqual(small);
    expect(coverOptions(plain.length).pairs).toEqual(plain);
    expect(coverOptions(1e6).pairs).toEqual(fullCoverPairs());
  });

  it("spreads each step over the strategies and the routers", () => {
    const count = packStrategyIds().length;
    const step = fullCoverPairs().slice(plain.length, plain.length + count);
    // The first turns skip some pairs of the plain cover, so one step can take a strategy two times.
    expect(new Set(step.map(packOf)).size).toBeGreaterThan(count / 2);
    expect(new Set(step.map(routerOf)).size).toBeGreaterThan(count / 2);
  });

  it("stops on a size below the plain cover, and on a part of a pair", () => {
    expect(() => coverOptions(plain.length - 1)).toThrow(RangeError);
    expect(() => coverOptions(plain.length + 0.5)).toThrow(RangeError);
  });

  it("runs a chosen pair that is not in the plain cover", () => {
    const pair = fullCoverPairs().at(-1)!;
    expect(plain).not.toContain(pair);
    expect(chosenOptions([pair]).pairs).toEqual([BASELINE, pair]);
  });
});

describe("a run of chosen pairs of the cover", () => {
  it("runs the chosen pairs and the baseline pair, each once", () => {
    const pair = coverPairs()[0]!;
    expect(chosenOptions([pair, pair]).pairs).toEqual([BASELINE, pair]);
    expect(chosenOptions([BASELINE]).pairs).toEqual([BASELINE]);
  });

  it("keeps the entries and the routers of the cover, so each chosen pair can run", () => {
    const { packs, routers } = coverOptions();
    const chosen = chosenOptions([coverPairs()[0]!]);
    expect(chosen.packs).toEqual(packs);
    expect(chosen.routers).toEqual(routers);
  });

  it("stops on an id outside the cover, and on an empty list", () => {
    expect(() => chosenOptions(["no-such+pair"])).toThrow("no-such+pair");
    expect(() => chosenOptions([])).toThrow(RangeError);
  });
});

describe("the entries of the cover on the corpus", () => {
  // The inputs of joint-v3 with at most 120 items, with each container size, because a strategy can support only some sizes.
  // The array shapes of joint-v3 has the circle items and the small strips with no gap and no margin (L94).
  const registry = jointRegistry(SET_V3);
  const specs = jointSpecs(SET_V3).map((spec) => jointInput(spec, 1, SET_V3, registry)).filter((made) => made.input.boxes.length > 0 && made.input.boxes.length <= 120 && (made.input.edges?.length ?? 0) > 0);
  const v2 = jointSpecs(SET_V2).map((spec) => jointInput(spec, 1, SET_V2)).filter((made) => made.input.boxes.length > 0 && made.input.boxes.length <= 120 && (made.input.edges?.length ?? 0) > 0);

  it("runs each new entry on some input, and an exception on no input", () => {
    const entries = coverEntries();
    const running = new Set<string>();
    for (const { input, entry } of specs) {
      const pending = entries.filter((e) => !running.has(e.id));
      if (pending.length === 0) break;
      for (const run of pairRuns(input, entry.cell, { corpus: SET_V3, packs: pending, routers: ["corners"], freeRoutes: true })) {
        if (run.record.skipped === undefined) running.add(packOf(run.record.strategy));
      }
    }
    expect(entries.map((e) => e.id).filter((id) => !running.has(id))).toEqual([]);
  }, 300_000);

  it("skips each input of joint-v2 for the 3 old exceptions, so a run of joint-v2 does not count them", () => {
    const old = ["hole-degree", "circle-quasi-physical", "exact-strip"].map((id) => ({ id, strategy: id, options: {} }));
    for (const { input, entry } of v2.slice(0, 3)) {
      for (const run of pairRuns(input, entry.cell, { corpus: SET_V2, packs: old, routers: ["corners"], freeRoutes: true })) {
        expect(run.record.skipped, run.record.strategy).toBeDefined();
      }
    }
  }, 60_000);

  it("fails when an exception starts to run", () => {
    const exceptions = Object.keys(COVER_EXCEPTIONS).map((id) => ({ id, strategy: id, options: {} }));
    for (const { input, entry } of v2.slice(0, 3)) {
      for (const run of pairRuns(input, entry.cell, { corpus: SET_V2, packs: exceptions, routers: ["corners"], freeRoutes: true })) {
        expect(run.record.skipped, run.record.strategy).toBeDefined();
      }
    }
  }, 60_000);
});
