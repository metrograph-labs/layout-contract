import type { EfficacyMap, EfficacyVersus } from "@layout-contract/joint/browser";
import { describe, expect, it } from "vitest";
import { effectChart, efficacyHtml, fitNote, frontChart, loadEfficacy, mapFileUrl, profileChart, profileLines, regionChart, winsNote } from "./efficacy.ts";
import { type Fetch, SWEEP_RAW } from "./sweep.ts";

const versus = (reference: "best" | "incumbent", estimate: number, low: number, high: number, verdict: EfficacyVersus["verdict"]): EfficacyVersus => ({ reference, estimate, low, high, p: 0.001, adjusted: verdict === "tie" ? 1 : 0.01, heldOut: estimate / 2, verdict });
const share = (estimate: number) => ({ estimate, low: estimate - 0.05, high: estimate + 0.05 });
const MAP: EfficacyMap = {
  schema: "efficacy-map/1",
  epoch: "e2",
  corpus: "joint-v2",
  night: "2026-12-21",
  seed: 1,
  inputs: 222,
  specs: 74,
  configs: 147,
  incomplete: 16,
  best: "b",
  incumbent: "i",
  labels: { b: "tabu <b>", i: "cp", f: "select" },
  folds: 5,
  minSpecs: 12,
  level: 0.05,
  tests: 5,
  regions: [
    { feature: "all", value: "all", specs: 74, config: "b", folds: 5, versus: [versus("incumbent", 0.08, -0.02, 0.2, "tie")] },
    { feature: "sizes", value: "bimodal", specs: 14, config: "f", folds: 5, versus: [versus("best", 0.02, -0.03, 0.08, "tie"), versus("incumbent", 0.22, 0.08, 0.36, "win")] },
    { feature: "kind", value: "rect-grid", specs: 42, config: "b", folds: 1, versus: [versus("best", 0, 0, 0, "tie"), versus("incumbent", 0.11, 0.02, 0.21, "no one config")] },
    { feature: "ports", value: "top", specs: 3, config: null, folds: 0, versus: [], noRead: "The region has 3 specs." },
  ],
  fits: [
    { config: "i", measure: "score", specs: 74, mean: 0.33, lambda: 1, r2: 0.49, effects: [{ feature: "count", value: "10", specs: 22, estimate: 0.05, low: -0.01, high: 0.1 }] },
    { config: "b", measure: "score", specs: 74, mean: 0.416, lambda: 1, r2: 0.376, effects: [{ feature: "count", value: "10", specs: 22, estimate: 0.1, low: 0.05, high: 0.15 }, { feature: "count", value: "1k", specs: 16, estimate: -0.07, low: -0.12, high: 0.01 }] },
    { config: "b", measure: "stability", specs: 56, mean: 0.83, lambda: 300, r2: 0.0001, effects: [] },
  ],
  noFits: [],
  ratios: [1, 1.1, 2],
  profiles: [
    { config: "b", shares: [share(0.13), share(0.38), share(0.79)] },
    { config: "i", shares: [share(0.07), share(0.2), share(0.53)] },
    { config: "f", shares: [share(0.27), share(0.57), share(0.71)] },
  ],
  frontShare: 0.05,
  fronts: [
    { kind: "all", objectives: ["score", "time"], configs: 147, specs: 74, timesDrawn: false, points: [{ config: "b", score: 0.416, ms: 844, front: true, share: 0.54 }, { config: "f", score: 0.393, ms: 128, front: true, share: 0.95 }, { config: "i", score: 0.391, ms: 228, front: false, share: 0.23 }] },
    { kind: "all", objectives: ["score", "time", "stability"], configs: 13, specs: 74, timesDrawn: false, points: [{ config: "f", score: 0.393, ms: 128, stability: 0.21, front: true, share: 0.98 }] },
  ],
};

/** This function gives a fake `fetch`: a text for an address, or an HTTP status. An address with no entry gives 404. */
const fake = (files: Readonly<Record<string, string | number>>): Fetch => async (url) => {
  const v = files[url];
  return typeof v === "string" ? { ok: true, status: 200, text: async () => v } : { ok: false, status: v ?? 404, text: async () => "" };
};
const at = (epoch: string): string => `${SWEEP_RAW}/epochs/${epoch}/efficacy.json`;

