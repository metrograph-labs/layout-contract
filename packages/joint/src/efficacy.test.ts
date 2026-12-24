import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import type { JointManifest } from "./corpus.ts";
import { readEfficacyMap, type EfficacyMap } from "./efficacy-file.ts";
import { efficacyMap, efficacyMarkdown, effectSpreads, nightEfficacy, verdictOf, type EfficacyOptions, type EfficacySource } from "./efficacy.ts";
import type { SweepState } from "./night.ts";
import { JOINT_SPACE } from "./space.ts";
import type { StabilityRead } from "./stability-file.ts";
import { INCUMBENT, type SummaryRow } from "./sweep.ts";

/** The specs of a test: 2 kinds, 3 values of the feature `count`, and one rare value of the feature `ports`. */
const SPECS = Array.from({ length: 72 }, (_, i) => ({ id: `test/${i % 2 === 0 ? "cards" : "dash"}.${i}`, cell: { count: [10, 50, 100][i % 3]!, ports: i % 24 === 0 ? "top" : "sides", same: "x" } }));
const INPUTS = SPECS.flatMap((s) => [1, 2].map((seed) => ({ id: `${s.id}/s${seed}`, cell: s.cell })));
const STRESS = { id: "test/cards.stress/s1", cell: { count: 10, ports: "sides", same: "x" }, stress: true };
const CONFIG = JOINT_SPACE.named![INCUMBENT]!;
const FAST: EfficacyOptions = { incumbent: "inc", runs: 4000, draws: 200 };

/** The score of a config on an input. */
type Score = (cell: { count: number; ports: string }, id: string) => number;

/** This function gives the source of the maps for configs with these scores and times. */
function sourceOf(scores: Record<string, Score>, ms: Record<string, number> = {}): EfficacySource {
  const inputs = [...INPUTS, STRESS];
  const ids = Object.keys(scores);
  const state = {
    epoch: "e1",
    corpus: "test",
    inputs: inputs.map((i) => i.id),
    configs: Object.fromEntries(ids.map((id) => [id, { config: CONFIG, status: "alive", first: "2026-12-01" }])),
    values: Object.fromEntries(ids.map((id) => [id, inputs.map((i) => (i === STRESS ? null : scores[id]!(i.cell, i.id)))])),
    nights: [{ date: "2026-12-02" }],
  } as unknown as SweepState;
  const summary = ids.flatMap((config) => ["cards", "dash"].map((family) => ({ config, cell: "headline", family, n: 72, ms: 72 * (ms[config] ?? 10) }) as unknown as SummaryRow));
  return { state, summary, manifest: { inputs } as unknown as Pick<JointManifest, "inputs"> };
}

const regionOf = (map: EfficacyMap, feature: string, value: string) => map.regions.find((r) => r.feature === feature && r.value === value)!;
const against = (map: EfficacyMap, feature: string, value: string, reference: string) => regionOf(map, feature, value).versus.find((v) => v.reference === reference)!;

