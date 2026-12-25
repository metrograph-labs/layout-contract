// The completeness test of the joint pages: each strategy and each option of the engines has a place on the compare page and in the playground.
import { COVER_EXCEPTIONS, coverEntries, iterEntries, JOINT_SPACE, laneEntries, laneSpace, OPEN_ROUTERS, optimizeEntries, PACK_ENTRIES, pairId, ROUTERS } from "@layout-contract/joint/browser";
import { checkSpace } from "@mark1russell7/layout-contract";
import { strategyCatalog as packCatalog } from "@mark1russell7/packing/strategy-catalog";
import { describe, expect, it } from "vitest";
import manifestText from "../../joint/corpus/joint-v2/corpus.json?raw";
import { buildCatalog } from "./build-catalog.ts";
import { exceptionNote, LANE_STAGE, laneFormSpace, LANE_TEXT, OMIT, PACK_STAGE, ROUTE_STAGE, VARIANT_TEXT } from "./catalog.ts";
import { declaredOptions, registryIds } from "./engines.ts";
import { formHtml } from "./form.ts";
import { PRESETS } from "./inputs.ts";
import { esc } from "./ui.ts";

const versions = { packing: "test", highways: "test", contract: "test" };
const catalog = buildCatalog(manifestText, versions);
const ids = registryIds();
const packs = [...catalog.benchPacks, ...catalog.extraPacks];
const stageOf = (engine: string): string => (engine === "packing" ? PACK_STAGE : ROUTE_STAGE);
const spaceOf = (engine: string) => (engine === "packing" ? catalog.pack : catalog.route);

