import { readdirSync, readFileSync } from "node:fs";
import { spaceSize, STRATEGY_SPACE_SCHEMA, type StrategySpace } from "@mark1russell7/layout-contract";
import { siteKpi } from "@mark1russell7/site-pages/vite";
import { describe, expect, it } from "vitest";
import { latestFull, shownAge, shownRuns, type JointData } from "./data.ts";
import { report } from "../test/response-report.ts";
import { responseFile } from "./response-data.ts";
import { COUNT_SOURCES_SCHEMA, countOverRuns, countSources, coverageRun, coverageRuns, enginesCurrent, enginesOnNpm, explorerMeasure, failedReadStops, type KpiCatalog, type NpmRead, packersMeasured, routersOnCompare, siteKpiInput, SPACE_LEVELS, type SpaceFile, spaceConfigMeasures, START_MEASURE_FROM, startRead, TARGET_DATES } from "./kpi.ts";

/** A run of the fixture. Its id comes from its date, and its rankings have one group for each pair of a packer and a router. */
const run = (date: string, pairs: number, versions: Record<string, string>, packers: readonly string[] = ["shelf", "rows"], routers: readonly string[] = ["corners", "trunks"]): JointData => {
  const ranking = packers.flatMap((p) => routers.map((r) => ({ members: [`${p}+${r}`] })));
  return { run: date.replaceAll("-", ""), date, pairs, versions, headline: { ranking }, stress: { ranking, byPacker: packers.map((id) => ({ id })), byRouter: routers.map((id) => ({ id })) } } as unknown as JointData;
};

/** A short run of the fixture: it has the flag `short` (L132). */
const shortOf = (data: JointData): JointData => ({ ...data, short: true });

/** A cover run of the fixture: it has the flag `cover`. */
const coverOf = (data: JointData): JointData => ({ ...data, cover: true });

const catalog: KpiCatalog = { about: { packing: { shelf: "a", rows: "b", anneal: "c", skyline: "d" }, highways: {} } };

/** The router and highway entries of a registry of `highways`. */
const keyed = ["corners", "trunks", "steiner"];

const commitAt = "2026-11-04T12:00:00Z";

const npm: NpmRead = {
  at: "2026-11-05T05:40:00Z",
  engines: [
    { engine: "highways", used: "0.14.0", latest: "0.14.0", behind: 0, minors: 0 },
    { engine: "packing", used: "0.7.0", latest: "0.8.0", behind: 2, minors: 1 },
  ],
};

const entries = [
  { id: "shelf", strategy: "shelf" },
  { id: "shelf-next", strategy: "shelf" },
  { id: "rows", strategy: "rows" },
  { id: "anneal-maxrects-bl-k16", strategy: "anneal" },
  { id: "gone", strategy: "gone" },
];

describe("enginesOnNpm", () => {
  const times = ["0.6.0", "0.7.0", "0.7.1", "0.10.0", "0.11.0-rc.1"].map((version) => ({ name: "@mark1russell7/packing", version }));

  it("takes the newest stable version in version order, not in text order", () => {
    expect(enginesOnNpm({ packing: "0.7.0" }, times)).toEqual([{ engine: "packing", used: "0.7.0", latest: "0.10.0", behind: 2, minors: 3 }]);
  });

  it("gives no releases behind for the newest version", () => {
    expect(enginesOnNpm({ packing: "0.10.0" }, times)[0]?.behind).toBe(0);
  });

  it("does not read the versions of another package", () => {
    expect(() => enginesOnNpm({ highways: "0.14.0" }, times)).toThrow("npm has no stable version of @mark1russell7/highways");
  });
});

