// The joint pack entries as points of `packSpace` (roadmap item L34). Each point has the output of its entry on a small set of inputs of `joint-v1`.
import { checkConfig, configId, type LayoutInput, type StrategySpace } from "@mark1russell7/layout-contract";
import { configOfStrategy, outputHash as packHash, packConfig, packSpace, packWith, UnsupportedCell, type PackOutput } from "@mark1russell7/packing";
import { describe, expect, it } from "vitest";
import { CIRCLE_CONTAINERS, jointInput, jointSpecs, SET, SET_V3, shapeSpecs } from "./corpus.ts";
import { coverEntries } from "./cover.ts";
import { PACK_ENTRIES, packInputOf, readsLinks, type PackEntry } from "./runner.ts";

/** The strategy space of `packing`, with the type of `layout-contract`. */
const SPACE = packSpace as unknown as StrategySpace;

/**
 * The strategies of the cover that `packSpace` does not hold. Up to `packing` 0.7.0, 8 standalone strategies were outside the space.
 * Since `packing` 0.8.0, `packSpace` has a point for each of them (L129). Thus this list is empty, and each entry is a point of the test below.
 */
const OUTSIDE_SPACE: readonly string[] = [];

/**
 * The entries whose point gives, with `packConfig`, an output that is not the output of `packWith` (L129).
 * The list is empty since `packing` 0.10.5. Before it, `side-anchors`, `near-rects` and `raster-nofit` were in the list.
 */
const KNOWN_DIFFER: readonly string[] = [];

/** The entries that support none of the inputs of the test, so the test compares no hash of them (L129). The list is empty since the set has a rectangle container of free size. */
const NO_TEST_INPUT: readonly string[] = [];

/**
 * The joint entries whose id is the name of another config in `packSpace`, each with the name of its own config there.
 * The joint entry packs `maxrects` with the rule `bl`. The config of the name in `packSpace` packs `maxrects` with its default rule `bssf`.
 * A new id for the entry gives its old records no pair, so the entry keeps its id. Compare a record of these two entries by its config, not by its name.
 */
const OTHER_NAME: Readonly<Record<string, string>> = { "aspect-fit": "aspect-fit-maxrects-bl", compact: "compact-maxrects-bl" };

/** The member `maxrects` with the rule `bl`. */
const BL = { id: "maxrects-bl", strategy: "maxrects", options: { rule: "bl" } } as const;

/** The member `skyline` with a waste map. */
const BL_WASTE = { id: "skyline-bl-waste", strategy: "skyline", options: { wasteMap: true } } as const;

/** The measures that the portfolio of the area compares, from the first to the last. */
const AREA_KEY = ["pack.area", "pack.overflow.excessArea", "pack.fill"];

/** The measure that the portfolio of the fill compares. */
const FILL_KEY = ["pack.fill"];

/**
 * The names of `packSpace` that no joint entry has, each as a strategy with its options.
 * This table does not come from `packSpace`, so the test compares two sources of the same name.
 */