describe("the win regions", () => {
  // The config "small" gains 0.1 on the inputs with 10 boxes and loses on the rest. The config "wide" is the best single config.
  const noise = random(3);
  const jitter = new Map(INPUTS.map((i) => [i.id, noise.range(-0.02, 0.02)]));
  const map = efficacyMap(sourceOf({ inc: (_, id) => 0.4 + jitter.get(id)!, wide: () => 0.5, small: (c, id) => (c.count === 10 ? 0.6 : 0.3) + jitter.get(id)! }), FAST);

  it("finds a planted region against both references, with a corrected interval above 0", () => {
    expect(map).toMatchObject({ best: "wide", incumbent: "inc", inputs: 144, specs: 72, configs: 3, incomplete: 0 });
    expect(regionOf(map, "count", "10")).toMatchObject({ config: "small", folds: 5, specs: 24 });
    const win = against(map, "count", "10", "best");
    expect(win.verdict).toBe("win");
    expect(win.low).toBeGreaterThan(0.08);
    expect(win.low).toBeLessThan(win.estimate);
    expect(win.high).toBeGreaterThan(win.estimate);
    expect(win.adjusted).toBeGreaterThan(win.p);
    // Each fold chooses the same config, so the held-out gain is the gain.
    expect(win.heldOut).toBeCloseTo(win.estimate, 5);
  });

  it("gives a tie where the choice of the region is the best single config, and one test over all inputs", () => {
    expect(against(map, "count", "50", "best")).toMatchObject({ estimate: 0, verdict: "tie" });
    expect(against(map, "count", "50", "incumbent").verdict).toBe("win");
    expect(regionOf(map, "all", "all").versus.map((v) => v.reference)).toEqual(["incumbent"]);
  });

  it("gives no read for a region with few specs, and does not count it in the family", () => {
    const rare = regionOf(map, "ports", "top");
    expect(rare).toMatchObject({ specs: 3, config: null, versus: [] });
    expect(rare.noRead).toMatch(/3 specs/);
    // The features count (3), kind (2) and ports (1 of 2) have 2 tests for each region with a read. The region of all inputs has 1.
    expect(map.tests).toBe(13);
    expect(map.regions.some((r) => r.feature === "same")).toBe(false);
  });

  // The 10 maps take 2 s on a free computer, and more than 5 s on a CI runner that runs other tests at the same time.
  it("does not call a lucky choice a win: 60 configs of noise give no win over the best single config", { timeout: 30_000 }, () => {
    const reads = Array.from({ length: 10 }, (_, k) => {
      const rng = random(k + 1);
      const scores = Object.fromEntries(["inc", ...Array.from({ length: 60 }, (_, c) => `c${c}`)].map((id) => [id, () => rng.normal(0.5, 0.1)]));
      return efficacyMap(sourceOf(scores), { ...FAST, maxReport: 1, draws: 20 }).regions.flatMap((r) => r.versus);
    }).flat();
    expect(reads.filter((v) => v.verdict !== "tie")).toEqual([]);
    // The mean difference of the chosen config is above 0 from luck only. The held-out difference does not have this luck.
    const incumbent = reads.filter((v) => v.reference === "incumbent");
    const total = (key: "estimate" | "heldOut"): number => incumbent.reduce((s, v) => s + v[key], 0);
    expect(total("estimate") / incumbent.length).toBeGreaterThan(0.02);
    expect(Math.abs(total("heldOut"))).toBeLessThan(total("estimate") / 4);
  });

  it("reads the verdict from the corrected p, the interval and the folds", () => {
    const gain = { estimate: 0.1, low: 0.05, high: 0.15, adjusted: 0.01 };
    expect(verdictOf(gain, 0.05, 3, 5)).toBe("win");
    expect(verdictOf(gain, 0.05, 2, 5)).toBe("no one config");
    expect(verdictOf({ ...gain, adjusted: 0.05 }, 0.05, 5, 5)).toBe("tie");
    expect(verdictOf({ ...gain, low: 0 }, 0.05, 5, 5)).toBe("tie");
  });

  it("gives the same map for the same seed, and leaves out a config that misses an input", () => {
    const source = sourceOf({ inc: () => 0.4, wide: () => 0.5, part: () => 0.9 });
    source.state.values["part"]![0] = null;
    const first = efficacyMap(source, FAST);
    expect(first).toMatchObject({ configs: 2, incomplete: 1, best: "wide" });
    expect(efficacyMap(source, FAST)).toEqual(first);
    source.state.values["inc"]![0] = null;
    expect(() => efficacyMap(source, FAST)).toThrow(RangeError);
  });
});

