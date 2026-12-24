import type { AtlasRegion, JointAtlas } from "@layout-contract/joint/browser";
import { describe, expect, it } from "vitest";
import { atlasHtml, leadOf, loadAtlas, regionTable, responseRows, sensitivityChart, solvedNote, stepChart, strategyTable } from "./atlas.ts";
import { type Fetch, SWEEP_RAW } from "./sweep.ts";

const interval = (estimate: number, half = 0.01) => ({ estimate, low: estimate - half, high: estimate + half });
const reads = (leader: string, ...dates: readonly string[]) => dates.map((date) => ({ date, leader }));
const region = (feature: string, value: string, more: Partial<AtlasRegion>): AtlasRegion => ({
  feature, value, specs: 20, leader: "a", second: "b", margin: interval(0.05), confidence: 0.9, score: { measure: "sweep.score", best: 0.5, bound: 0.8 }, misses: 0.1, reads: reads("a", "2026-12-14", "2026-12-21"), ...more,
});
const ATLAS: JointAtlas = {
  schema: "joint-atlas/1",
  epoch: "e2",
  corpus: "joint-v2",
  night: "2026-12-21",
  inputs: 60,
  specs: 40,
  configs: 2,
  rule: { within: 0.005, weeks: 4, maxGapDays: 7 },
  labels: { a: "tabu <a>", b: "shelf" },
  strategies: [
    { stage: "packing.entry", option: "tabu", configs: 1, best: "a", mean: 0.5, response: { count: { 10: 0.6, 50: 0.4 } }, theory: { method: "Tabu <search>", url: "https://doi.org/10.1/x", cost: { text: "O(n)", basis: "engine" }, guarantee: { text: "", basis: "none" } } },
    { stage: "packing.entry", option: "shelf", configs: 1, best: "b", mean: 0.4, response: { count: { 10: 0.5, 50: 0.3 } }, theory: { method: "Shelf", url: "javascript:alert(1)", cost: { text: "O(n log n)", basis: "method" }, guarantee: { text: "2 OPT", basis: "method" } } },
  ],
  steps: [
    { name: "packing.entry", from: "shelf", to: "tabu", pairs: 3, change: interval(0.1) },
    { name: "highways.router", from: "corners", to: "search", pairs: 2, change: interval(0, 0.02) },
  ],
  sensitivity: [{ stage: "router", ...interval(0.3) }],
  regions: [
    region("all", "all", {}),
    region("count", "10", { score: { measure: "sweep.score", best: 0.6, bound: 0.603 }, solved: { kind: "bound", measure: "sweep.score", best: 0.6, bound: 0.603, within: 0.005 } }),
    region("count", "50", { leader: "b", second: "a", score: { measure: "sweep.score", best: 0.45, bound: 0.7 }, reads: [...reads("a", "2026-12-07"), ...reads("b", "2026-12-14", "2026-12-21")] }),
    { feature: "ports", value: "top", specs: 3, leader: null, reads: [] },
  ],
  solved: { regions: 1, specs: 20, share: 0.5 },
  brokenBounds: 0,
};

/** This function gives a fake `fetch`: a text for an address, or an HTTP status. An address with no entry gives 404. */
const fake = (files: Readonly<Record<string, string | number>>): Fetch => async (url) => {
  const v = files[url];
  return typeof v === "string" ? { ok: true, status: 200, text: async () => v } : { ok: false, status: v ?? 404, text: async () => "" };
};
const at = (epoch: string): string => `${SWEEP_RAW}/epochs/${epoch}/atlas.json`;

