// The tests of the counts of the compare page.
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { coverEntries, OPEN_ROUTERS, PACK_ENTRIES, ROUTERS } from "@layout-contract/joint/browser";
import { OPT_IN_STRATEGIES } from "@mark1russell7/highways";
import { compareVersions } from "@mark1russell7/site-pages";
import { describe, expect, it } from "vitest";
import { PACK_NEEDS } from "./catalog.ts";
import { compareCountsHtml } from "./compare-counts.ts";
import { type JointData, skippedPacks } from "./data.ts";
import { keyedRouterNames, registryIds } from "./engines.ts";
import { COUNT_SOURCES_SCHEMA, countSources, coverageRun, packSkips } from "./kpi.ts";
import { compareCounts, coverageFaults, shapeExceptions, type PinnedEngines } from "./run-counts.ts";

const run = (more: Partial<JointData> & { packers: readonly string[]; routers: readonly string[] }): JointData =>
  ({ run: "42", date: "2026-11-22", corpus: "joint-v2", cover: true, pairs: 1690, versions: { packing: "0.19.0", highways: "0.19.3" }, headline: { inputs: 0, ranking: [] }, stress: { inputs: 0, ranking: [], byPacker: more.packers.map((id) => ({ id })), byRouter: more.routers.map((id) => ({ id })) }, ...more }) as unknown as JointData;
const entries = ["rows", "shelf", "beam"].map((id) => ({ id, strategy: id }));
const pinned: PinnedEngines = { names: { packing: ["rows", "shelf", "beam"], highways: ["corners", "trunks", "steiner"] }, versions: { packing: "0.19.0", highways: "0.20.0" } };
const counts = (files: readonly JointData[], pins = pinned) => compareCounts(files, countSources(files, { about: { packing: Object.fromEntries(pins.names.packing.map((n) => [n, ""])), highways: {} } }, entries, pins.names.highways), pins);

describe("compareCounts", () => {
  it("counts the strategies with a row, over the registry of the pinned engine", () => {
    const all = counts([run({ packers: ["rows", "shelf"], routers: ["corners", "shared-p2"] })])!;
    expect(all).toMatchObject({ run: "42", date: "2026-11-22", pairs: 1690 });
    expect(all.engines.map((e) => [e.engine, e.measured, e.of, e.used, e.pinned])).toEqual([["packing", 2, 3, "0.19.0", "0.19.0"], ["highways", 1, 3, "0.19.3", "0.20.0"]]);
  });

  it("follows the rows: one less row is one less result and one more name with a reason", () => {
    const names = (routers: readonly string[]) => counts([run({ packers: ["rows"], routers })])!.engines[1]!;
    expect(names(["corners", "trunks", "steiner"]).excluded).toEqual([]);
    expect(names(["corners", "steiner"])).toMatchObject({ measured: 2, of: 3, excluded: [{ name: "trunks" }] });
  });

  it("tells if the run and the site have the same engine version", () => {
    const [packing, highways] = counts([run({ packers: ["rows"], routers: ["corners"] })])!.engines;
    expect(packing!.excluded[0]!.reason).toBe("The run has the same version of packing, and it has no row of this strategy.");
    expect(highways!.excluded[0]!.reason).toBe("The run used highways 0.19.3, and this site uses 0.20.0. The run has no row of this strategy.");
  });

  it("tells that the run skipped each input of a packer, because such a packer has rows", () => {
    const dir = new URL("../data/joint/", import.meta.url);
    const files = readdirSync(dir).filter((n) => n.endsWith(".json")).map((n) => JSON.parse(readFileSync(new URL(n, dir), "utf8")) as JointData);
    // The newest cover run alone has no result of the packers that need a special input.
    const full = coverageRun(files)!;
    const skipped = skippedPacks(full).filter((id) => PACK_NEEDS[id] !== undefined);
    expect(skipped.length).toBeGreaterThan(0);
    const pins: PinnedEngines = { names: { packing: [...skipped, "no-row"], highways: [] }, versions: full.versions };
    const { excluded } = compareCounts([full], { schema: COUNT_SOURCES_SCHEMA, packers: [], routers: [] }, pins)!.engines[0]!;
    for (const id of skipped) expect(excluded.find((x) => x.name === id)?.reason).toBe(`The run skipped each of its inputs. ${PACK_NEEDS[id]!}`);
    expect(excluded.at(-1)?.reason).toContain("it has no row of this strategy");
  });

  it("gives nothing with no run", () => {
    expect(counts([])).toBeUndefined();
    expect(compareCountsHtml(undefined)).toBe("");
  });

  it("agrees with the rows of the newest cover run of the site", () => {
    const dir = new URL("../data/joint/", import.meta.url);
    const files = readdirSync(dir).filter((n) => n.endsWith(".json")).map((n) => JSON.parse(readFileSync(new URL(n, dir), "utf8")) as JointData);
    const names = { packing: registryIds().packing, highways: keyedRouterNames() };
    const about = { packing: Object.fromEntries(names.packing.map((n) => [n, ""])), highways: {} };
    const all = compareCounts(files, countSources(files, { about }, [...PACK_ENTRIES, ...coverEntries()], names.highways), { names, versions: {} })!;
    for (const e of all.engines) {
      expect(e.of).toBe(names[e.engine].length);
      expect(e.measured + e.excluded.length).toBe(e.of);
      expect(e.measured).toBeGreaterThan(0);
    }
  });
});