describe("the maps of a night", () => {
  it("give the map and a line with the wins, and the stability scope", () => {
    const source = sourceOf({ inc: () => 0.4, wide: () => 0.5 });
    const night = nightEfficacy(source, FAST);
    expect(night.map).toEqual(efficacyMap(source, FAST));
    expect(night.line).toMatch(/^Efficacy maps: 2 configs on 72 specs, 13 tests\. Wins over the best single config: 0, over the incumbent: \d+\./);
    expect(night.line).toContain("There is no stability read of this epoch.");
  });

  it("give no map and the reason when no config has each value, so the night goes on", () => {
    const source = sourceOf({ inc: () => 0.4, wide: () => 0.5 });
    for (const values of Object.values(source.state.values)) values[0] = null;
    const night = nightEfficacy(source, FAST);
    expect(night.map).toBeUndefined();
    expect(night.line).toBe("Efficacy maps: no map of this night. efficacyMap: 0 configs have a value on each headline input. The maps need 2 or more.");
  });
});

describe("the fits, the profiles and the fronts", () => {
  const score: Score = (c) => (c.count === 10 ? 0.7 : c.count === 50 ? 0.5 : 0.3);
  const scores: Record<string, Score> = { inc: () => 0.4, wide: score, dead: (c) => (c.count === 100 ? 0 : c.count === 50 ? 0.6 : 0.35) };

  it("gives back a planted effect, and a held-out R² near 1", () => {
    const map = efficacyMap(sourceOf(scores), FAST);
    const fit = map.fits.find((f) => f.config === "wide" && f.measure === "score")!;
    expect(fit.r2).toBeGreaterThan(0.95);
    expect(fit.effects.find((e) => e.feature === "count" && e.value === "10")!.estimate).toBeCloseTo(0.2, 1);
    expect(effectSpreads(fit)[0]).toMatchObject({ feature: "count" });
    expect(map.fits.find((f) => f.config === "inc")!.r2).toBeNull();
    expect(map.noFits.map((n) => n.measure)).toContain("time");
  });

  it("gives the profile as the share of the inputs within a factor of the best", () => {
    const map = efficacyMap(sourceOf(scores), { ...FAST, ratios: [1, 1.5, 100], maxReport: 3 });
    const shares = (id: string) => map.profiles.find((p) => p.config === id)!.shares.map((s) => Number(s.estimate.toFixed(3)));
    expect(shares("wide")).toEqual([0.333, 1, 1]);
    expect(shares("inc")).toEqual([0.333, 0.667, 1]);
    // The score 0 on 24 specs is not solved at any factor.
    expect(shares("dead")).toEqual([0.333, 0.333, 0.667]);
  });

  it("gives the front of the score and the time, with the share of the samples", () => {
    const map = efficacyMap(sourceOf(scores, { inc: 5, wide: 20, dead: 30 }), FAST);
    const all = map.fronts[0]!;
    expect(all).toMatchObject({ kind: "all", timesDrawn: false, configs: 3 });
    expect(all.points.map((p) => [p.config, p.front, p.ms])).toEqual([["inc", true, 5], ["wide", true, 20]]);
    expect(map.fronts.map((f) => f.kind)).toEqual(["all", "cards", "dash"]);
  });

  it("draws the times and fits them when the state has each time", () => {
    const source = sourceOf(scores);
    source.state.times = Object.fromEntries(Object.keys(scores).map((id) => [id, [...INPUTS.map((i) => i.cell.count * (id === "inc" ? 1 : 2)), null]]));
    const map = efficacyMap(source, FAST);
    expect(map.fronts[0]!.timesDrawn).toBe(true);
    expect(map.fits.find((f) => f.config === "wide" && f.measure === "time")!.r2).toBeGreaterThan(0.9);
    expect(map.noFits.some((n) => n.measure === "time")).toBe(false);
  });

  it("adds a front of three objectives from a stability read of the same epoch only", () => {
    const inputs = INPUTS.filter((_, i) => i % 2 === 0).map((i) => i.id);
    const values = (v: number) => ({ mean: inputs.map(() => v), moved: inputs.map(() => v) });
    const stability: StabilityRead = { schema: "joint-stability/1", epoch: "e1", seed: 1, maxBoxes: 100, inputs, configs: { inc: values(0.3), wide: values(0.2), dead: values(0.01) } };
    const map = efficacyMap({ ...sourceOf(scores), stability }, FAST);
    const front = map.fronts.at(-1)!;
    expect(front.objectives).toEqual(["score", "time", "stability"]);
    expect(front.points.map((p) => [p.config, p.front, p.stability])).toEqual([["dead", true, 0.01], ["wide", true, 0.2]]);
    expect(map.fits.filter((f) => f.measure === "stability")).toHaveLength(3);
    const old = efficacyMap({ ...sourceOf(scores), stability: { ...stability, epoch: "e0" } }, FAST);
    expect(old.fronts.every((f) => f.objectives.length === 2)).toBe(true);
    expect(old.noFits.map((n) => n.measure)).toContain("stability");
  });
});