describe("startRead and the measure engines-current-at-start", () => {
  const at = "2026-11-22T06:10:50Z";
  const version = (name: string, v: string, date: string) => ({ name: `@mark1russell7/${name}`, version: v, date });
  const times = [
    version("packing", "0.18.0", "2026-11-15T00:00:00Z"),
    version("packing", "0.19.0", "2026-11-20T00:00:00Z"),
    version("packing", "0.20.0-rc.1", "2026-11-21T00:00:00Z"),
    version("packing", "0.22.0", "2026-11-23T00:00:00Z"),
    version("highways", "0.19.3", "2026-11-21T00:00:00Z"),
  ];
  const versions = { packing: "0.19.0", highways: "0.19.3" };
  const measureOf = (start: ReturnType<typeof startRead>) => siteKpiInput([run("2026-11-22", 130, {})], catalog, { ...npm, ...(start === undefined ? {} : { start }) }, entries, commitAt, keyed)?.measures.find((m) => m.id === "engines-current-at-start");

  it("reads npm at the start of the run, so a release after the start does not change the count", () => {
    const start = startRead({ at, versions }, times);
    expect(start).toEqual({ at, engines: [{ engine: "packing", used: "0.19.0", latest: "0.19.0" }, { engine: "highways", used: "0.19.3", latest: "0.19.3" }], within: 2 });
    expect(measureOf(start)).toMatchObject({ id: "engines-current-at-start", value: 2, unit: "engines", at });
  });

  it("counts an engine at 1 minor version behind, and does not count one at 2", () => {
    expect(startRead({ at, versions: { ...versions, packing: "0.18.0" } }, times)?.within).toBe(2);
    expect(startRead({ at, versions: { ...versions, packing: "0.17.3" } }, times)?.within).toBe(1);
  });

  it("gives no value for a run that started before the measure, and no value that takes its place", () => {
    const before = new Date(Date.parse(START_MEASURE_FROM) - 1000).toISOString();
    expect(startRead({ at: before, versions: { packing: "0.18.0" } }, times)).toBeUndefined();
    expect(startRead({ at: START_MEASURE_FROM, versions: { packing: "0.18.0" } }, times)?.within).toBe(1);
    expect(measureOf(undefined)).toBeUndefined();
  });

  it("gives no value when npm had no version of an engine at the start", () => {
    expect(startRead({ at: "2026-11-20T12:00:00Z", versions }, times)).toBeUndefined();
  });
});

describe("failedReadStops", () => {
  const withRead = JSON.stringify({ measures: [{ id: "pairs-in-run" }, { id: "engines-current" }] });
  const withNoRead = JSON.stringify({ measures: [{ id: "pairs-in-run" }] });

  it("stops a scheduled build when the last deploy also has no read of npm", () => {
    expect(failedReadStops("schedule", withNoRead)).toBe(true);
  });

  it("passes the first failed read in a row", () => {
    expect(failedReadStops("schedule", withRead)).toBe(false);
  });

  it("passes a build that no schedule started", () => {
    expect(failedReadStops("push", withNoRead)).toBe(false);
    expect(failedReadStops(undefined, withNoRead)).toBe(false);
  });

  it("passes when the last file tells nothing", () => {
    expect(failedReadStops("schedule", undefined)).toBe(false);
    expect(failedReadStops("schedule", "<html>")).toBe(false);
    expect(failedReadStops("schedule", "{}")).toBe(false);
  });
});

describe("enginesCurrent", () => {
  it("counts only the engines with the newest version on npm", () => {
    expect(enginesCurrent(npm.engines)).toBe(1);
  });

  it("does not count a run on a prerelease as the newest stable version", () => {
    expect(enginesCurrent([{ engine: "packing", used: "0.9.0-rc.1", latest: "0.8.0", behind: 0, minors: 0 }])).toBe(0);
  });
});

describe("packersMeasured", () => {
  it("counts a strategy one time, for each of its entries", () => {
    expect(packersMeasured(run("2026-10-28", 130, {}, ["shelf", "shelf-next", "rows"]), catalog, entries)).toBe(2);
  });

  it("counts a strategy from an entry that has other options", () => {
    expect(packersMeasured(run("2026-10-28", 130, {}, ["anneal-maxrects-bl-k16"]), catalog, entries)).toBe(1);
  });

  it("does not count a strategy with no result in the run", () => {
    expect(packersMeasured(run("2026-10-28", 130, {}, []), catalog, entries)).toBe(0);
  });

  it("does not count a strategy that is not in the catalog", () => {
    expect(packersMeasured(run("2026-10-28", 130, {}, ["gone"]), catalog, entries)).toBe(0);
  });
});