describe("the lists of the joint pages", () => {
  it("has each strategy of the registry of packing, and marks the entries of the benchmark", () => {
    expect([...new Set(packs.map((p) => p.strategy))].sort()).toEqual([...ids.packing].sort());
    expect(catalog.benchPacks.map((p) => p.id)).toEqual(PACK_ENTRIES.map((e) => e.id));
    for (const p of catalog.extraPacks) expect(PACK_ENTRIES.some((e) => e.strategy === p.strategy)).toBe(false);
  });

  it("gives each chip the id of a bench entry, and only an exception has another id", () => {
    const bench = [...PACK_ENTRIES, ...coverEntries()].map((e) => e.id);
    const chips = packs.map((p) => p.id);
    expect(bench.filter((id) => !chips.includes(id))).toEqual([]);
    expect(chips.filter((id) => !bench.includes(id)).sort()).toEqual(Object.keys(COVER_EXCEPTIONS).sort());
  });

  it("names each exception in words, with the roadmap item that ends it", () => {
    const note = exceptionNote(catalog.packExceptions);
    for (const [id, e] of Object.entries(COVER_EXCEPTIONS)) {
      expect(note).toContain(`<code>${id}</code>`);
      expect(note).toContain(esc(e.reason));
      expect(note).toContain(`Roadmap item ${e.removedBy}`);
    }
    expect(exceptionNote({})).toBe("");
  });

  it("holds the waiting text until a cover run lands", () => {
    expect(catalog.packWaiting.length).toBeGreaterThan(0);
    for (const s of catalog.packWaiting) {
      expect(packs.some((p) => p.strategy === s)).toBe(true);
      expect(PACK_ENTRIES.some((e) => e.strategy === s)).toBe(false);
      expect(s in catalog.packExceptions).toBe(false);
    }
    expect(buildCatalog(manifestText, versions, true).packWaiting).toEqual([]);
  });

  // One build of the catalog in each case: two builds in one case pass the time limit of a test on a slow runner.
  const chipIds = (): string[] => [...catalog.benchPacks, ...catalog.extraPacks].map((p) => p.id);
  it("gives no chip when the newest run holds each one", () => {
    expect(catalog.packNoResult).toEqual([]);
    expect(buildCatalog(manifestText, versions, false, chipIds()).packNoResult).toEqual([]);
  });

  it("gives the chips of the compare page that the newest run does not hold", () => {
    const ids = chipIds();
    expect(buildCatalog(manifestText, versions, false, ids.slice(1)).packNoResult).toEqual(ids.slice(0, 1));
  });

  it("tags the seven chips of run 40743187036 that no other tag covers", () => {
    const measured = ["maxrects-baf", "maxrects-bl", "maxrects-blsf", "maxrects-bssf", "maxrects-cp", "rows", "select", "shelf", "shelf-best", "shelf-first", "shelf-first-input", "shelf-next", "skyline"];
    const built = buildCatalog(manifestText, versions, false, measured);
    const chips = [...built.benchPacks, ...built.extraPacks];
    const untagged = chips.filter((p) => built.packExceptions[p.strategy] === undefined && !built.packWaiting.includes(p.strategy));
    expect(untagged.map((p) => p.id).filter((id) => built.packNoResult.includes(id)).sort()).toEqual(["anneal-maxrects-bl-k16", "anneal-skyline-k16", "genetic-maxrects-bl-k16", "maxrects-bl-graph-bfs", "pack", "rows-graph-bfs", "tabu-maxrects-bl-k16"]);
  });

  it("tags only the strategies of the closed list of exceptions", () => {
    // The list is empty since L94. The 3 old exceptions are cover entries, because joint-v3 has inputs for them.
    expect(Object.keys(catalog.packExceptions)).toEqual([]);
    for (const s of ["hole-degree", "circle-quasi-physical", "exact-strip"]) expect(packs.some((p) => p.strategy === s), s).toBe(true);
  });

  it("has each router of the registry of highways, as a router of the benchmark or an open router", () => {
    expect([...catalog.routers, ...catalog.openRouters].sort()).toEqual([...ids.highways].sort());
    expect(catalog.routers).toEqual([...ROUTERS]);
    expect(catalog.openRouters).toEqual([...OPEN_ROUTERS]);
    for (const r of catalog.openRouters) expect(ROUTERS).not.toContain(r);
  });

  it("has an option of the space for each strategy and each router", () => {
    const options = (engine: string) => spaceOf(engine).stages.find((s) => s.name === stageOf(engine))!.options.map((o) => o.id);
    expect(options("packing").sort()).toEqual([...ids.packing].sort());
    expect(options("highways").sort()).toEqual([...ids.highways].sort());
  });

  it("has a pair of the joint space for each pack entry and each router, and each lane pair and iteration pair", () => {
    const named = Object.keys(catalog.joint.named ?? {});
    const spaced = catalog.jointPairs.filter((j) => j.kind !== "optimize");
    expect(named).toHaveLength(packs.length * catalog.routers.length + spaced.length);
    for (const p of packs) for (const r of catalog.routers) expect(named).toContain(`${p.id}+${r}`);
    for (const j of spaced) expect(named).toContain(j.pair);
  });

  it("has each lane pair, iteration pair and optimizer pair of the joint package, with the names of JOINT_SPACE", () => {
    const expected = [...laneEntries(), ...iterEntries(), ...optimizeEntries()].map((e) => pairId(e.id, e.router));
    expect(catalog.jointPairs.map((j) => j.pair)).toEqual(expected);
    const plain = new Set(PACK_ENTRIES.flatMap((p) => ROUTERS.map((r) => pairId(p.id, r))));
    const joint = Object.keys(JOINT_SPACE.named ?? {}).filter((n) => !plain.has(n));
    expect(catalog.jointPairs.filter((j) => j.kind !== "optimize").map((j) => j.pair).sort()).toEqual(joint.sort());
    for (const j of catalog.jointPairs) {
      const base = j.lane ?? j.iter ?? j.optimize!;
      const variant = base.id.split(".")[0]!;
      expect(catalog.benchPacks.map((p) => p.id)).toContain(base.pack);
      expect(catalog.routers).toContain(base.router);
      expect(VARIANT_TEXT[variant], variant).toBeTruthy();
    }
  });

  it("has the stage of the joint options of the joint package, and a line for each option", () => {
    expect(catalog.lanes).toEqual(laneSpace());
    const options = catalog.lanes.stages.find((s) => s.name === LANE_STAGE)!.options.map((o) => o.id);
    expect(options.length).toBeGreaterThan(0);
    for (const o of laneFormSpace(catalog.lanes).stages[0]!.options) expect(LANE_TEXT[o.id], o.id).toBeTruthy();
  });
});