describe("the edges of the maps", () => {
  const scores: Record<string, Score> = { inc: () => 0.4, wide: () => 0.5, dead: () => 0.3 };

  it("leaves a config out of the front of three objectives when its stability is only on inputs out of the scope", () => {
    const inputs = [...INPUTS.map((i) => i.id), STRESS.id];
    const on = (value: (id: string) => number | null) => ({ mean: inputs.map(value), moved: inputs.map(value) });
    const stability: StabilityRead = { schema: "joint-stability/1", epoch: "e1", seed: 1, maxBoxes: 100, inputs, configs: { inc: on(() => 0.3), wide: on(() => 0.2), dead: on((id) => (id === STRESS.id ? 0.1 : null)) } };
    const front = efficacyMap({ ...sourceOf(scores), stability }, FAST).fronts.at(-1)!;
    expect(front.objectives).toHaveLength(3);
    expect(front.configs).toBe(2);
    // With one config that has a stability, there is no front of three objectives.
    const one = efficacyMap({ ...sourceOf(scores), stability: { ...stability, configs: { inc: stability.configs["inc"]!, dead: stability.configs["dead"]! } } }, FAST);
    expect(one.fronts.every((f) => f.objectives.length === 2)).toBe(true);
  });

  it("gives a report with no level when no region has the specs of a read", () => {
    const map = efficacyMap(sourceOf(scores), { ...FAST, minSpecs: 100 });
    expect(map.tests).toBe(0);
    expect(efficacyMarkdown(map)).toContain("The family has no tests, because each region has too few specs.");
    expect(efficacyMarkdown(map)).not.toContain("Infinity");
  });
});

describe("the file of the maps", () => {
  const map = efficacyMap(sourceOf({ inc: () => 0.4, wide: () => 0.5 }), FAST);
  const text = JSON.stringify(map);

  it("reads its own map, and the report has each part", () => {
    expect(readEfficacyMap(JSON.parse(text))).toEqual(map);
    const report = efficacyMarkdown(map);
    for (const part of ["Win regions", "Fits", "Performance profiles", "Pareto fronts"]) expect(report).toContain(`## ${part}`);
  });

  it("refuses a win region with no interval, and a win with an interval that is not above 0", () => {
    const wrong = (change: (v: Record<string, unknown>) => void): unknown => {
      const copy = JSON.parse(text) as { regions: { versus: Record<string, unknown>[] }[] };
      change(copy.regions[0]!.versus[0]!);
      return readEfficacyMap(copy);
    };
    expect(map.regions[0]!.versus[0]!.verdict).toBe("win");
    expect(wrong((v) => delete v["low"])).toEqual(["regions[0].versus[0] has no interval"]);
    expect(wrong((v) => (v["low"] = -0.1))).toEqual(["regions[0].versus[0] is a win with an interval that is not above 0"]);
    expect(readEfficacyMap({ ...map, schema: "efficacy-map/2" })).toEqual(["The schema is not efficacy-map/1."]);
    expect(readEfficacyMap(null)).toEqual(["The file is not an object."]);
  });
});