const NAMED_ENTRIES: readonly PackEntry[] = (
  [
    ["maxrects", "maxrects", {}],
    ["anneal", "anneal", {}],
    ["genetic", "genetic", {}],
    ["tabu", "tabu", {}],
    ["aspect-fit", "aspect-fit", { strategy: "maxrects" }],
    ["compact", "compact", { strategy: "maxrects" }],
    ["skyline-mw", "skyline", { rule: "mw" }],
    ["skyline-bl-waste", "skyline", { wasteMap: true }],
    ["skyline-mw-waste", "skyline", { rule: "mw", wasteMap: true }],
    ["maxrects-wire", "maxrects", { rule: "wire" }],
    ["guillotine-baf-sas", "guillotine", { choice: "baf", split: "sas" }],
    ["guillotine-bssf-sas-merge", "guillotine", { choice: "bssf", split: "sas", merge: true }],
    ["bottom-left-liu-teng", "bottom-left", { rule: "liu-teng" }],
    ["best-fit-tall", "best-fit", { side: "tall" }],
    ["best-fit-short", "best-fit", { side: "short" }],
    ["masonry-shortest", "masonry", { method: "shortest" }],
    ["masonry-lpt", "masonry", { method: "lpt" }],
    ["masonry-differencing", "masonry", { method: "differencing" }],
    ["columns-linear-partition", "masonry", { method: "linear-partition" }],
    ["columns-css-balance", "masonry", { method: "css-balance" }],
    ["css-grid-lanes", "masonry", { method: "grid-lanes" }],
    ["css-grid-sparse", "masonry", { method: "grid-sparse" }],
    ["treemap-squarified", "treemap", { method: "squarified" }],
    ["treemap-slice-dice", "treemap", { method: "slice-dice" }],
    ["treemap-strip", "treemap", { method: "strip" }],
    ["treemap-pivot-split", "treemap", { method: "pivot-split", pivot: "split" }],
    ["treemap-pivot-middle", "treemap", { method: "pivot-split", pivot: "middle" }],
    ["treemap-pivot-size", "treemap", { method: "pivot-split", pivot: "size" }],
    ["treemap-spiral", "treemap", { method: "spiral" }],
    ["treemap-hilbert", "treemap", { method: "hilbert" }],
    ["treemap-moore", "treemap", { method: "moore" }],
    ["justified-greedy", "justified-rows", { method: "greedy" }],
    ["justified-linear-partition", "justified-rows", { method: "linear-partition" }],
    ["justified-line-break", "justified-rows", { method: "line-break" }],
    ["portfolio-k2", "portfolio", { k: 2 }],
    ["portfolio-k3", "portfolio", { k: 3 }],
    ["portfolio-area-rows-bl", "portfolio", { members: ["rows", BL], key: AREA_KEY }],
    ["portfolio-fill-rows-bl", "portfolio", { members: ["rows", BL], key: FILL_KEY }],
    ["select-rows-bl", "select", { members: ["rows", BL] }],
    ["aspect-fit-maxrects-bssf", "aspect-fit", { strategy: "maxrects", options: { rule: "bssf" } }],
    ["aspect-fit-portfolio-k2", "aspect-fit", { strategy: "portfolio", options: { k: 2 } }],
    ["restarts-maxrects-bl-k16", "restarts", { member: BL, iterations: 16 }],
    ["restarts-rows-k16", "restarts", { member: "rows", iterations: 16 }],
    ["restarts-maxrects-bl-shuffle-k16", "restarts", { member: BL, iterations: 16, perturb: "shuffle" }],
    ["bbox-maxrects-bl", "bbox", { member: BL }],
    ["bbox-skyline", "bbox", { member: "skyline" }],
    ["ruin-recreate-maxrects-bl-k64", "ruin-recreate", { member: BL, iterations: 64 }],
    ["ruin-recreate-skyline-k64", "ruin-recreate", { member: "skyline", iterations: 64 }],
    ["overlap-min-maxrects-bl-k8192", "overlap-min", { member: BL, iterations: 8192 }],
    ["overlap-min-skyline-k8192", "overlap-min", { member: "skyline", iterations: 8192 }],
    ["climb-maxrects-bl-k16", "walk", { member: BL, iterations: 16, accept: "climb" }],
    ["threshold-maxrects-bl-k16", "walk", { member: BL, iterations: 16, accept: "threshold" }],
    ["record-maxrects-bl-k16", "walk", { member: BL, iterations: 16, accept: "record" }],
    ["late-maxrects-bl-k16", "walk", { member: BL, iterations: 16, accept: "late" }],
    ["grasp-maxrects-bl-k16", "walk", { member: BL, iterations: 16, restart: "grasp", patience: 4 }],
    ["reactive-grasp-maxrects-bl-k16", "walk", { member: BL, iterations: 16, restart: "reactive-grasp", patience: 4 }],
    ["ils-maxrects-bl-k16", "walk", { member: BL, iterations: 16, restart: "ils", patience: 4 }],
    ["vns-maxrects-bl-k16", "walk", { member: BL, iterations: 16, restart: "vns", patience: 4 }],
    ["relax-rows", "relax", { member: "rows" }],
    ["relax-maxrects-bl", "relax", { member: BL }],
    ["relax-skyline-bl-waste", "relax", { member: BL_WASTE }],
    ["relax-pull-rows", "relax", { member: "rows", strength: 0, pull: 1 }],
    ["relax-pull-maxrects-bl", "relax", { member: BL, strength: 0, pull: 1 }],
    ["force-rows", "force", { member: "rows" }],
    ["force-maxrects-bl", "force", { member: BL }],
    ["force-skyline-bl-waste", "force", { member: BL_WASTE }],
    ["side-anchors-first-left", "side-anchors", { strategy: "maxrects", strategyOptions: { rule: "bl" }, first: { side: "left", at: 0.5 } }],
  ] as const
).map(([id, strategy, options]) => ({ id, strategy, options }));