/** This function gives a shape run with rows of each packer. A packer with no row in the run gets the rows of `hole-degree`, because a stored run can be older than the packer. */
function withPacks(run: JointData, packs: readonly string[]): JointData {
  const missing = packs.filter((id) => !run.stress.byPacker.some((packer) => packer.id === id));
  const copy = <T,>(list: readonly T[]): T[] => [...list, ...missing.flatMap((id) => list.filter((row) => JSON.stringify(row).includes("hole-degree")).map((row) => JSON.parse(JSON.stringify(row).replaceAll("hole-degree", id)) as T))];
  const view = (v: JointData["stress"]): JointData["stress"] => ({ ...v, ranking: copy(v.ranking), byPacker: copy(v.byPacker) });
  return { ...run, headline: view(run.headline), stress: view(run.stress) };
}

describe("coverageFaults", () => {
  it("names each strategy with no result, and accepts a named exception", () => {
    const all = compareCounts([run({ packers: ["rows"], routers: ["corners", "steiner"] })], countSources([run({ packers: ["rows"], routers: ["corners", "steiner"] })], { about: { packing: { rows: "", shelf: "", beam: "" }, highways: {} } }, entries, pinned.names.highways), { ...pinned, versions: { packing: "0.19.0", highways: "0.19.3" } })!;
    expect(coverageFaults(all, { shelf: "a", beam: "b" })).toEqual(["trunks of highways 0.19.3 has no result, and no exception names it"]);
    expect(coverageFaults(all, { shelf: "a", beam: "b", trunks: "c" })).toEqual([]);
    expect(coverageFaults(all, { shelf: "a", beam: "b", trunks: "c", rows: "d" })).toEqual(["the exception rows has a result, or no engine has it"]);
  });

  it("gives no fault for an engine whose run has another version", () => {
    expect(coverageFaults(counts([run({ packers: ["rows", "shelf", "beam"], routers: [] })])!, { gone: "a" })).toEqual([]);
  });

  it("finds no fault in the stored runs, with the packers that need a special input as the only exceptions", () => {
    const dir = new URL("../data/joint/", import.meta.url);
    const files = readdirSync(dir).filter((n) => n.endsWith(".json")).map((n) => JSON.parse(readFileSync(new URL(n, dir), "utf8")) as JointData);
    const names = { packing: registryIds().packing, highways: keyedRouterNames() };
    const about = { packing: Object.fromEntries(names.packing.map((n) => [n, ""])), highways: {} };
    const require = createRequire(import.meta.url);
    const version = (name: string): string => (require(`@mark1russell7/${name}/package.json`) as { version: string }).version;
    const versions = { packing: version("packing"), highways: version("highways") };
    const read = (list: readonly JointData[]) => compareCounts(list, countSources(list, { about }, [...PACK_ENTRIES, ...coverEntries()], names.highways), { names, versions })!;
    expect(coverageFaults(read(files), shapeExceptions(packSkips(files)))).toEqual([]);
    // The same runs without the rows of one keyed router do not land.
    const cut = files.map((f) => ({ ...f, stress: { ...f.stress, byRouter: f.stress.byRouter.filter((r) => r.id !== "corridors+stretch") } }));
    if (read(files).engines[1]!.used === versions.highways) expect(coverageFaults(read(cut), shapeExceptions(packSkips(cut)))).toEqual([`corridors+stretch of highways ${versions.highways} has no result, and no exception names it`]);
    // A shape run at the engines of the newest full run gives each packer of the list a result, and its data lands with no exception.
    const newest = coverageRun(files)!;
    const shape = files.find((f) => f.short === true && f.corpus === "joint-v3")!;
    const landed = [...files, { ...withPacks(shape, Object.keys(PACK_NEEDS)), run: "shape", date: "2099-01-01", versions: newest.versions }];
    expect(shapeExceptions(packSkips(landed))).toEqual({});
    expect(coverageFaults(read(landed), shapeExceptions(packSkips(landed)))).toEqual([]);
    if (newest.versions["packing"] === versions.packing) for (const name of Object.keys(PACK_NEEDS)) expect(read(landed).engines[0]!.excluded.map((x) => x.name)).not.toContain(name);
  });
});