describe("the read of the map", () => {
  it("takes the map of the newest epoch that has one, and tells when it is older", async () => {
    const now = await loadEfficacy(fake({ [at("e2")]: JSON.stringify(MAP) }), ["e2", "e1"]);
    expect(now).toEqual({ kind: "ready", latest: "e2", map: MAP });
    expect(efficacyHtml(now)).not.toContain("Older engines");
    // The map can be two epochs back, so the page names its epoch.
    expect(efficacyHtml(await loadEfficacy(fake({ [at("e2")]: JSON.stringify(MAP) }), ["e4", "e3", "e2"]))).toContain("This map is of the older epoch <code>e2</code>.");
    const older = await loadEfficacy(fake({ [at("e2")]: JSON.stringify(MAP) }), ["e3", "e2"]);
    expect(efficacyHtml(older)).toContain("The newest epoch <code>e3</code> has no map yet.");
  });

  it("says that there is no map yet when each of the newest epochs gives 404", async () => {
    const signals: unknown[] = [];
    const state = await loadEfficacy(async (url, init) => {
      signals.push(init?.signal);
      return fake({ [at("e1")]: JSON.stringify(MAP) })(url, init);
    }, ["e5", "e4", "e3", "e1"]);
    // Each read has its own time limit, so a slow read does not take the time of the next read.
    expect(new Set(signals).size).toBe(signals.length);
    expect(state).toEqual({ kind: "none", latest: "e5" });
    expect(efficacyHtml(state)).toContain("No map yet");
  });

  it("shows a failure for an HTTP error, a cut read, bad JSON and a win with no interval, and does not hide it behind an older map", async () => {
    const older = { [at("e2")]: JSON.stringify(MAP) };
    expect(await loadEfficacy(fake({ ...older, [at("e3")]: 500 }), ["e3", "e2"])).toEqual({ kind: "failed", message: "efficacy.json gave HTTP 500" });
    expect(await loadEfficacy(fake({ ...older, [at("e3")]: "{" }), ["e3", "e2"])).toEqual({ kind: "failed", message: "efficacy.json is not valid JSON" });
    expect(await loadEfficacy(async () => Promise.reject(new Error("offline")), ["e3"])).toEqual({ kind: "failed", message: "offline" });
    const region = MAP.regions[1]!;
    const bad = { ...MAP, regions: [{ ...region, versus: [{ ...region.versus[1]!, low: undefined }] }] };
    const state = await loadEfficacy(fake({ [at("e3")]: JSON.stringify(bad) }), ["e3"]);
    expect(state).toEqual({ kind: "failed", message: "regions[0].versus[0] has no interval" });
    expect(efficacyHtml(state)).toContain("The page did not get the efficacy maps.");
  });
});

describe("the maps", () => {
  it("state the wins over each reference first, with the name of each region", () => {
    const note = winsNote(MAP);
    expect(note).toContain("No region wins over the best single config.");
    expect(note).toContain("no proven gain");
    expect(note).toContain("1 region wins over the incumbent (<code>sizes = bimodal</code>).");
    const regions = MAP.regions.map((r) => (r.feature === "sizes" ? { ...r, versus: r.versus.map((v) => ({ ...v, low: 0.01, verdict: "win" as const })) } : r));
    expect(winsNote({ ...MAP, regions })).not.toContain("no proven gain");
  });

  it("draw one row for each region of a reference, the largest gain first, and mark each win with a word", () => {
    const svg = regionChart(MAP, "incumbent", 500);
    expect([...svg.matchAll(/<text class="end"[^>]*>([^<]*)</g)].map(([, t]) => t)).toEqual(["sizes = bimodal", "kind = rect-grid", "all inputs"]);
    expect([...svg.matchAll(/<text class="end tag"[^>]*>([^<]*)</g)].map(([, t]) => t)).toEqual(["win", "split"]);
    expect(svg.match(/class="span s1"/g)).toHaveLength(1);
    expect(regionChart(MAP, "best", 500).match(/class="span s0"/g)).toHaveLength(2);
  });

  it("keep each mark of each chart inside its width, on a desktop and on a phone", () => {
    for (const width of [300, 520, 900])
      for (const svg of [regionChart(MAP, "incumbent", width), effectChart(MAP, MAP.fits[1]!, width), frontChart(MAP, MAP.fronts[0]!, width), profileChart(MAP, width)]) {
        expect(svg).toContain(`width="${width}"`);
        const xs = [...svg.matchAll(/ (?:x|cx|x1|x2)="(-?[\d.]+)"/g)].map(([, x]) => Number(x));
        expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
        expect(Math.max(...xs)).toBeLessThanOrEqual(width);
        expect(svg).not.toContain("NaN");
      }
  });

  it("number the configs of the front by their time, and give the same numbers in the table", () => {
    const svg = frontChart(MAP, MAP.fronts[0]!, 500);
    expect(svg.match(/<circle class="dot s1"/g)).toHaveLength(2);
    expect(svg.match(/<circle class="dot s0"/g)).toHaveLength(1);
    const html = efficacyHtml({ kind: "ready", latest: "e2", map: MAP }, 500);
    expect(html).toMatch(/<td class="num">1<\/td><td><code>select<\/code>/);
    expect(html).toMatch(/<td class="num">2<\/td><td><code>tabu &lt;b&gt;<\/code>/);
  });

  it("draw the profile of the best config, the most first places and the incumbent, each one time", () => {
    expect(profileLines(MAP).map((l) => l.config)).toEqual(["b", "f", "i"]);
    expect(profileLines({ ...MAP, best: "f" }).map((l) => l.config)).toEqual(["f", "i"]);
  });

  it("say when the features do not explain a measure", () => {
    expect(fitNote(MAP.fits[1]!)).toContain("the features explain 38% of the spread on new specs");
    expect(fitNote(MAP.fits[2]!)).toContain("the features do not explain this measure");
    expect(fitNote({ ...MAP.fits[2]!, r2: null })).toContain("no R²");
  });

  it("show each part with its source, escape each name and list the regions with no read", () => {
    const html = efficacyHtml({ kind: "ready", latest: "e2", map: MAP }, 500);
    expect(html).toContain(mapFileUrl("e2"));
    expect(html).not.toContain("tabu <b>");
    expect(html).toContain("ports = top (3)");
    expect(html).toContain("all inputs: score, time, move (74 specs)");
    // The first fit is the score of the best single config.
    expect(html).toContain('<option value="1" selected>score of tabu');
    expect(efficacyHtml({ kind: "ready", latest: "e2", map: { ...MAP, fits: [], fronts: [] } }, 500)).not.toContain("data-efficacy-fit");
  });
});