describe("siteKpiInput", () => {
  it("gives no input without a run, because the time of the data is not known", () => {
    expect(siteKpiInput([], catalog, npm, entries, commitAt, keyed)).toBeUndefined();
  });

  it("takes the time of the data from the latest run, not from the build", () => {
    const input = siteKpiInput([run("2026-10-20", 90, {}), run("2026-10-28", 130, {})], catalog, npm, entries, commitAt, keyed);
    expect(input?.at).toBe("2026-10-28T00:00:00Z");
    expect(input?.measures.find((m) => m.id === "pairs-in-run")?.value).toBe(130);
  });

  it("gives each measure the time of its own data, so an old run does not age the measures of the build", () => {
    const input = siteKpiInput([run("2026-10-28", 130, {})], catalog, npm, entries, commitAt, keyed);
    expect(Object.fromEntries(input?.measures.map((m) => [m.id, m.at]) ?? [])).toEqual({
      "pairs-in-run": "2026-10-28T00:00:00Z",
      "pairs-shown": "2026-10-28T00:00:00Z",
      "packers-measured": "2026-10-28T00:00:00Z",
      "packers-without-result": commitAt,
      "routers-on-compare": "2026-10-28T00:00:00Z",
      "routers-keyed": commitAt,
      "pairs-covered": "2026-10-28T00:00:00Z",
      "pairs-keyed": commitAt,
      "engines-current": npm.at,
      "engine-releases-behind-highways": npm.at,
      "engine-releases-behind-packing": npm.at,
    });
  });

  it("counts the releases behind for each engine", () => {
    const input = siteKpiInput([run("2026-10-28", 130, {})], catalog, npm, entries, commitAt, keyed);
    expect(input?.measures.find((m) => m.id === "engines-current")?.value).toBe(1);
    expect(input?.measures.find((m) => m.id === "engine-releases-behind-packing")?.value).toBe(2);
  });

  it("leaves out each measure that reads npm when the read failed", () => {
    const input = siteKpiInput([run("2026-10-28", 130, {})], catalog, undefined, entries, commitAt, keyed);
    expect(input?.measures.map((m) => m.id)).toEqual(["pairs-in-run", "pairs-shown", "packers-measured", "packers-without-result", "routers-on-compare", "routers-keyed", "pairs-covered", "pairs-keyed"]);
  });

  it("gives coverage-shown 1 only when the page shows a week view, with the date of the latest night (L52)", () => {
    const measure = (shown: boolean) => siteKpiInput([run("2026-10-28", 130, {})], catalog, undefined, entries, commitAt, keyed, { shown, night: "2026-11-10" })?.measures.find((m) => m.id === "coverage-shown");
    expect(measure(true)).toMatchObject({ id: "coverage-shown", value: 1, at: "2026-11-10T00:00:00Z" });
    expect(measure(false)).toMatchObject({ value: 0 });
    expect(siteKpiInput([run("2026-10-28", 130, {})], catalog, undefined, entries, commitAt, keyed)?.measures.some((m) => m.id === "coverage-shown")).toBe(false);
  });

  it("takes the age from the newest run, and the coverage from the newest cover run with its own date", () => {
    const cover = coverOf(run("2026-11-04", 650, {}, ["shelf", "rows", "anneal-maxrects-bl-k16"], ["corners", "trunks", "steiner"]));
    const input = siteKpiInput([cover, run("2026-11-10", 130, {}, ["shelf"], ["corners"])], catalog, npm, entries, commitAt, keyed);
    expect(input?.at).toBe("2026-11-10T00:00:00Z");
    expect(Object.fromEntries(input?.measures.filter((m) => !m.id.startsWith("engine")).map((m) => [m.id, [m.value, m.at]]) ?? [])).toEqual({
      "pairs-in-run": [650, "2026-11-04T00:00:00Z"],
      "pairs-shown": [1, "2026-11-10T00:00:00Z"],
      "packers-measured": [3, "2026-11-04T00:00:00Z"],
      "packers-without-result": [1, commitAt],
      "routers-on-compare": [3, "2026-11-04T00:00:00Z"],
      "routers-keyed": [3, commitAt],
      "pairs-covered": [9, "2026-11-04T00:00:00Z"],
      "pairs-keyed": [12, commitAt],
    });
  });

  it("counts each strategy of the registry with no result, and a short run on another corpus closes the gap", () => {
    const withSkyline = [...entries, { id: "skyline", strategy: "skyline" }];
    const gap = (files: readonly JointData[]) => siteKpiInput(files, catalog, npm, withSkyline, commitAt, keyed)?.measures.find((m) => m.id === "packers-without-result");
    const now = { packing: "0.10.2", highways: "0.15.0" };
    const cover = coverOf(run("2026-11-07", 650, now, ["shelf", "rows"]));
    const pairs = (versions: Record<string, string>) => ({ ...shortOf(run("2026-11-08", 6, versions, ["anneal-maxrects-bl-k16", "skyline"])), corpus: "joint-v3" });
    expect(gap([cover])).toEqual({ id: "packers-without-result", value: 2, unit: "packers", at: commitAt, targets: [{ value: 0, by: TARGET_DATES.packers }] });
    expect(gap([cover, pairs(now)])?.value).toBe(0);
    expect(gap([cover, pairs({ ...now, packing: "0.9.0" })])?.value).toBe(2);
  });

  it("counts only the strategies of the runs at the engines of the latest run", () => {
    const old = { packing: "0.7.0", highways: "0.14.0" };
    const now = { packing: "0.10.2", highways: "0.15.0" };
    const input = siteKpiInput([run("2026-10-20", 90, old, ["shelf", "rows", "skyline"], ["corners", "trunks", "steiner"]), run("2026-10-28", 130, now, ["shelf"], ["corners"])], catalog, npm, entries, commitAt, keyed);
    expect(input?.measures.find((m) => m.id === "packers-measured")?.value).toBe(1);
    expect(input?.measures.find((m) => m.id === "routers-on-compare")?.value).toBe(1);
    expect(input?.measures.find((m) => m.id === "routers-keyed")?.value).toBe(3);
  });
});