describe("the opt-in routers of highways", () => {
  // `highways` keeps these routers out of `STRATEGIES`, so a list that reads only `STRATEGIES` loses them without a word.
  const optIn = Object.values(OPT_IN_STRATEGIES).map((s) => s.name);
  /** The version of `highways` that added a router after the stored full run. A run of an older version cannot have a row of the router. */
  const ADDED: Readonly<Record<string, string>> = { rules: "0.21.0", energy: "0.26.0", xpbd: "0.26.0" };
  const dir = new URL("../data/joint/", import.meta.url);
  const files = readdirSync(dir).filter((n) => n.endsWith(".json")).map((n) => JSON.parse(readFileSync(new URL(n, dir), "utf8")) as JointData);
  const newest = coverageRun(files)!;
  const used = newest.versions["highways"]!;
  const raced = optIn.filter((name) => ADDED[name] === undefined || compareVersions(used, ADDED[name]) >= 0);
  /** This function gives the opt-in routers with no row in the runs, by the gate of the coverage. */
  const without = (list: readonly JointData[]): string[] => {
    const names = { packing: [], highways: raced };
    const read = compareCounts(list, countSources(list, { about: { packing: {}, highways: {} } }, [], raced), { names, versions: { packing: "", highways: used } })!;
    return coverageFaults(read, {}).filter((fault) => fault.includes(" of highways "));
  };

  it("are in the registry of the site and in the cover of the joint bench", () => {
    expect(optIn.length).toBeGreaterThan(10);
    expect(optIn.filter((name) => !keyedRouterNames().includes(name))).toEqual([]);
    expect(optIn.filter((name) => !ROUTERS.includes(name) && !OPEN_ROUTERS.includes(name))).toEqual([]);
  });

  it("each have a row in the newest full run, so a row of an older run hides no loss", () => {
    const rows = newest.stress.byRouter.map((r) => r.id);
    expect(raced.filter((name) => !rows.includes(name)), newest.run).toEqual([]);
  });

  it("each have a row in the stored runs, and a lost row is a fault", () => {
    expect(without(files)).toEqual([]);
    for (const name of raced) {
      const cut = files.map((f) => ({ ...f, stress: { ...f.stress, byRouter: f.stress.byRouter.filter((r) => r.id !== name) } }));
      expect(without(cut), name).toEqual([`${name} of highways ${used} has no result, and no exception names it`]);
    }
  });
});

describe("compareCountsHtml", () => {
  it("states each count, the two versions and each name with no result", () => {
    const html = compareCountsHtml(counts([run({ packers: ["rows", "shelf", "beam"], routers: ["corners"] })]));
    expect(html).toContain("cover run of 2026-11-22</a> raced 1,690 pairs");
    expect(html).toContain("<li><strong>3</strong> of the 3 packers of <code>packing</code> 0.19.0.</li>");
    expect(html).toContain("<strong>1</strong> of the 3 routers of <code>highways</code> 0.20.0. The run used 0.19.3.");
    expect(html).toContain("<summary>2 routers with no result</summary>");
    expect(html).toContain("<code>trunks</code>, <code>steiner</code>");
  });

  it("escapes a name", () => {
    const pins = { ...pinned, names: { ...pinned.names, highways: ["<b>"] } };
    expect(compareCountsHtml(counts([run({ packers: ["rows"], routers: [] })], pins))).toContain("<code>&lt;b&gt;</code>");
  });
});
