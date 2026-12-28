// The tests of the packers that have a row in a run and no result in it: the run skipped each of their inputs.
import { readdirSync, readFileSync } from "node:fs";
import { coverEntries, PACK_ENTRIES } from "@layout-contract/joint/browser";
import { describe, expect, it } from "vitest";
import manifestText from "../../joint/corpus/joint-v2/corpus.json?raw";
import { buildCatalog } from "./build-catalog.ts";
import { PACK_NEEDS, type PackSkip, skipNote, skipTag, skipText } from "./catalog.ts";
import { type CellView, type JointData, latestFull, type RankRow, skippedPacks } from "./data.ts";
import { registryIds } from "./engines.ts";
import { countSources, packersMeasured, packSkips } from "./kpi.ts";
import { shapePairs } from "./shape-run.ts";

const row = (members: readonly string[], misses: number, score: number): RankRow => ({ rank: 1, group: members[0]!, members, misses, score });

/** A view of the fixture with 10 inputs. */
const view = (ranking: readonly RankRow[]): CellView => {
  const ids = (side: 0 | 1) => [...new Set(ranking.flatMap((r) => r.members.map((m) => m.split("+")[side]!)))].map((id) => ({ id }));
  return { inputs: 10, ranking, byPacker: ids(0), byRouter: ids(1) } as unknown as CellView;
};

const now = { packing: "0.20.0", highways: "0.20.0" };
const run = (date: string, headline: readonly RankRow[], stress: readonly RankRow[], more: Partial<JointData> = {}): JointData =>
  ({ run: date.replaceAll("-", ""), date, corpus: "joint-v2", pairs: 1, versions: now, headline: view(headline), stress: view(stress), ...more }) as JointData;

const ran = [row(["rows+corners"], 4, 0.5), row(["rows+portfolio"], 5, 0.4)];
const skip = row(["hole-degree+corners", "hole-degree+portfolio"], 10, 0);
const catalog = { about: { packing: { rows: "a", "hole-degree": "b", beam: "c" }, highways: {} } };
const entries = ["rows", "hole-degree", "beam"].map((id) => ({ id, strategy: id }));
const files = readdirSync(new URL("../data/joint/", import.meta.url))
  .filter((name) => name.endsWith(".json"))
  .map((name) => JSON.parse(readFileSync(new URL(`../data/joint/${name}`, import.meta.url), "utf8")) as JointData);

describe("skippedPacks", () => {
  it("gives a packer whose pairs are one group with no score in the two views", () => {
    expect(skippedPacks(run("2026-12-14", [...ran, skip], [...ran, skip]))).toEqual(["hole-degree"]);
  });

  it("does not give a packer that ran and missed each input, because its routers gave different outputs", () => {
    const missed = [row(["beam+corners"], 10, 0), row(["beam+portfolio"], 10, 0)];
    expect(skippedPacks(run("2026-12-14", [...ran, row(["beam+corners", "beam+portfolio"], 10, 0)], [...ran, ...missed]))).toEqual([]);
  });

  it("does not give a packer with a score or with one pair", () => {
    expect(skippedPacks(run("2026-12-14", ran, [...ran, row(["beam+corners", "beam+portfolio"], 10, 0.1)]))).toEqual([]);
    expect(skippedPacks(run("2026-12-14", ran, [...ran, row(["beam+corners"], 10, 0)]))).toEqual([]);
  });
});