describe("the measures pairs-covered and pairs-keyed", () => {
  const now = { packing: "0.10.2", highways: "0.15.0" };
  const covered = (files: readonly JointData[]) => siteKpiInput(files, catalog, npm, entries, commitAt, keyed)?.measures.find((m) => m.id === "pairs-covered")?.value;

  it("counts a pair of a strategy one time, also with two entries of the strategy", () => {
    expect(covered([coverOf(run("2026-11-07", 4, now, ["shelf", "shelf-next"], ["corners", "trunks"]))])).toBe(2);
  });

  it("counts no pair of a router outside the registry, and no pair of a strategy that is not in the catalog", () => {
    expect(covered([coverOf(run("2026-11-07", 6, now, ["shelf", "gone"], ["corners", "portfolio", "shared-p2"]))])).toBe(1);
  });

  it("adds the pairs of a short run at the engines of the cover run, and not of other engines", () => {
    const cover = coverOf(run("2026-11-07", 2, now, ["shelf"], ["corners", "trunks"]));
    const added = shortOf(run("2026-11-08", 2, now, ["rows"], ["corners", "steiner"]));
    expect(covered([cover, added])).toBe(4);
    expect(covered([cover, { ...added, versions: { packing: "0.7.0", highways: "0.14.0" } }])).toBe(2);
  });
});

