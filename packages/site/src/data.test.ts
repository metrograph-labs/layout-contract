import { checkSpace, spaceSize, type StrategySpace } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import { ENGINE_SPACES } from "./engine-spaces.ts";
import { checkDataFile, checkJoint, checkNews, checkSpaceFile, lastMeasured, latestFull, latestJoint, type JointData, type SpaceFile } from "./data.ts";
import { methodNote } from "./joint.ts";
import { HEADLINE, jointData } from "./joint-data.ts";

const raw = import.meta.glob<string>("../data/**/*.json", { eager: true, query: "?raw", import: "default" });
/** The files that no page imports. Each one has its own check, in `response-data.test.ts`, `your-objective.test.ts` and `staleness-data.test.ts`. */
const LOADED = ["response/", "vectors/", "staleness.json"];
const files = Object.entries(raw)
  .map(([path, text]) => [path.replace(/^\.\.\/data\//, ""), text] as const)
  .filter(([path]) => !LOADED.some((folder) => path.startsWith(folder)));
const joints = files.filter(([p]) => p.startsWith("joint/")).map(([, t]) => JSON.parse(t) as JointData);

describe("the data files", () => {
  it("has a joint result, a space and the news", () => {
    expect(joints.length).toBeGreaterThan(0);
    expect(files.some(([p]) => p.startsWith("examples/") || p.startsWith("spaces/"))).toBe(true);
    expect(files.some(([p]) => p === "news.json")).toBe(true);
  });

  it.each(files)("data/%s passes its check", (path, text) => {
    expect(checkDataFile(path, text)).toEqual([]);
  });

  it("keeps each joint file under 200 KB in the bundle", () => {
    // The page imports each joint file, and the bundle holds the JSON with no white space. So the limit reads that size, not the size of the file on disk.
    for (const [path, text] of files) if (path.startsWith("joint/")) expect(JSON.stringify(JSON.parse(text)).length, path).toBeLessThan(200 * 1024);
  });

  it("gives each space to checkSpace with no break", () => {
    for (const [path, text] of files) {
      if (!path.startsWith("examples/") && !path.startsWith("spaces/")) continue;
      const space = (JSON.parse(text) as SpaceFile).space as StrategySpace;
      expect(checkSpace(space), path).toEqual([]);
      expect(spaceSize(space, { levels: 3 }).base > 0n).toBe(true);
    }
  });

  it("gives the best pair of the headline as the first router and the first packer", () => {
    for (const d of joints) {
      const pair = d.headline.cell.best.pair;
      expect(d.headline.ranking[0]?.group).toBe(pair);
      expect(d.headline.byRouter[0]?.pair).toBe(pair);
      expect(d.headline.byPacker[0]?.pair).toBe(pair);
      expect(d.cells.some((c) => c.rule === HEADLINE.rule && c.cap === HEADLINE.cap)).toBe(true);
    }
  });
});

describe("the spaces of the engines", () => {
  it.each(ENGINE_SPACES.map((engine) => [engine.file, engine] as const))("data/%s holds the space that the engine publishes", (file, engine) => {
    const text = files.find(([path]) => path === file)?.[1];
    expect(text, "Write the file with the script data:spaces.").toBeDefined();
    const data = JSON.parse(text!) as SpaceFile;
    expect(data.example, file).toBeUndefined();
    expect(data.space, "Write the file again with the script data:spaces.").toEqual(JSON.parse(JSON.stringify(engine.space)));
  });
});

describe("the checks", () => {
  const good = JSON.parse(files.find(([p]) => p.startsWith("joint/"))![1]) as Record<string, unknown>;

  it("refuses a file that is not JSON", () => {
    expect(checkDataFile("news.json", "{ not json")[0]).toMatch(/not valid JSON/);
  });

  it("refuses a joint file with a missing field or a wrong name", () => {
    const { headline: _headline, ...rest } = good;
    expect(checkJoint(rest).some((p) => p.includes("joint.headline"))).toBe(true);
    expect(checkJoint({ ...good, date: "28 October" }).some((p) => p.includes("joint.date"))).toBe(true);
    expect(checkDataFile("joint/1.json", JSON.stringify(good)).some((p) => p.includes("file name"))).toBe(true);
  });

  it("refuses a joint file with no row of a router whose id has the pair separator", () => {
    const run = joints.find((d) => d.stress.byRouter.some((r) => r.id === "corridors+stretch"))!;
    expect(run).toBeDefined();
    const byRouter = run.stress.byRouter.filter((r) => r.id !== "corridors+stretch");
    expect(checkJoint({ ...run, stress: { ...run.stress, byRouter } })).toEqual(["joint.stress.byRouter has no row of corridors+stretch"]);
    expect(checkJoint({ ...run, stress: { ...run.stress, byRouter: [...run.stress.byRouter, { ...byRouter[0]!, id: "x+stretch" }] } })).toEqual(["joint.stress.byRouter has a row of x+stretch, and no pair of the ranking has it"]);
  });

  it("refuses news out of order and a bad PR number", () => {
    const item = { date: "2026-10-01", item: "L1", title: "t", summary: "s", prs: [1] };
    expect(checkNews({ schema: "site-news/1", items: [item, { ...item, date: "2026-10-02" }] }).length).toBe(1);
    expect(checkNews({ schema: "site-news/1", items: [{ ...item, prs: [0] }] }).length).toBe(1);
  });

  it("refuses a version typed in a news item, because the release page has the versions", () => {
    const item = { date: "2026-10-01", item: "L1", title: "t", summary: "s", prs: [1] };
    expect(checkNews({ schema: "site-news/1", items: [item] })).toEqual([]);
    expect(checkNews({ schema: "site-news/1", items: [{ ...item, release: "0.2.12" }] }).join()).toMatch(/typed version/);
    expect(checkNews({ schema: "site-news/1", items: [{ ...item, title: "highways 0.8.1 in the bench" }] }).join()).toMatch(/title has a typed version/);
    expect(checkNews({ schema: "site-news/1", items: [{ ...item, summary: "Version 0.2.11 adds this." }] }).join()).toMatch(/summary has a typed version/);
  });

  it("refuses a space file without a space", () => {
    expect(checkSpaceFile({ schema: "site-space/1", source: "x", date: "2026-10-28" })).toEqual(["space file.space is not an object"]);
  });

  it("refuses an unknown data path", () => {
    expect(checkDataFile("other/x.json", "{}")).toEqual(["the path other/x.json is not a known data file"]);
  });
});

describe("jointData", () => {
  const cell = (rule: string, cap: number, misses: number) => ({
    rule,
    cap,
    best: { pair: "a+r1", members: ["a+r1"], misses, score: 0.5 },
    oracle: { score: 0.7, gain: { mean: 0.2, lo: 0.1, hi: 0.3, open: false, n: 3 }, wins: 2 },
    portfolios: [{ k: 3, share: { mean: 0.8, lo: 0.7, hi: 0.9, open: false, n: 3 } }],
    ranking: [
      { rank: 1, group: "a+r1", members: ["a+r1"], misses, score: 0.5 },
      { rank: 2, group: "b+r1", members: ["b+r1", "b+r2"], misses: misses + 1, score: 0.123456 },
    ],
    baselines: [],
    compare: [],
  });
  const report = { inputs: 3, records: 12, pairs: 4, cells: [cell("all", 1.25, 1)], stress: { inputs: 2, cells: [cell("all", 1.25, 2)] }, predictions: [] };
  const facts = { run: "7", date: "2026-10-28", item: "L0", corpus: "c", versions: { packing: "1.0.0" } };

  it("makes a file that passes checkJoint, with the best pair of each part", () => {
    const d = jointData(report, facts);
    expect(checkJoint(d)).toEqual([]);
    expect(d.headline.byRouter.map((b) => [b.id, b.misses])).toEqual([
      ["r1", 1],
      ["r2", 2],
    ]);
    expect(d.headline.byPacker.map((b) => b.id)).toEqual(["a", "b"]);
    expect(d.headline.ranking[1]?.score).toBe(0.1235);
    expect(d.stress.inputs).toBe(2);
  });

  it("names each bad part of a portfolio of a baseline, because the card of the baseline reads it", () => {
    const d = jointData(report, facts);
    const gain = { mean: 0.1, lo: 0, hi: 0.2, open: false, n: 3 };
    const baseline = (portfolios: unknown) => ({ pair: "a+r1", misses: 1, score: 0.5, bestGain: gain, oracleGain: gain, portfolios });
    const problems = (portfolios: unknown) => checkJoint({ ...d, headline: { ...d.headline, baselines: [baseline(portfolios)] } });
    expect(problems([{ k: 3, misses: 1, gain }])).toEqual([]);
    expect(problems([{ k: 3, misses: 1 }])).toEqual([expect.stringContaining("baselines[0].portfolios[0].gain is not an interval")]);
    expect(problems([{ k: 3, gain }])).toEqual([expect.stringContaining("baselines[0].portfolios[0].misses is not a number")]);
    expect(problems([null])).toEqual([expect.stringContaining("baselines[0].portfolios[0] is not an object")]);
    expect(problems("x")).toEqual([expect.stringContaining("baselines[0].portfolios is not an array")]);
  });

  it("keeps a prediction with no read apart from a prediction that missed", () => {
    const predictions = [{ id: "P2", held: false, detail: "x" }, { id: "P3", held: false, noRead: true, detail: "y" }];
    const d = jointData({ ...report, predictions }, facts);
    expect(checkJoint(d)).toEqual([]);
    expect(d.predictions).toEqual(predictions);
  });

  it("throws when the report has no headline cell", () => {
    expect(() => jointData({ ...report, cells: [cell("collection", 1.5, 1)] }, facts)).toThrow(/no cell/);
  });

  it("picks the latest result by date, and then by run", () => {
    const a = jointData(report, facts);
    const b = { ...a, run: "10" };
    const c = { ...a, run: "99", date: "2026-10-01" };
    expect(latestJoint([a, b, c])?.run).toBe("10");
  });

  it("gives a newer cover run first, and keeps an older cover run behind a newer default run", () => {
    const a = jointData(report, facts);
    const cover = jointData(report, { ...facts, run: "99", date: "2027-01-01", cover: true });
    expect(cover.cover).toBe(true);
    expect(a.cover).toBeUndefined();
    expect(checkJoint(cover)).toEqual([]);
    expect(checkJoint({ ...cover, cover: "yes" })).toContain("joint.cover is not a boolean");
    expect(latestJoint([a, cover])?.run).toBe("99");
    expect(latestJoint([cover])?.run).toBe("99");
    expect(latestJoint([{ ...cover, date: "2020-01-01" }, a])?.run).toBe(a.run);
  });

  it("marks a short run, and refuses a short run that is also a cover run (L132)", () => {
    const short = jointData(report, { ...facts, run: "98", date: "2027-01-02", short: true });
    expect(short.short).toBe(true);
    expect(jointData(report, facts).short).toBeUndefined();
    expect(checkJoint(short)).toEqual([]);
    expect(checkJoint({ ...short, short: "yes" })).toContain("joint.short is not a boolean");
    expect(checkJoint({ ...short, cover: true })).toContain("joint.cover and joint.short are both true, but a short run is not a cover run");
  });

  it("gives the newest run that measured each of its records, not a short run or a carry", () => {
    const full = jointData(report, facts);
    const short = jointData(report, { ...facts, run: "98", date: "2027-01-02", short: true });
    const carried = jointData(report, { ...facts, run: "99", date: "2027-01-03", carry: { run: full.run, date: full.date, kept: 10 } });
    expect(lastMeasured([carried, short, full])).toBe(full);
    expect(latestFull([carried, short, full])).toBe(carried);
    expect(lastMeasured([carried, short])).toBeUndefined();
  });

  it("keeps the counts of the check same twice, and refuses bad counts (L117)", () => {
    const sameTwice = { twice: 9, differ: 1, oneRun: 2, skipped: 3, unstated: 0, differs: [{ strategy: "a+r1", input: "i" }] };
    const d = jointData({ ...report, sameTwice }, facts);
    expect(d.sameTwice).toEqual({ twice: 9, differ: 1, oneRun: 2 });
    expect(checkJoint(d)).toEqual([]);
    expect(jointData(report, facts).sameTwice).toBeUndefined();
    expect(checkJoint({ ...d, sameTwice: "yes" })).toContain("joint.sameTwice is not an object");
    expect(checkJoint({ ...d, sameTwice: { twice: 9, differ: -1 } })).toEqual(["joint.sameTwice.differ is not a count", "joint.sameTwice.oneRun is not a count"]);
  });

  it("states the method of the timed runs in the text of the page (L117)", () => {
    const note = (sameTwice?: object): string => methodNote(jointData({ ...report, ...(sameTwice === undefined ? {} : { sameTwice }) }, facts));
    expect(note()).toContain("does not hold the counts");
    const each = note({ twice: 1200, differ: 0, oneRun: 0 });
    expect(each).toContain("1,200 layouts have two timed runs, and the two runs gave the same output each time.");
    expect(each).not.toContain("one timed run");
    expect(note({ twice: 9, differ: 0, oneRun: 1 })).toContain("1 slow layout has one timed run. Such a layout makes no claim about a second run");
    const differ = note({ twice: 9, differ: 2, oneRun: 0 });
    expect(differ).toContain("11 layouts have two timed runs, and 2 of them gave a different output in the second run.");
    expect(differ).toContain('class="note"');
  });

  it("keeps the facts of a carry, and refuses bad facts (L147)", () => {
    const carry = { run: "42428038369", date: "2026-10-27", kept: 10 };
    const code = { from: "8a5e2d3", to: "1c41dda", audit: 340, upper: 0.0111 };
    const carried = jointData(report, { ...facts, carry: { ...carry, code } });
    expect(carried.carry).toEqual({ ...carry, code });
    expect(jointData(report, facts).carry).toBeUndefined();
    expect(checkJoint(carried)).toEqual([]);
    expect(checkJoint({ ...carried, carry: carry })).toEqual([]);
    expect(checkJoint({ ...carried, carry: "yes" })).toContain("joint.carry is not an object");
    expect(checkJoint({ ...carried, carry: { ...carry, run: "r1" } })).toContain("joint.carry.run is not the id of a CI run");
    expect(checkJoint({ ...carried, carry: { ...carry, kept: 1.5 } })).toContain("joint.carry.kept is not a count");
    expect(checkJoint({ ...carried, carry: { ...carry, date: "2026-10-29" } })).toContain("joint.carry.date is after the date of the run");
    const bad = (c: object) => checkJoint({ ...carried, carry: { ...carry, code: { ...code, ...c } } });
    expect(bad({ from: "main" })).toContain("joint.carry.code.from is not a commit");
    expect(bad({ to: "8a5e2d3" })).toContain("joint.carry.code.from and joint.carry.code.to are the same commit");
    expect(bad({ audit: 0 })).toContain("joint.carry.code.audit is not a count above 0");
    expect(bad({ upper: 0 })).toContain("joint.carry.code.upper is not above 0 and not above 1");
    expect(bad({ upper: 1.2 })).toContain("joint.carry.code.upper is not above 0 and not above 1");
  });
});
