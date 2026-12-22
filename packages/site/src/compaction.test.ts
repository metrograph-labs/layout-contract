import manifestText from "../../joint/corpus/joint-v2/corpus.json?raw";
import { describe, expect, it } from "vitest";
import { buildCatalog } from "./build-catalog.ts";
import { beforeHtml, checkCompaction, compactionHtml, compactionText, spreadSvg, type CompactionData } from "./compaction.ts";
import { checkDataFile } from "./data.ts";
import { refOf } from "./inputs.ts";
import { operate } from "./jobs.ts";
import type { RunJob, WorkerMessage } from "./protocol.ts";

const catalog = buildCatalog(manifestText, { packing: "test", highways: "test", contract: "test" });
const data = Object.values(import.meta.glob<CompactionData>("../data/joint-compact.json", { eager: true, import: "default" }))[0]!;

/** This function gives the pair messages of a job. */
function pairsOf(job: Omit<RunJob, "type" | "job">): Extract<WorkerMessage, { type: "pair" }>[] {
  const all: WorkerMessage[] = [];
  operate({ type: "run", job: 1, ...job }, (m) => all.push(m));
  return all.flatMap((m) => (m.type === "pair" ? [m] : []));
}

describe("the section of the compaction", () => {
  it("has a good data file, and the build refuses a bad one", () => {
    expect(checkCompaction(data)).toEqual([]);
    const first = data.pairs[0]!;
    const withPair = (pair: object): string => JSON.stringify({ ...data, pairs: [{ ...first, ...pair }] });
    expect(checkDataFile("joint-compact.json", withPair({ moved: first.inputs + 1 }))).toEqual(["pairs[0] counts more inputs than it has"]);
    expect(checkDataFile("joint-compact.json", withPair({ area: { ...first.area, least: 2 } }))).toEqual(["pairs[0] is not a pair of the compaction"]);
    expect(checkDataFile("joint-compact.json", withPair({ shaped: { inputs: 1 } }))).toEqual(["shaped of pairs[0] is not good"]);
    expect(checkCompaction({ ...data, schema: "joint-compact/2", versions: [], inputs: -1, pairs: [] })).toHaveLength(4);
    expect(checkCompaction(null)).toHaveLength(1);
  });

  it("shows the pair with the smallest area first, and links to its picture in the playground", () => {
    const html = compactionHtml(data);
    const best = [...data.pairs].sort((a, b) => a.area.median - b.area.median)[0]!;
    expect(html.indexOf(`<td><code>${best.pair}</code>`)).toBe(html.indexOf("<td><code>"));
    expect(html).toContain(`playground.html#pair=${encodeURIComponent(best.pair)}&amp;compact=1`);
    // The playground opens the link only when the pair is a named point of its joint space.
    expect(Object.keys(catalog.joint.named ?? {})).toContain(best.pair);
    expect(html).toContain("no crossing changed");
    expect(compactionHtml({ ...data, pairs: [{ ...best, crossed: 1 }] })).not.toContain("no crossing changed");
    expect(compactionHtml({ ...data, pairs: [{ ...best, pair: "<b>+x" }] })).not.toContain("<b>");
  });

  it("draws a spread inside its axis", () => {
    const svg = spreadSvg({ least: 0.5, low: 0.7, median: 0.8, high: 0.9, most: 1 }, 0.5);
    expect(svg).toContain('x="0.0%" y="6" width="100.0%"');
    expect(svg).toContain('x="40.0%" y="3" width="40.0%"');
    expect(svg).toContain('x1="60.0%"');
  });
});

describe("the compaction of the playground", () => {
  const input = refOf(catalog, { kind: "preset", id: "quick" })!;
  const packs = catalog.benchPacks.filter((p) => p.id === "maxrects-cp");
  const routers = [{ id: "portfolio", router: "portfolio", options: {} }];
  const lane = { option: "max", params: {} };

  it("gives the layout before and after, with a smaller area", () => {
    const [plain] = pairsOf({ input, packs, routers, lane });
    expect(plain!.before).toBeUndefined();
    const [m] = pairsOf({ input, packs, routers, lane, compact: true });
    expect(m!.view.pair).toBe(`compact.${plain!.view.pair}`);
    expect(m!.before!.view).toMatchObject({ pair: plain!.view.pair, boxes: plain!.view.boxes, routes: plain!.view.routes, pack: "maxrects-cp", router: "portfolio" });
    expect([m!.view.pack, m!.view.router]).toEqual(["maxrects-cp", "portfolio"]);
    expect(m!.record.measures["pack.area"]!).toBeLessThan(m!.before!.measures["pack.area"]!);
    const words = compactionText(m!.before!.measures, m!.record.measures);
    expect(words).toMatch(/^\d+ boxes moved\. The layout has \d+\.\d% less area\./);
    const html = beforeHtml(m!.before!.view, m!.view, words);
    expect(html).toContain(words);
    expect(html).toContain("<svg");
  });

  it("tells when no box moved and when the pass kept the old layout", () => {
    expect(compactionText({}, { "compact.moved": 0 })).toMatch(/no box moved/);
    expect(compactionText({}, { "compact.refused": 1, "compact.moved": 0 })).toMatch(/keeps its layout/);
    expect(compactionText({ "pack.area": 100, "joint.route.length": 50 }, { "compact.moved": 1, "pack.area": 90, "joint.route.length": 51 })).toBe("1 box moved. The layout has 10.0% less area. The routes have 2.0% more length.");
  });
});