describe("the targets of the measures", () => {
  const start = { at: "2026-11-22T00:00:00Z", engines: [{ engine: "packing", used: "0.8.0", latest: "0.8.0" }], within: 1 };
  const space = (engine: string): SpaceFile => ({ schema: "site-space/1", source: `${engine} 1.0.0`, date: "2026-11-05", space: { schema: STRATEGY_SPACE_SCHEMA, engine, version: "1", stages: [{ name: "path", options: [{ id: "a", params: [] }] }] } });
  const input = (names: readonly string[]) => siteKpiInput([run("2026-11-22", 130, {})], catalog, { ...npm, start }, entries, commitAt, names, { shown: true, night: "2026-11-21" })!;

  it("gives each measure a target or the reason for none, and not the two", () => {
    const measures = [...input(keyed).measures, explorerMeasure(undefined, commitAt), ...spaceConfigMeasures([space("pack"), space("route")])];
    expect(measures).toHaveLength(17);
    expect(measures.filter((m) => (m.targets === undefined) === (m.noTarget === undefined)).map((m) => m.id)).toEqual([]);
    expect(measures.filter((m) => m.targets?.length === 0 || m.noTarget?.trim() === "").map((m) => m.id)).toEqual([]);
  });

  it("stops the build for a measure with no target and no reason", () => {
    const file = input(keyed);
    const all = [...file.measures, explorerMeasure(undefined, commitAt), ...spaceConfigMeasures([space("pack"), space("route")])];
    /** This function runs the plugin of the build on the measures, and gives the names of the files that it writes. */
    const build = (measures: typeof all): string[] => {
      const files: string[] = [];
      const context = { emitFile: ({ fileName }: { readonly fileName: string }) => void files.push(fileName) };
      siteKpi({ ...file, measures }, { GITHUB_SHA: "0".repeat(40) }).generateBundle.call(context as never);
      return files;
    };
    expect(build(all)).toEqual(["kpi.json"]);
    const { targets: _targets, ...bare } = all.find((m) => m.id === "pairs-covered")!;
    expect(() => build(all.map((m) => (m.id === bare.id ? bare : m)))).toThrow(/\(pairs-covered\) has no target/);
  });

  it("puts the target of a share of the registry at the count of the registry", () => {
    const targets = Object.fromEntries(input(keyed).measures.flatMap((m) => (m.targets === undefined ? [] : [[m.id, m.targets.map((t) => t.value)]])));
    expect(targets).toEqual({ "packers-without-result": [0], "routers-on-compare": [3], "pairs-covered": [12], "engines-current": [2], "engines-current-at-start": [1], "coverage-shown": [1] });
  });

  it("puts the first power of ten before each pair, when the catalogs have more pairs", () => {
    const many = Array.from({ length: 300 }, (_, i) => `r${i}`);
    expect(input(many).measures.find((m) => m.id === "pairs-covered")?.targets).toEqual([
      { value: 1000, by: TARGET_DATES.pairsFirst },
      { value: 1200, by: TARGET_DATES.pairsAll },
    ]);
  });
});

describe("explorerMeasure", () => {
  it("is 0 at the time of the build before the first file, and 1 at the date of the run after it", () => {
    expect(explorerMeasure(undefined, commitAt)).toEqual({ id: "explorer-live", value: 0, at: commitAt, targets: [{ value: 1, by: TARGET_DATES.explorer }] });
    const file = responseFile(report(), { run: "12", date: "2026-12-28", versions: { highways: "1.0.0", packing: "2.0.0" } });
    expect(explorerMeasure(file, commitAt)).toMatchObject({ value: 1, at: "2026-12-28T00:00:00Z" });
    expect(explorerMeasure({ ...file, record: {} }, commitAt).value).toBe(0);
  });
});