describe("the packers of kpi.json", () => {
  const full = run("2026-12-14", [...ran, skip], [...ran, skip], { cover: true });
  const holes = [row(["hole-degree+corners"], 8, 0.2), row(["hole-degree+portfolio"], 9, 0.1)];

  it("does not count a packer that the run skipped on each input", () => {
    expect(packersMeasured(full, catalog, entries)).toBe(1);
  });

  it("counts that packer from a short run of another corpus at the same engines", () => {
    const short = run("2026-12-15", holes, holes, { short: true, corpus: "joint-v3" });
    expect(countSources([full, short], catalog, entries, []).packers.map((s) => [s.name, s.corpus])).toEqual([["hole-degree", "joint-v3"], ["rows", "joint-v2"]]);
    expect(packSkips([full, short])).toEqual([{ id: "hole-degree", last: { run: "20261215", date: "2026-12-15", corpus: "joint-v3", versions: now, current: true } }]);
  });

  it("names the last result of other engines as not current, and gives no last result when none exists", () => {
    const old = run("2026-11-07", holes, holes, { short: true, corpus: "joint-v3", versions: { packing: "0.10.2", highways: "0.15.0" } });
    expect(packSkips([old, full])[0]?.last).toMatchObject({ run: "20261107", current: false });
    expect(packSkips([full])).toEqual([{ id: "hole-degree" }]);
    expect(packSkips([])).toEqual([]);
  });
});

describe("the text of a packer with no input in the newest run", () => {
  const last = { run: "42392708258", date: "2026-11-07", corpus: "joint-v3", versions: { packing: "0.10.2", highways: "0.15.0" }, current: false };

  it("gives the reason and the last result, with its engines", () => {
    const text = skipText({ id: "hole-degree", last });
    expect(text).toContain(PACK_NEEDS["hole-degree"]);
    for (const part of ["2026-11-07", "joint-v3", "packing 0.10.2", "highways 0.15.0"]) expect(text).toContain(part);
    expect(skipText({ id: "hole-degree" })).toContain("No published run has a result of it.");
  });

  it("tags a packer with no current result, and names the corpus of a current result", () => {
    expect(skipTag({ id: "hole-degree", last })).toBe("no input in the newest run");
    expect(skipTag({ id: "hole-degree", last: { ...last, current: true } })).toBe("result on joint-v3");
  });

  it("shows the reason of each packer as text on the page, and nothing with no such packer", () => {
    const note = skipNote([{ id: "hole-degree", last }, { id: "<x>" }]);
    expect(note).toContain("<code>hole-degree</code>");
    expect(note).toContain(PACK_NEEDS["hole-degree"]);
    expect(note).toContain("actions/runs/42392708258");
    expect(note).not.toContain("<x>");
    expect(skipNote([])).toBe("");
  });
});

describe("the published runs", () => {
  const all = [...PACK_ENTRIES, ...coverEntries()];
  const measured = latestFull(files)?.stress.byPacker.map((p) => p.id);
  const skips: readonly PackSkip[] = packSkips(files);
  const built = buildCatalog(manifestText, { packing: "test", highways: "test", contract: "test" }, true, measured, skips);

  it("gives each packer of the picker a result at the engines of the page, or a reason on the page", () => {
    const counted = new Set(countSources(files, built, all, []).packers.map((s) => s.name));
    const strategyOf = new Map(all.map((e) => [e.id, e.strategy]));
    const explained = new Set([...built.packSkips.filter((s) => PACK_NEEDS[s.id] !== undefined).map((s) => s.id), ...built.packNoResult].map((id) => strategyOf.get(id)));
    expect(registryIds().packing.filter((id) => !counted.has(id) && !explained.has(id))).toEqual([]);
  });

  it("takes no count of a special packer from joint-v2, because that corpus has no input for it", () => {
    const counted = countSources(files, built, all, []).packers;
    expect(counted.filter((s) => PACK_NEEDS[s.name] !== undefined && s.corpus === "joint-v2").map((s) => s.name)).toEqual([]);
  });

  it("names a last result of each packer that the newest run skipped, but for a packer that still waits for its first shape run", () => {
    // A packer that a shape run at these engines had does not wait, so a second skip fails here.
    const waiting = new Set(shapePairs(files).map((pair) => pair.split("+")[0]!));
    expect(skips.filter((s) => s.last === undefined && !waiting.has(s.id)).map((s) => s.id)).toEqual([]);
  });
});
