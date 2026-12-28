import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { LayoutInput, StrategyConfig } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import { atlasPath, atlasTheory, earlierReads } from "./atlas-data.ts";
import { type JointAtlas, readAtlas, regionKey } from "./atlas-file.ts";
import { addReads, ATLAS_READS, type AtlasOptions, type AtlasReads, type AtlasSource, fillBound, jointAtlas, nightAtlas, readsOfAtlas, regionLeaders, routeBound } from "./atlas.ts";
import { routedFacts } from "./co-arms.ts";
import { jointCorpus, type JointManifest } from "./corpus.ts";
import type { SweepState } from "./night.ts";
import { PACK_ENTRIES, packEntry, packInputOf } from "./runner.ts";
import { JOINT_SPACE } from "./space.ts";
import { INCUMBENT } from "./sweep.ts";
import { epochNameOf, sweepSpace } from "./sweep-space.ts";

const theory = atlasTheory();
const BASE = JOINT_SPACE.named![INCUMBENT]!;
const withRouter = (option: string): StrategyConfig => ({ ...BASE, stages: { ...BASE.stages, "highways.router": { option } } });
const corners = withRouter("corners");
const search = withRouter("search");

/** The inputs of a test: 4 boxes of 10 by 10 with a gap of 5 in a free container. The bound of the fill is below 1 because of the gap. */
const SPECS = Array.from({ length: 48 }, (_, i) => ({ id: `test/${i % 2 === 0 ? "cards" : "dash"}.${i}`, cell: { count: [10, 50][Math.floor(i / 2) % 2]!, ports: i % 24 === 0 ? "top" : "sides" } }));
const INPUTS = SPECS.flatMap((s) => [1, 2].map((seed) => ({ id: `${s.id}/s${seed}`, cell: s.cell })));
const layout = (id: string): LayoutInput =>
  ({ id, boxes: [0, 1, 2, 3].map((k) => ({ id: `b${k}`, w: 10, h: 10 })), edges: [{ id: "e", source: "b0", target: "b1" }, { id: "loop", source: "b2", target: "b2" }], container: { fixed: "none" }, gap: 5 }) as unknown as LayoutInput;
const BOUND = fillBound(layout("x"));

type Score = (cell: { count: number; ports: string }) => number;
const FAST: AtlasOptions = { draws: 100 };

/** This function gives the source of an atlas for two configs with these scores. */
function sourceOf(a: Score, b: Score, reads: AtlasReads = {}, date = "2026-12-21"): AtlasSource {
  const values = (score: Score): number[] => INPUTS.map((i) => score(i.cell));
  const state = {
    epoch: "e1",
    corpus: "test",
    inputs: INPUTS.map((i) => i.id),
    configs: { a: { config: corners, status: "alive", first: "2026-12-01" }, b: { config: search, status: "alive", first: "2026-12-01" }, part: { config: BASE, status: "alive", first: "2026-12-01" } },
    values: { a: values(a), b: values(b), part: INPUTS.map((_, i) => (i === 0 ? null : 1)) },
    stepValues: INPUTS.map(() => [{ "joint.route.length": 30 }, { "joint.route.length": 20 }]),
    nights: [{ date }],
  } as unknown as SweepState;
  return { state, manifest: { inputs: INPUTS } as unknown as Pick<JointManifest, "inputs">, inputs: INPUTS.map((i) => layout(i.id)), theory, reads };
}
const regionOf = (atlas: JointAtlas, key: string) => atlas.regions.find((r) => regionKey(r) === key)!;