describe("coverageRuns and countOverRuns", () => {
  const now = { packing: "0.10.2", highways: "0.15.0" };
  const old = { packing: "0.7.0", highways: "0.14.0" };

  it("adds a run of some pairs at the engines of the cover run, with the date of the oldest part", () => {
    const cover = coverOf(run("2026-11-07", 650, now, ["shelf", "rows"], ["corners", "trunks"]));
    const pairs = shortOf(run("2026-11-08", 30, now, ["anneal-maxrects-bl-k16"], ["steiner"]));
    const input = siteKpiInput([cover, pairs], catalog, npm, entries, commitAt, keyed);
    expect(input?.at).toBe("2026-11-07T00:00:00Z");
    expect(Object.fromEntries(input?.measures.filter((m) => /^(pairs|packers|routers-on)/.test(m.id)).map((m) => [m.id, [m.value, m.at]]) ?? [])).toEqual({
      "pairs-in-run": [650, "2026-11-07T00:00:00Z"],
      "pairs-shown": [5, "2026-11-07T00:00:00Z"],
      "packers-measured": [3, "2026-11-07T00:00:00Z"],
      "packers-without-result": [1, commitAt],
      "routers-on-compare": [3, "2026-11-07T00:00:00Z"],
      "pairs-covered": [5, "2026-11-07T00:00:00Z"],
      "pairs-keyed": [12, commitAt],
    });
  });

  it("leaves out a run of other engines, also when it is newer", () => {
    const cover = coverOf(run("2026-11-07", 650, now, ["shelf"]));
    expect(coverageRuns([cover, run("2026-11-01", 130, old, ["rows"]), run("2026-11-09", 130, { ...now, highways: "0.16.0" }, ["anneal-maxrects-bl-k16"])])).toEqual([cover]);
    expect(coverageRuns([])).toEqual([]);
  });

  it("takes the newest run of each name, and the oldest of these dates", () => {
    const names = (r: JointData): string[] => r.stress.byPacker.map((p) => p.id);
    const runs = [run("2026-11-01", 1, now, ["shelf", "rows"]), run("2026-11-05", 1, now, ["shelf"]), run("2026-11-03", 1, now, ["rows", "anneal"])];
    const count = countOverRuns(runs, names, "x");
    expect([count.value, count.at]).toEqual([3, "2026-11-03T00:00:00Z"]);
    expect(count.sources.map((s) => [s.name, s.date])).toEqual([
      ["anneal", "2026-11-03"],
      ["rows", "2026-11-03"],
      ["shelf", "2026-11-05"],
    ]);
    // Two runs of one date: the larger run id is the newer run, in each order of the files, as `latestJoint` has it.
    const [a, b] = [{ ...run("2026-11-05", 1, now, ["shelf"]), run: "9" }, { ...run("2026-11-05", 1, now, ["shelf"]), run: "10" }];
    for (const order of [[a, b], [b, a]]) expect(countOverRuns(order, names, "x").sources.map((s) => s.run)).toEqual(["10"]);
    expect(countOverRuns([], names, "2026-11-07T00:00:00Z")).toEqual({ value: 0, at: "2026-11-07T00:00:00Z", sources: [] });
  });
});