/** The key of the input with a rectangle container of free size. */
const FREE_RECT = "none/rect";

/** The largest count of boxes of an input of the set. */
const MAX_BOXES = 100;

/**
 * This function gives the inputs of the test: the first input of each container kind, obstacle case and box count, with at most `MAX_BOXES` boxes.
 * The treemaps and three other packers take only a rectangle container of free size, so the set also has the first input with one.
 * Each input is the first seed of its spec in `joint-v1`. The set leaves out a container of free size with 100 boxes, because its size search takes approximately 6 to 15 s.
 */
function testInputs(): LayoutInput[] {
  const picks = new Map<string, LayoutInput>();
  for (const spec of jointSpecs(SET)) {
    const { input } = jointInput(spec, spec.seeds[0]!, SET);
    const pack = packInputOf(input);
    const count = input.boxes.length;
    if (count > MAX_BOXES || (pack.container.fixed === "none" && count === MAX_BOXES)) continue;
    const key = `${pack.container.fixed}/${(pack.obstacles?.length ?? 0) > 0}/${count}`;
    if (!picks.has(key)) picks.set(key, input);
    if (pack.container.fixed === "none" && (pack.container.shape ?? "rect") === "rect" && (pack.obstacles?.length ?? 0) === 0 && !picks.has(FREE_RECT)) picks.set(FREE_RECT, input);
  }
  return [...picks.values()];
}

/**
 * This function gives the circle inputs of the test: the first input of each container of `CIRCLE_CONTAINERS`, from the array `shapes` of `joint-v3` (L94).
 * The inputs of `joint-v1` have only rectangle items, so `hole-degree` and `circle-quasi-physical` get a comparison of a hash only on these inputs.
 */
function circleInputs(): LayoutInput[] {
  const picks = new Map<string, LayoutInput>();
  for (const spec of shapeSpecs()) {
    const shape = spec.params["containerShape"];
    if (typeof shape !== "string" || picks.has(shape)) continue;
    picks.set(shape, jointInput(spec, spec.seeds[0]!, SET_V3).input);
  }
  return [...picks.values()];
}

/**
 * This function gives the pack input of an entry, as the runner gives it: an entry of `readsLinks` gets the links of the edges.
 * Each entry of `NAMED_ENTRIES` gets them too, because `relax-pull`, `force` and the rule `wire` read the links. Without links, their comparison has no meaning.
 */
function inputFor(entry: PackEntry, input: LayoutInput): ReturnType<typeof packInputOf> {
  return packInputOf(input, readsLinks(entry) || NAMED_ENTRIES.includes(entry) ? { links: true } : {});
}

/** This function gives the output hash of a pack, or `unsupported` when the strategy does not support the input. A point and its entry have one of them. */
function hashOf(run: () => PackOutput): string {
  try {
    return packHash(run());
  } catch (error) {
    if (error instanceof UnsupportedCell) return "unsupported";
    throw error;
  }
}