describe("the bounds", () => {
  it("gives the area of the boxes over the least hull, and the gap for each edge between two boxes", () => {
    // Four boxes of 10 with a gap of 5 have a hull of 625 at best, and the bound is not below 400 / 625.
    expect(BOUND).toBeGreaterThanOrEqual(0.64);
    expect(BOUND).toBeLessThan(1);
    expect(routeBound(layout("x"))).toBe(2.5);
    expect(routeBound({ ...layout("x"), edges: [] })).toBe(0);
  });

  it("gives the bound 1 where the bound of the pack does not hold", () => {
    const input = layout("x");
    expect(fillBound({ ...input, boxes: [] })).toBe(1);
    expect(fillBound({ ...input, boxes: input.boxes.map((b, i) => (i === 1 ? { ...b, parent: "b0" } : b)) })).toBe(1);
  });

  it("holds for each layout of two packers that breaks no hard rule, on a sample of the corpus", () => {
    const { inputs, manifest } = jointCorpus("joint-v2", { seeds: [1] });
    let read = 0;
    inputs.forEach((input, i) => {
      if (i % 5 !== 0 || manifest.inputs[i]!.stress === true || input.boxes.length > 60) return;
      for (const id of ["maxrects-cp", "shelf-best"]) {
        const { measures, hard } = routedFacts(input, packEntry(PACK_ENTRIES.find((e) => e.id === id)!, packInputOf(input), 1), "corners", id);
        if (Object.values(hard).some((v) => v > 0)) continue;
        read += 1;
        expect(measures["joint.fill"], input.id).toBeLessThanOrEqual(fillBound(input) + 1e-6);
        expect(measures["joint.route.length"] ?? Infinity, input.id).toBeGreaterThanOrEqual(routeBound(input) - 1e-6);
      }
    });
    expect(read).toBeGreaterThan(5);
  });
});

describe("the atlas", () => {
  const source = sourceOf((c) => (c.count === 10 ? 0.6 : 0.3), () => 0.4);
  const atlas = jointAtlas(source, FAST);

  it("gives the leader, the margin and the confidence of each region, and no leader for a region with few specs", () => {
    expect(atlas).toMatchObject({ epoch: "e1", night: "2026-12-21", inputs: 96, specs: 48, configs: 2, brokenBounds: 0 });
    expect(regionOf(atlas, "count=10")).toMatchObject({ leader: "a", second: "b", confidence: 1, misses: 0, margin: { estimate: 0.2, low: 0.2, high: 0.2 } });
    expect(regionOf(atlas, "count=50")).toMatchObject({ leader: "b", second: "a" });
    expect(regionOf(atlas, "ports=top")).toEqual({ feature: "ports", value: "top", specs: 2, leader: null, reads: [] });
    expect(regionOf(atlas, "count=10").score).toEqual({ measure: "sweep.score", best: 0.6, bound: Number(BOUND.toFixed(6)) });
    expect(regionOf(atlas, "count=10").routes).toEqual({ measure: "joint.route.length", best: 20, bound: 2.5 });
  });

  it("gives the response to one change with all other choices fixed", () => {
    const step = atlas.steps.find((s) => s.name === "highways.router")!;
    expect(step).toMatchObject({ from: "corners", to: "search", pairs: 1, change: { estimate: -0.05 } });
    expect(step.change.low).toBeLessThan(-0.05);
    expect(step.change.high).toBeGreaterThan(-0.05);
    // The two configs differ in the router only, so no other choice has a step.
    expect(atlas.steps).toHaveLength(1);
  });

  it("gives each strategy its best config, its response to the features and its theory", () => {
    const router = atlas.strategies.find((s) => s.option === "corners")!;
    expect(router).toMatchObject({ stage: "highways.router", configs: 1, best: "a", mean: 0.45, response: { count: { 10: 0.6, 50: 0.3 } } });
    expect(router.theory?.method).toBe(theory.find((t) => t.part === "route" && t.id === "corners")!.method);
  });

  it("passes its own parser, and the same source gives the same atlas", () => {
    expect(readAtlas(JSON.parse(JSON.stringify(atlas)))).toEqual(atlas);
    expect(jointAtlas(source, FAST)).toEqual(atlas);
  });
});