describe("the sources of the coverage counts (L140)", () => {
  const now = { packing: "0.10.2", highways: "0.15.0" };
  const cover = { ...coverOf(run("2026-11-07", 650, now, ["shelf", "rows"], ["corners", "trunks"])), corpus: "joint-v2" };
  const pairs = { ...shortOf(run("2026-11-08", 30, now, ["anneal-maxrects-bl-k16"], ["steiner"])), corpus: "joint-v3" };

  it("gives one source for each counted name, and the count does not change", () => {
    const input = siteKpiInput([cover, pairs], catalog, npm, entries, commitAt, keyed);
    const sources = countSources([cover, pairs], catalog, entries, keyed);
    expect(sources.schema).toBe(COUNT_SOURCES_SCHEMA);
    expect(sources.packers.length).toBe(input?.measures.find((m) => m.id === "packers-measured")?.value);
    expect(sources.routers.length).toBe(input?.measures.find((m) => m.id === "routers-on-compare")?.value);
    expect(new Set(sources.packers.map((s) => s.name)).size).toBe(sources.packers.length);
    expect(new Set(sources.routers.map((s) => s.name)).size).toBe(sources.routers.length);
  });

  it("names the run and the corpus of each name, so a join of two corpora shows", () => {
    const sources = countSources([cover, pairs], catalog, entries, keyed);
    expect(sources.packers.map((s) => [s.name, s.run, s.corpus, s.kind])).toEqual([
      ["anneal", "20261108", "joint-v3", "short"],
      ["rows", "20261107", "joint-v2", "full"],
      ["shelf", "20261107", "joint-v2", "full"],
    ]);
    expect(sources.routers.map((s) => [s.name, s.corpus])).toEqual([
      ["corners", "joint-v2"],
      ["steiner", "joint-v3"],
      ["trunks", "joint-v2"],
    ]);
  });

  it("gives empty lists with no run", () => {
    expect(countSources([], catalog, entries, keyed)).toEqual({ schema: COUNT_SOURCES_SCHEMA, packers: [], routers: [] });
  });
});

describe("short runs and the age of the shown pairs (L132)", () => {
  const full = run("2026-11-04", 650, {}, ["shelf", "rows"], ["corners", "trunks"]);

  it("opens on the newest full run, not on a newer short run", () => {
    const short = shortOf(run("2026-11-08", 12, {}, ["shelf"], ["corners"]));
    expect(latestFull([full, short])).toBe(full);
    expect(latestFull([short])).toBe(short);
    expect(latestFull([])).toBeUndefined();
  });

  it("shows the short runs of the date of the full run or later, and not an older short run", () => {
    const older = shortOf(run("2026-11-01", 12, {}, ["shelf"], ["corners"]));
    const newer = shortOf(run("2026-11-08", 12, {}, ["shelf"], ["corners"]));
    expect(shownRuns([older, full, newer])).toEqual([full, newer]);
  });

  it("refreshes only the pairs of a short run, so the oldest pair keeps the age of the full run", () => {
    const one = shortOf(run("2026-11-08", 2, {}, ["shelf", "exact-strip"], ["corners"]));
    expect(shownAge([full, one])).toEqual({ oldest: "2026-11-04", median: "2026-11-04", pairs: 5 });
    const three = shortOf(run("2026-11-08", 3, {}, ["shelf", "rows"], ["corners"]));
    const four = shortOf(run("2026-11-09", 1, {}, ["shelf"], ["trunks"]));
    expect(shownAge([full, three, four])).toEqual({ oldest: "2026-11-04", median: "2026-11-08", pairs: 4 });
    expect(shownAge([])).toBeUndefined();
  });

  it("gives the file the date of the oldest shown pair, not the date of the short run", () => {
    const short = shortOf(run("2026-11-08", 12, {}, ["shelf"], ["corners"]));
    const input = siteKpiInput([full, short], catalog, npm, entries, commitAt, keyed);
    expect(input?.at).toBe("2026-11-04T00:00:00Z");
    expect(input?.measures.find((m) => m.id === "pairs-shown")).toMatchObject({ id: "pairs-shown", value: 4, unit: "pairs", at: "2026-11-04T00:00:00Z" });
  });

  it("takes the newest full run for the pairs when no run is a cover run", () => {
    const short = shortOf(run("2026-11-08", 12, {}, ["shelf"], ["corners"]));
    expect(coverageRun([full, short])).toBe(full);
  });
});

describe("coverageRun", () => {
  it("gives the newest cover run, not a newer default run", () => {
    const cover = coverOf(run("2026-11-04", 650, {}));
    expect(coverageRun([run("2026-10-28", 130, {}), cover, run("2026-11-10", 130, {})])).toBe(cover);
  });

  it("gives the newest of two cover runs", () => {
    const newer = coverOf(run("2026-11-12", 700, {}));
    expect(coverageRun([coverOf(run("2026-11-04", 650, {})), newer])).toBe(newer);
  });

  it("gives the newest run when no run is a cover run", () => {
    const newest = run("2026-10-28", 130, {});
    expect(coverageRun([run("2026-10-20", 90, {}), newest])).toBe(newest);
    expect(coverageRun([])).toBeUndefined();
  });
});