describe("the read of the atlas", () => {
  it("takes the atlas of the newest epoch that has one, and tells when it is older", async () => {
    const now = await loadAtlas(fake({ [at("e2")]: JSON.stringify(ATLAS) }), ["e2", "e1"]);
    expect(now).toEqual({ kind: "ready", latest: "e2", atlas: ATLAS });
    expect(atlasHtml(now)).not.toContain("Older engines");
    // The atlas can be two epochs back, so the page names its epoch.
    expect(atlasHtml(await loadAtlas(fake({ [at("e2")]: JSON.stringify(ATLAS) }), ["e4", "e3", "e2"]))).toContain("This atlas is of the older epoch <code>e2</code>.");
    expect(atlasHtml(await loadAtlas(fake({ [at("e2")]: JSON.stringify(ATLAS) }), ["e3", "e2"]))).toContain("The newest epoch <code>e3</code> has no atlas yet.");
    expect(atlasHtml(await loadAtlas(fake({}), ["e3", "e2"]))).toContain("No atlas yet");
  });

  it("shows a failure for an HTTP error, bad JSON, a lost connection and a proof that does not hold", async () => {
    const older = { [at("e2")]: JSON.stringify(ATLAS) };
    expect(await loadAtlas(fake({ ...older, [at("e3")]: 500 }), ["e3", "e2"])).toEqual({ kind: "failed", message: "atlas.json gave HTTP 500" });
    expect(await loadAtlas(fake({ ...older, [at("e3")]: "{" }), ["e3", "e2"])).toEqual({ kind: "failed", message: "atlas.json is not valid JSON" });
    expect(await loadAtlas(async () => Promise.reject(new Error("offline")), ["e3"])).toEqual({ kind: "failed", message: "offline" });
    const bad = { ...ATLAS, regions: [region("all", "all", { solved: { kind: "bound", measure: "sweep.score", best: 0.2, bound: 0.9, within: 0.005 } })] };
    expect((await loadAtlas(fake({ [at("e3")]: JSON.stringify(bad) }), ["e3"])).kind).toBe("failed");
  });
});

describe("the solved regions", () => {
  it("gives the solved share, and the longest lead of an open region", () => {
    const note = solvedNote(ATLAS);
    expect(note).toContain("1 of 4 regions are solved. They cover 50% of the specs.");
    expect(note).toContain("The longest lead of an open region is 7 days: all inputs. The rule needs 28 days.");
  });

  it("counts the lead from the first read of the newest leader, and a long gap ends it", () => {
    expect(leadOf(ATLAS.regions[2]!, 7)).toEqual({ since: "2026-12-14", days: 7 });
    expect(leadOf({ reads: reads("a", "2026-11-01", "2026-12-14", "2026-12-21") }, 7)).toEqual({ since: "2026-12-14", days: 7 });
    expect(leadOf({ reads: [] }, 7)).toBeUndefined();
  });

  it("puts the solved region first with its proof, and names the regions with too few specs", () => {
    const html = regionTable(ATLAS);
    expect(html.indexOf("count = 10")).toBeLessThan(html.indexOf("count = 50"));
    expect(html).toContain('<span class="badge good">solved</span> within 0.005 of the bound');
    expect(html.match(/<td>open<\/td>/g)).toHaveLength(2);
    expect(html).toContain("ports = top (3)");
    expect(html).toContain("tabu &lt;a&gt;");
  });
});

describe("the charts and the tables", () => {
  it("draws the changes with an interval that does not hold 0 only", () => {
    const svg = stepChart(ATLAS, 520);
    expect(svg).toContain("shelf to tabu");
    expect(svg).not.toContain("corners to search");
    expect(sensitivityChart(ATLAS, 520)).toContain("router");
  });

  it("gives the theory with its basis, and a link only for an https address", () => {
    const html = strategyTable(ATLAS);
    expect(html).toContain('<a href="https://doi.org/10.1/x">Tabu &lt;search&gt;</a>');
    expect(html).not.toContain("javascript:");
    expect(html).toContain("2 OPT <span class=\"ci\">(method, not proven for this code)</span>");
    expect(html).toContain("not known");
  });

  it("gives the response of a strategy next to the leader of each region", () => {
    expect(responseRows(ATLAS, ATLAS.strategies[1]!)).toContain('<td>count = 10</td><td class="num">0.500</td><td class="num">0.600</td><td class="num">-0.100</td>');
  });
});