describe("the atlas of an epoch of the engine spaces", () => {
  const names = ["rows+corners", "rows+search", "skyline+corners", "skyline+search", "select+corners", "rows+portfolio"];
  const base = sourceOf(() => 0.5, () => 0.5);
  const epoch = epochNameOf("test", { packing: "1.0.0", highways: "1.0.0" }, "engines");
  // The router sets most of the score, and each input has its own small part.
  const value = (name: string, i: number): number => (name.endsWith("+search") ? 0.2 : 0.5) + (name.startsWith("skyline") ? 0.01 : 0) + (i % 7) / 1000;
  const state = {
    ...base.state,
    epoch,
    configs: Object.fromEntries(names.map((name) => [name, { config: sweepSpace("engines").named![name]!, status: "alive", first: "2026-12-01" }])),
    values: Object.fromEntries(names.map((name) => [name, INPUTS.map((_, i) => value(name, i))])),
  } as unknown as SweepState;
  const atlas = jointAtlas({ ...base, state }, FAST);

  it("gives the theory of each packer and each router from the stages of the engines", () => {
    const method = (stage: string, option: string): string | undefined => atlas.strategies.find((s) => s.stage === stage && s.option === option)!.theory?.method;
    const row = (part: string, id: string): string => theory.find((t) => t.part === part && t.id === id)!.method;
    expect(method("packing.placement", "skyline")).toBe(row("pack", "skyline"));
    expect(method("packing.combine", "select")).toBe(row("pack", "select"));
    expect(method("highways.routing", "search")).toBe(row("route", "search"));
    expect(method("highways.combine", "portfolio")).toBe(row("route", "portfolio"));
    // A stage with no strategy of its own gets no theory.
    expect(method("packing.size-search", "log-sweep")).toBeUndefined();
  });

  it("gives the sensitivity to the groups of the engines, and not an index of 0 for each group", () => {
    const router = atlas.sensitivity.find((s) => s.stage === "router")!;
    expect(router.estimate).toBeGreaterThan(0.9);
  });
});

describe("the solved regions", () => {
  it("solves a region by the bound when its leader is within the smallest effect of the sweep", () => {
    const atlas = jointAtlas(sourceOf((c) => (c.count === 10 ? BOUND - 0.004 : 0.2), () => 0.1), FAST);
    expect(regionOf(atlas, "count=10").solved).toMatchObject({ kind: "bound", measure: "sweep.score", within: 0.005 });
    expect(regionOf(atlas, "count=50").solved).toBeUndefined();
    expect(atlas.solved).toEqual({ regions: 1, specs: 24, share: 0.5 });
    const far = jointAtlas(sourceOf((c) => (c.count === 10 ? BOUND - 0.006 : 0.2), () => 0.1), FAST);
    expect(far.solved).toEqual({ regions: 0, specs: 0, share: 0 });
  });

  it("solves a region by one leader for 4 weeks, and not after a new leader or a gap of more than 7 days", () => {
    const weekly = (days: readonly string[], leader = "a"): AtlasReads => ({ "count=10": days.map((date) => ({ date, leader })) });
    const score: Score = (c) => (c.count === 10 ? 0.5 : 0.2);
    const run = (reads: AtlasReads) => regionOf(jointAtlas(sourceOf(score, () => 0.1, reads), FAST), "count=10").solved;
    expect(run(weekly(["2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14"]))).toEqual({ kind: "weeks", leader: "a", weeks: 4, since: "2026-11-23", until: "2026-12-21" });
    expect(run(weekly(["2026-11-24", "2026-11-30", "2026-12-07", "2026-12-14"]))).toBeUndefined();
    expect(run(weekly(["2026-11-23", "2026-11-30", "2026-12-14"]))).toBeUndefined();
    expect(run({ "count=10": [...weekly(["2026-11-23", "2026-11-30", "2026-12-14"])["count=10"]!, { date: "2026-12-07", leader: "b" }] })).toBeUndefined();
  });

  it("sets the bound to 1 for an input with a score above its bound, and counts the input", () => {
    const atlas = jointAtlas(sourceOf((c) => (c.count === 10 ? BOUND + 0.01 : 0.2), () => 0.1), FAST);
    expect(atlas.brokenBounds).toBe(48);
    expect(regionOf(atlas, "count=10")).toMatchObject({ score: { bound: 1 } });
    expect(regionOf(atlas, "count=10").solved).toBeUndefined();
  });
});