describe("routersOnCompare", () => {
  it("counts each router of the registry with a row in the run", () => {
    expect(routersOnCompare(run("2026-10-28", 130, {}, [], ["corners", "trunks", "steiner"]), keyed)).toBe(3);
  });

  it("reads one fewer when a router of the registry has no row", () => {
    expect(routersOnCompare(run("2026-10-28", 130, {}, [], ["corners", "trunks"]), keyed)).toBe(2);
  });

  it("does not count a row of a router outside the registry", () => {
    expect(routersOnCompare(run("2026-10-28", 130, {}, [], ["corners", "shared-p2", "portfolio"]), keyed)).toBe(1);
  });

  it("counts a router one time", () => {
    expect(routersOnCompare(run("2026-10-28", 130, {}, [], ["corners", "corners"]), keyed)).toBe(1);
  });
});

describe("spaceConfigMeasures", () => {
  /** A made-up packer: 3 order options (a bool param gives 2) times 4 placement options (an enum of 3 values and 1 option), so 12 configs. */
  const pack: StrategySpace = {
    schema: STRATEGY_SPACE_SCHEMA,
    engine: "pack",
    version: "1",
    stages: [
      { name: "order", options: [{ id: "area", params: [] }, { id: "height", params: [{ name: "reverse", kind: "bool", default: false }] }] },
      { name: "placement", options: [{ id: "maxrects", params: [{ name: "rule", kind: "enum", values: ["a", "b", "c"], default: "a" }] }, { id: "shelf", params: [] }] },
    ],
  };
  /** A made-up router with 1 stage of 2 options, so 2 configs. */
  const route: StrategySpace = { schema: STRATEGY_SPACE_SCHEMA, engine: "route", version: "1", stages: [{ name: "path", options: [{ id: "straight", params: [] }, { id: "ortho", params: [] }] }] };
  const file = (space: StrategySpace, date: string): SpaceFile => ({ schema: "site-space/1", source: `${space.engine} 1.0.0`, date, space });

  it("counts the configs of each space and of the product, with the date of the older file for the product", () => {
    expect(spaceConfigMeasures([file(pack, "2026-11-07"), file(route, "2026-11-05")])).toMatchObject([
      { id: "space-configs-pack", value: 12, unit: "configs", at: "2026-11-07T00:00:00Z" },
      { id: "space-configs-route", value: 2, unit: "configs", at: "2026-11-05T00:00:00Z" },
      { id: "space-configs-product", value: 24, unit: "configs", at: "2026-11-05T00:00:00Z" },
    ]);
  });

  it("gives no product for one space, and no measure for no space", () => {
    expect(spaceConfigMeasures([file(route, "2026-11-05")]).map((m) => m.id)).toEqual(["space-configs-route"]);
    expect(spaceConfigMeasures([])).toEqual([]);
  });

  it("gives the count of spaceSize for each stored engine space", () => {
    const dir = new URL("../data/spaces/", import.meta.url);
    const files = readdirSync(dir)
      .filter((n) => n.endsWith(".json"))
      .sort()
      .map((n) => JSON.parse(readFileSync(new URL(n, dir), "utf8")) as SpaceFile);
    expect(files.length).toBeGreaterThanOrEqual(2);
    const measures = spaceConfigMeasures(files);
    for (const f of files) {
      const m = measures.find((x) => x.id === `space-configs-${f.space.engine}`);
      expect(m?.value, f.source).toBe(Number(spaceSize(f.space, { levels: SPACE_LEVELS }).base));
      expect(m!.value, f.source).toBeGreaterThan(1);
    }
  });
});
