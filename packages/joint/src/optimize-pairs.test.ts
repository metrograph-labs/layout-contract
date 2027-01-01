import type { LayoutInput, LayoutRecord } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import { analyze, type AnalysisInput, laneRows, packOf, reportMarkdown } from "./analysis.ts";
import { jointCorpus } from "./corpus.ts";
import { chosenOptions } from "./cover.ts";
import { DEFAULT_ENERGY, LOCAL_MOVES, optimizePack } from "./optimizer.ts";
import { isIterPack, laneParts } from "./lanes.ts";
import { isOptimizePack, optimizeEntries } from "./optimize-pairs.ts";
import { PACK_ENTRIES, packEntry, packInputOf, pairId, pairRuns, readsLinks, runInput } from "./runner.ts";
import { readerMeasures } from "./reader-measures.ts";
import { isSkeletonPack } from "./skeleton.ts";

/** 20 equal boxes with a gap, in a container of a fixed width, with 12 edges from the first row to the last row. */
const wall: LayoutInput = {
  schema: "layout-input/1",
  id: "test/optimize/s1",
  seed: 1,
  gap: 10,
  container: { fixed: "width", w: 260 },
  boxes: Array.from({ length: 20 }, (_, i) => ({ id: `b${i}`, w: 40, h: 40 })),
  edges: Array.from({ length: 12 }, (_, i) => ({ id: `e${i}`, source: `b${i % 5}`, target: `b${15 + ((i * 3) % 5)}` })),
};
const packs = PACK_ENTRIES.filter((p) => p.id === "rows");
const optimized = optimizeEntries(["rows"], ["corners"]);
const PAIR = "lanes-optimize.rows.corners+corners";
const run = (input: LayoutInput): LayoutRecord[] => runInput(input, undefined, { packs, routers: ["corners"], optimized });

describe("optimizeEntries", () => {
  it("gives 6 optimizer pairs with ids that parse as lane pairs, and not as the pairs of another kind", () => {
    const entries = optimizeEntries();
    expect(entries).toHaveLength(6);
    for (const e of entries) {
      expect(laneParts(e.id)).toEqual({ variant: "lanes-optimize", pack: e.pack, router: e.router });
      expect([isOptimizePack(e.id), isIterPack(e.id), isSkeletonPack(e.id)]).toEqual([true, false, false]);
      expect(isOptimizePack(packOf(pairId(e.pack, e.router)))).toBe(false);
    }
  });
});