describe("the reads of the leaders", () => {
  it("adds the leaders of a night, replaces a second read of one night and keeps the newest reads", () => {
    const leaders = regionLeaders(sourceOf(() => 0.5, () => 0.4).state, { inputs: INPUTS } as unknown as Pick<JointManifest, "inputs">);
    expect(leaders["all=all"]).toBe("a");
    expect(leaders["ports=top"]).toBeUndefined();
    const twice = addReads(addReads({}, "2026-12-20", { r: "x" }), "2026-12-20", { r: "y" });
    expect(twice).toEqual({ r: [{ date: "2026-12-20", leader: "y" }] });
    let many: AtlasReads = {};
    for (let d = 0; d < ATLAS_READS + 5; d++) many = addReads(many, new Date(Date.UTC(2026, 0, 1 + d)).toISOString().slice(0, 10), { r: "x" });
    expect(many["r"]).toHaveLength(ATLAS_READS);
    expect(many["r"]![0]!.date).toBe("2026-01-06");
  });

  it("carries the reads from one atlas to the next, also for a region with no leader tonight", () => {
    const first = jointAtlas(sourceOf(() => 0.5, () => 0.4, { "ports=top": [{ date: "2026-12-01", leader: "a" }] }, "2026-12-20"), FAST);
    const next = jointAtlas(sourceOf(() => 0.3, () => 0.4, readsOfAtlas(first)), FAST);
    expect(regionOf(next, "all=all").reads).toEqual([{ date: "2026-12-20", leader: "a" }, { date: "2026-12-21", leader: "b" }]);
    expect(regionOf(next, "ports=top").reads).toEqual([{ date: "2026-12-01", leader: "a" }]);
  });

  it("reads the newest atlas of a tree, then the atlas of the epoch before, then the file of the repository", () => {
    const tree = mkdtempSync(join(tmpdir(), "atlas-"));
    try {
      const write = (epoch: string, leader: string): void => {
        mkdirSync(dirname(atlasPath(tree, epoch)), { recursive: true });
        writeFileSync(atlasPath(tree, epoch), JSON.stringify({ regions: [{ feature: "all", value: "all", reads: [{ date: "2026-12-20", leader }] }] }));
      };
      expect(earlierReads(tree, ["e2", undefined])["all=all"]!.length).toBeGreaterThan(20);
      write("e1", "a");
      expect(earlierReads(tree, ["e2", "e1"])["all=all"]).toEqual([{ date: "2026-12-20", leader: "a" }]);
      write("e2", "b");
      expect(earlierReads(tree, ["e2", "e1"])["all=all"]).toEqual([{ date: "2026-12-20", leader: "b" }]);
    } finally {
      rmSync(tree, { recursive: true, force: true });
    }
  });
});

describe("the files", () => {
  it("has the theory of each pack entry and each router of the joint space, and of no other strategy", () => {
    const options = (stage: string): string[] => JOINT_SPACE.stages.find((s) => s.name === stage)!.options.map((o) => o.id).sort();
    const rows = (part: string): string[] => theory.filter((t) => t.part === part).map((t) => t.id).sort();
    expect(rows("pack")).toEqual(options("packing.entry"));
    expect(rows("route")).toEqual(options("highways.router"));
    for (const row of theory) for (const claim of [row.cost, row.guarantee]) expect(claim.basis === "none" || claim.text !== "", row.id).toBe(true);
  });

  it("gives the faults of a file that is not an atlas", () => {
    const atlas = JSON.parse(JSON.stringify(jointAtlas(sourceOf(() => 0.5, () => 0.4), FAST))) as Record<string, any>;
    expect(readAtlas(null)).toEqual(["The file is not an object."]);
    expect(readAtlas({ ...atlas, schema: "x" })).toEqual(["The schema is not joint-atlas/1."]);
    expect(readAtlas({ ...atlas, night: 3, steps: undefined })).toEqual(["night is not a text", "steps is not a list"]);
    const [first, ...rest] = atlas["regions"] as Record<string, unknown>[];
    expect(readAtlas({ ...atlas, regions: [{ ...first, margin: undefined }, ...rest] })).toEqual(["regions[0] is not valid"]);
    const faults = readAtlas({ ...atlas, regions: [{ ...first, solved: { kind: "bound", measure: "sweep.score", best: 0.2, bound: 0.9, within: 0.005 } }, ...rest] });
    expect(Array.isArray(faults) && faults[0]!.startsWith("regions[0].")).toBe(true);
  });

  it("does not stop the night when there is no atlas", () => {
    const source = sourceOf(() => 0.5, () => 0.4);
    expect(nightAtlas(source, FAST).line).toMatch(/^Atlas: 0 of \d+ regions are solved\. They cover 0\.0 % of the 48 specs\.$/);
    const empty = nightAtlas({ ...source, state: { ...source.state, values: {} } });
    expect(empty.atlas).toBeUndefined();
    expect(empty.line).toMatch(/^Atlas: no atlas of this night\. jointAtlas: 0 configs /);
  });
});