describe("the pack entries and the named strategies as points of packSpace", () => {
  const joint = [...PACK_ENTRIES, ...coverEntries()].filter((entry) => !OUTSIDE_SPACE.includes(entry.strategy));
  /** Each entry with its name in `packSpace`. A joint entry with no such name keeps its id. */
  const entries = [...joint.map((entry) => ({ entry, name: OTHER_NAME[entry.id] ?? entry.id })), ...NAMED_ENTRIES.map((entry) => ({ entry, name: entry.id }))];
  const points = entries.map(({ entry, name }) => ({ entry, name, point: configOfStrategy(entry.strategy, entry.options) }));
  const inputs = testInputs();
  const circles = circleInputs();

  it("keeps the closed list of the strategies outside the space, and fails when one of them joins it", () => {
    const cover = coverEntries().map((entry) => entry.strategy);
    for (const id of OUTSIDE_SPACE) {
      expect(cover, id).toContain(id);
      expect(configOfStrategy(id, {}), id).toMatchObject({ ok: false });
    }
  });

  it("gives each strategy of the cover outside the list a point of packSpace", () => {
    const missing = coverEntries()
      .map((entry) => entry.strategy)
      .filter((id) => !OUTSIDE_SPACE.includes(id) && !configOfStrategy(id, {}).ok);
    expect(missing).toEqual([]);
  });

  it("gives a point for each entry", () => {
    expect(entries.length).toBeGreaterThanOrEqual(32);
    for (const { name, point } of points) expect(point, name).toMatchObject({ ok: true });
  });

  it("has one entry for each name of packSpace, so no named strategy goes without a comparison", () => {
    const names = entries.map(({ name }) => name);
    expect(Object.keys(SPACE.named ?? {}).filter((name) => !names.includes(name))).toEqual([]);
    expect(names).toHaveLength(new Set(names).size);
  });

  it("keeps the closed list of the joint entries whose id is the name of another config", () => {
    for (const [id, name] of Object.entries(OTHER_NAME)) {
      const own = points.find(({ entry }) => joint.includes(entry) && entry.id === id)!.point;
      const ids = [SPACE.named![id]!, SPACE.named![name]!].map((config) => configId(SPACE, config));
      expect(own.ok && ids.indexOf(configId(SPACE, own.config)), id).toBe(1);
    }
  });

  it("gives points that pass the checks of packSpace, and an entry with a name of the space has the id of that named config", () => {
    for (const { name, point } of points) {
      if (!point.ok) continue;
      expect(checkConfig(SPACE, point.config), name).toEqual([]);
      const named = SPACE.named?.[name];
      if (named !== undefined) expect(configId(SPACE, point.config), name).toBe(configId(SPACE, named));
    }
  });

  it("has 18 inputs of each container kind, with and without obstacles", () => {
    // `docs/STRATEGY-SPACE.md` gives this count.
    expect(inputs).toHaveLength(18);
    const kinds = new Set(inputs.map((input) => `${packInputOf(input).container.fixed}/${(packInputOf(input).obstacles?.length ?? 0) > 0}`));
    expect([...kinds].sort()).toEqual(["height/false", "height/true", "none/false", "none/true", "size/false", "size/true", "width/false", "width/true"]);
  });

  it("has one circle input for each container of CIRCLE_CONTAINERS", () => {
    expect(circles).toHaveLength(CIRCLE_CONTAINERS.length);
    for (const input of circles) expect(input.boxes.length, input.id).toBeLessThanOrEqual(MAX_BOXES);
  });

  it("gives with packConfig the output hash of the entry on each input", () => {
    const packed = new Map<string, number>();
    const differ = new Map<string, string[]>();
    for (const input of [...inputs, ...circles]) {
      const seed = input.seed ?? 0;
      for (const { entry, name, point } of points) {
        if (!point.ok) continue;
        const pack = inputFor(entry, input);
        const want = hashOf(() => packWith(entry.strategy, pack, entry.options, seed));
        // A name of the space packs with the config of the space itself, not with the config that the options give.
        const config = packSpace.named?.[name] ?? point.config;
        const got = hashOf(() => packConfig(pack, config, seed));
        if (got !== want) differ.set(name, [...(differ.get(name) ?? []), `${input.id}: ${want} -> ${got}`]);
        if (want !== "unsupported") packed.set(name, (packed.get(name) ?? 0) + 1);
      }
    }
    // Each entry that differs is in the closed list, and each entry of the list differs. When `packing` fixes one, remove it from the list.
    expect([...differ.keys()].sort(), JSON.stringify(Object.fromEntries(differ), null, 1)).toEqual([...KNOWN_DIFFER].sort());
    // An entry that is not supported on each input has no comparison of a hash. The closed list `NO_TEST_INPUT` holds each such entry.
    expect(entries.map(({ name }) => name).filter((name) => !packed.has(name)).sort()).toEqual([...NO_TEST_INPUT].sort());
  }, 300_000);
});