describe("runInput with optimizer pairs", () => {
  it("gives the layout of optimizePack from the named strategy, with a lower energy and no new hard break of the pack", () => {
    const [base, pair] = Array.from(pairRuns(wall, undefined, { packs, routers: ["corners"], optimized }));
    const r = pair!.record;
    expect([base!.record.strategy, r.strategy]).toEqual(["rows+corners", PAIR]);
    expect(r.skipped).toBeUndefined();
    expect(r.measures["optimize.end"]).toBeLessThan(r.measures["optimize.start"]!);
    expect(r.measures["optimize.taken"]).toBeGreaterThan(0);
    expect(r.measures["optimize.tried"]).toBeGreaterThanOrEqual(r.measures["optimize.taken"]!);
    expect(r.options["optimize"]).toEqual({ base: "rows+corners", terms: Object.fromEntries(DEFAULT_ENERGY.map((t) => [t.term.id, t.weight])), moves: LOCAL_MOVES.map((m) => m.id) });
    const start = packEntry(packs[0]!, packInputOf(wall, { links: readsLinks(packs[0]!) }), 1);
    expect(pair!.pack!.placements).toEqual(optimizePack(wall, start).output.placements);
    for (const [rule, n] of Object.entries(r.hard)) if (rule.startsWith("pack.")) expect(n, rule).toBeLessThanOrEqual(base!.record.hard[rule] ?? 0);
    // The router draws the new places, so the straight lines of the energy give a shorter drawing.
    expect(readerMeasures(pair!)["route.ink"]).toBeLessThan(readerMeasures(base!)["route.ink"]!);
  });

  it("has the time of the pack, the optimizer and the route, and gives the same output two times", () => {
    const [, r] = run(wall);
    expect(r!.ms - r!.measures["pack.ms"]!).toBeCloseTo(r!.measures["route.ms"]!, 6);
    expect(r!.measures["pack.ms"]).toBeGreaterThan(r!.measures["time.optimize.ms"]!);
    expect(r!.deterministic).toBe(true);
    expect(run(wall)[1]!.outputHash).toBe(r!.outputHash);
  });

  it("gives a full record with moved boxes for each kind of input", () => {
    const kinds: Readonly<Record<string, Partial<LayoutInput>>> = {
      obstacles: { obstacles: [{ id: "o", region: { kind: "rect", x: 0, y: 0, w: 20, h: 20 } }] },
      shape: { container: { fixed: "width", w: 260, shape: { kind: "circle", cx: 130, cy: 130, r: 130 } } },
      pairGaps: { pairGaps: [{ a: "b0", b: "b15", gap: 20 }] },
      anchor: { boxes: wall.boxes.map((b) => (b.id === "b3" ? { ...b, anchor: { side: "top", at: 0 } } : b)) },
    };
    for (const [kind, more] of Object.entries(kinds)) {
      const [base, r] = run({ ...wall, ...more, id: `test/${kind}/s1` });
      expect([base!.skipped, r!.skipped], kind).toEqual([undefined, undefined]);
      expect(r!.measures["optimize.end"], kind).toBeLessThan(r!.measures["optimize.start"]!);
      for (const [rule, n] of Object.entries(r!.hard)) if (rule.startsWith("pack.")) expect(n, `${kind} ${rule}`).toBeLessThanOrEqual(base!.hard[rule] ?? 0);
    }
  });

  it("gives a full record for a box with a parent, when the router reads the layout of the packer", () => {
    const nested = { ...wall, id: "test/parent/s1", boxes: wall.boxes.map((b) => (b.id === "b3" ? { ...b, parent: "b4" } : b)) };
    // The packer puts the child next to its parent. The router `straight` draws that layout.
    const [base, r] = runInput(nested, undefined, { packs, routers: ["straight"], optimized: [{ ...optimized[0]!, router: "straight" }] });
    expect([base!.skipped, r!.skipped]).toEqual([undefined, undefined]);
    expect(r!.measures["optimize.end"]).toBeLessThan(r!.measures["optimize.start"]!);
    // The router `corners` refuses that layout of the packer. Then the two records have its reason, and not a reason of the optimizer.
    const [refused, same] = run(nested);
    expect(refused!.skipped).toMatch(/is not inside the box of its frame/);
    expect(same!.skipped).toBe(refused!.skipped);
  });

  it("moves the boxes of each headline input with a container shape or with obstacles", () => {
    const corpus = jointCorpus("joint-v2", { seeds: [1] });
    const stress = new Set(corpus.manifest.inputs.filter((e) => e.stress === true).map((e) => e.id));
    const taken = corpus.inputs.filter((i) => !stress.has(i.id) && i.boxes.length > 1 && i.boxes.length <= 12 && (i.container?.shape !== undefined || (i.obstacles ?? []).length > 0));
    const kindOf = (i: LayoutInput): string => `${i.container?.shape?.kind ?? "none"} ${(i.obstacles ?? []).length > 0}`;
    // The small inputs have each kind of shape of the corpus, with and without obstacles.
    expect(new Set(taken.map(kindOf)).size).toBeGreaterThanOrEqual(5);
    for (const input of taken) {
      const [base, r] = run(input);
      expect([base!.skipped, r!.skipped], input.id).toEqual([undefined, undefined]);
      expect(r!.measures["optimize.end"], input.id).toBeLessThan(r!.measures["optimize.start"]!);
      for (const [rule, n] of Object.entries(r!.hard)) if (rule.startsWith("pack.")) expect(n, `${input.id} ${rule}`).toBeLessThanOrEqual(base!.hard[rule] ?? 0);
    }
  });

  it("skips a base pack that skips, with its reason", () => {
    const off = runInput(wall, { containerSize: "no-such-size" }, { packs, routers: ["corners"], optimized });
    expect(off[1]!.skipped).toBe(off[0]!.skipped);
    expect(off[1]!.skipped).toBeDefined();
    expect(() => runInput(wall, undefined, { packs, routers: ["corners"], optimized: optimizeEntries(["no"], ["corners"]) })).toThrow('no pack entry "no"');
  });

  it("does not change the default records", () => {
    const plain = runInput(wall, undefined, { packs, routers: ["corners"] });
    expect(plain).toHaveLength(1);
    expect(plain[0]!.outputHash).toBe(run(wall)[0]!.outputHash);
  });

  it("gives a row against the base pair and a table of the energies", () => {
    const records = run(wall);
    const inputs: AnalysisInput[] = [{ id: wall.id, spec: "wall", seed: 1, kind: "wall", cell: {} }];
    const rows = laneRows(records, inputs);
    const m = records[1]!.measures;
    expect(rows.map((r) => [r.pair, r.base])).toEqual([[PAIR, "rows+corners"]]);
    expect(rows[0]!.optimize).toEqual({ start: m["optimize.start"], end: m["optimize.end"], kept: 0, taken: m["optimize.taken"]! / m["optimize.tried"]!, ms: m["time.optimize.ms"] });
    expect(rows[0]!.skeleton).toBeUndefined();
    expect(reportMarkdown(analyze(records, inputs, {}))).toContain("### The energy of the optimizer pairs");
  });
});

describe("chosenOptions with optimizer pairs", () => {
  it("takes an optimizer pair and adds its base pair", () => {
    const o = chosenOptions(["lanes-optimize.maxrects-cp.corners+corners"]);
    expect(o.optimized?.map((e) => e.id)).toEqual(["lanes-optimize.maxrects-cp.corners"]);
    expect(o.pairs).toEqual(["rows+portfolio", "maxrects-cp+corners"]);
    expect(chosenOptions(["rows+corners"])).not.toHaveProperty("optimized");
    expect(() => chosenOptions(["lanes-optimize.no.corners+corners"])).toThrow("skeleton pairs or optimizer pairs: lanes-optimize.no.corners+corners");
  });
});