describe("the controls of the playground", () => {
  it("has a control for each declared option of each strategy", () => {
    const declared = declaredOptions();
    const missing: string[] = [];
    for (const engine of ["packing", "highways"] as const) {
      for (const [id, keys] of Object.entries(declared[engine])) {
        for (const key of keys) if (!catalog.controls.some((c) => c.engine === engine && c.option === id && c.key === key)) missing.push(`${engine} ${id}.${key}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("takes the line of each packer and the text of each option from the strategy catalog of packing", () => {
    for (const s of packCatalog.strategies) {
      expect(catalog.about.packing[s.id], s.id).toBe(s.describe);
      for (const [key, option] of Object.entries(s.options)) {
        const control = catalog.controls.find((c) => c.engine === "packing" && c.option === s.id && c.key === key);
        if (control?.kind !== "member") expect(control?.describe, `${s.id}.${key}`).toBe(option.describe);
      }
    }
    const wraps = packCatalog.strategies.flatMap((s) => Object.entries(s.options).filter(([, o]) => o.type === "strategy").map(([key]) => `${s.id}.${key}`));
    const members = catalog.controls.filter((c) => c.kind === "member").map((c) => `${c.option}.${c.key}`);
    expect(members.filter((m) => !m.endsWith("ptions")).sort()).toEqual(wraps.sort());
    expect(members.filter((m) => m.endsWith("ptions")).sort()).toEqual(["aspect-fit.options", "compact.options", "side-anchors.strategyOptions"]);
  });

  it("starts an enum without a default on the value that keeps the rule of the engine", () => {
    const rule = catalog.route.stages[0]!.options.find((o) => o.id === "shared-all")!.params.find((p) => p.name === "rule");
    expect(rule).toMatchObject({ kind: "enum", values: [OMIT, "collection", "all"], default: OMIT });
  });

  it("gives each option of the benchmark entries a param or a member form", () => {
    const missing: string[] = [];
    for (const e of PACK_ENTRIES)
      for (const key of Object.keys(e.options)) if (!catalog.controls.some((c) => c.engine === "packing" && c.option === e.strategy && c.key === key && c.kind !== "fixed")) missing.push(`${e.id}.${key}`);
    expect(missing).toEqual([]);
  });

  it("draws an input for each param of each option of the two spaces", () => {
    const missing: string[] = [];
    for (const engine of ["packing", "highways"] as const) {
      const space = spaceOf(engine);
      const stage = stageOf(engine);
      const facts = { controls: catalog.controls.filter((c) => c.engine === engine), about: {} };
      for (const option of space.stages[0]!.options) {
        const html = formHtml(space, stage, { option: option.id, params: {} }, facts, "t.");
        for (const p of option.params) if (!html.includes(`data-p="${p.name}"`)) missing.push(`${engine} ${option.id}.${p.name}`);
        for (const c of facts.controls.filter((x) => x.option === option.id && x.kind === "fixed")) if (!html.includes(`<code>${c.key}</code>`)) missing.push(`${engine} ${option.id}.${c.key} (fixed)`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("gives each param control the params of the space", () => {
    for (const c of catalog.controls) {
      const option = spaceOf(c.engine).stages[0]!.options.find((o) => o.id === c.option)!;
      for (const name of c.params) expect(option.params.map((p) => p.name)).toContain(name);
      if (c.kind === "param") expect(c.params.length).toBeGreaterThan(0);
    }
  });
});

describe("the spaces of the joint pages", () => {
  it("passes checkSpace for the pack space, the route space, the lane space and the joint space", () => {
    expect(checkSpace(catalog.pack)).toEqual([]);
    expect(checkSpace(catalog.route)).toEqual([]);
    expect(checkSpace(catalog.lanes)).toEqual([]);
    expect(checkSpace(laneFormSpace(catalog.lanes))).toEqual([]);
    expect(checkSpace(catalog.joint)).toEqual([]);
  });
});

describe("the inputs of the joint pages", () => {
  it("has each input of the committed manifest", () => {
    const manifest = JSON.parse(manifestText) as { inputs: { id: string }[] };
    expect(catalog.inputs.map((i) => i.id)).toEqual(manifest.inputs.map((i) => i.id));
  });

  it("gives each preset a valid value of each dimension, and 100 boxes or fewer", () => {
    for (const p of PRESETS) {
      expect(Object.keys(p.dims).sort()).toEqual(Object.keys(catalog.grid).sort());
      for (const [name, value] of Object.entries(p.dims)) expect(catalog.grid[name]).toContain(value);
      expect(p.count).toBeLessThanOrEqual(catalog.compareMaxBoxes);
    }
  });
});
