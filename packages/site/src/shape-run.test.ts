// The tests of the shape run: the packers with no input in the corpus of the weekly run get a result from a short run of another corpus.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PACK_NEEDS } from "./catalog.ts";
import { type CellView, type JointData, type RankRow, skippedPacks } from "./data.ts";
import { ANALYSIS_TITLE, type BenchRun, CONFIRM_TITLE } from "./release-run.ts";
import { chosenShapeRun, SHAPE_CORPUS, SHAPE_LOOK, SHAPE_ROUTERS, SHAPE_TITLE, SHAPE_TRIES, type ShapeFacts, shapeLine, shapePairs, shapePlan, shapeRunFault, type TitledRun } from "./shape-run.ts";

const HOUR = 3_600_000;
const NOW = new Date("2026-03-10T06:00:00Z");
const ago = (hours: number): string => new Date(NOW.getTime() - hours * HOUR).toISOString();

const row = (members: readonly string[], misses: number, score: number): RankRow => ({ rank: 1, group: members[0]!, members, misses, score });
const view = (ranking: readonly RankRow[]): CellView => ({ inputs: 10, ranking, byPacker: [...new Set(ranking.flatMap((r) => r.members.map((m) => m.split("+")[0]!)))].map((id) => ({ id })), byRouter: [] }) as unknown as CellView;
const versions = { packing: "0.5.0", highways: "0.9.0" };
const file = (run: string, date: string, ranking: readonly RankRow[], more: Partial<JointData> = {}): JointData =>
  ({ run, date, corpus: "joint-v2", versions, headline: view(ranking), stress: view(ranking), ...more }) as JointData;

const skip = (pack: string): RankRow => row([`${pack}+corners`, `${pack}+portfolio`], 10, 0);
const ran = (pack: string): RankRow[] => [row([`${pack}+corners`], 8, 0.2), row([`${pack}+portfolio`], 9, 0.1)];
const full = file("1", "2026-03-02", [...ran("rows"), skip("holes"), skip("circles")], { cover: true });
const shapes = (more: Partial<JointData> = {}, ranking = [...ran("holes"), ...ran("circles")]): JointData => file("2", "2026-03-09", ranking, { short: true, corpus: SHAPE_CORPUS, ...more });

const bench = (id: string, hours: number, over: Partial<BenchRun> = {}): BenchRun => ({ id, event: "workflow_dispatch", status: "completed", conclusion: "success", created: ago(hours), title: SHAPE_TITLE, ...over });
const facts = (over: Partial<ShapeFacts> = {}): ShapeFacts => ({
  files: [full],
  pins: { packing: { version: "0.5.0", since: ago(300) }, highways: { version: "0.9.0", since: ago(900) } },
  runs: [bench("9", 100, { event: "schedule", title: "Joint bench" })],
  now: NOW,
  ...over,
});

describe("shapePairs", () => {
  it("gives each packer with no result, with each router of the rule", () => {
    expect(shapePairs([full])).toEqual(["circles+corners", "circles+portfolio", "holes+corners", "holes+portfolio"]);
    expect(shapePairs([])).toEqual([]);
  });

  it("gives no packer that has a result at these engines", () => {
    expect(shapePairs([full, shapes()])).toEqual([]);
    expect(shapePairs([full, shapes({}, ran("holes"))])).toEqual(["circles+corners", "circles+portfolio"]);
  });

  it("gives a packer again when its result is of other engines", () => {
    expect(shapePairs([full, shapes({ versions: { ...versions, packing: "0.4.0" } })])).toHaveLength(4);
  });

  it("does not give a packer that a shape run at these engines skipped too", () => {
    expect(shapePairs([full, shapes({}, [...ran("holes"), skip("circles")])])).toEqual([]);
  });

  it("gives each packer of the list for engines with no full run, and none that a shape run at these engines had", () => {
    const next = { ...versions, packing: "0.6.0" };
    const packs = Object.keys(PACK_NEEDS).sort();
    expect(shapePairs([full], next)).toEqual(packs.flatMap((pack) => SHAPE_ROUTERS.map((router) => `${pack}+${router}`)));
    expect(shapePairs([full, shapes({ versions: next }, packs.flatMap(ran))], next)).toEqual([]);
    expect(shapePairs([full, shapes({ versions: next }, packs.slice(1).flatMap(ran))], next)).toEqual(SHAPE_ROUTERS.map((router) => `${packs[0]!}+${router}`));
  });

  it("gives the packers that the stored runs of the site leave out", () => {
    const dir = new URL("../data/joint/", import.meta.url);
    const files = readdirSync(dir).map((name) => JSON.parse(readFileSync(new URL(name, dir), "utf8")) as JointData);
    const newest = files.filter((f) => f.short !== true).sort((a, b) => (a.date < b.date ? 1 : -1))[0]!;
    const packs = new Set(shapePairs(files).map((pair) => pair.split("+")[0]!));
    for (const pack of packs) expect(skippedPacks(newest)).toContain(pack);
  });
});

describe("shapePlan", () => {
  it("starts a run when a packer has no result", () => {
    expect(shapePlan(facts())).toMatchObject({ start: true, stuck: false, reason: "A shape run starts with 4 pairs." });
  });

  it("starts no run when each packer has a result", () => {
    expect(shapePlan(facts({ files: [full, shapes()] }))).toMatchObject({ start: false, pairs: [] });
  });

  it("does not wait for a full run when the lock file has other engines, and starts one run for these engines", () => {
    const pins = { ...facts().pins, packing: { version: "0.6.0", since: ago(50) } };
    const pairs = Object.keys(PACK_NEEDS).length * SHAPE_ROUTERS.length;
    expect(shapePlan(facts({ pins }))).toMatchObject({ start: true, reason: `A shape run starts with ${pairs} pairs.` });
    // The result of the old engines does not stop it, and a success on the new engines does.
    expect(shapePlan(facts({ pins, files: [full, shapes()] })).start).toBe(true);
    expect(shapePlan(facts({ pins, runs: [bench("3", 49)] })).reason).toBe("The shape run 3 ended with success, and its data is not on the site.");
  });

  it("waits for each active run, and not for the slice of a pull request", () => {
    const active = { status: "in_progress", conclusion: "" };
    expect(shapePlan(facts({ runs: [bench("3", 2, active)] })).reason).toContain("the run 3 has not ended");
    expect(shapePlan(facts({ runs: [bench("4", 2, { ...active, event: "schedule", title: "Joint bench" })] })).reason).toContain("the run 4 has not ended");
    expect(shapePlan(facts({ runs: [bench("5", 2, { ...active, event: "pull_request", title: "A change" })] })).start).toBe(true);
  });

  it("starts no second run after a success on these engines, and starts one after a success on older engines", () => {
    expect(shapePlan(facts({ runs: [bench("3", 200)] })).reason).toBe("The shape run 3 ended with success, and its data is not on the site.");
    expect(shapePlan(facts({ runs: [bench("3", 301)] })).start).toBe(true);
  });

  it("tries a failed run again after a day, and stops with a warning after the last try", () => {
    const failed = (count: number, hours: number) => Array.from({ length: count }, (_, i) => bench(String(50 - i), hours + i * 25, { conclusion: "failure" }));
    expect(shapePlan(facts({ runs: failed(1, 23) })).reason).toContain("started less than 24 hours ago");
    expect(shapePlan(facts({ runs: failed(SHAPE_TRIES - 1, 25) })).start).toBe(true);
    const stuck = shapePlan(facts({ runs: failed(SHAPE_TRIES, 25) }));
    expect(stuck).toMatchObject({ start: false, stuck: true });
    expect(shapeLine(stuck)).toBe("::warning::The last 3 shape runs failed. The newest is 50.");
  });

  it("stops on a bad time, because a bad time can start a run each day", () => {
    expect(() => shapePlan(facts({ runs: [bench("6", 1, { created: "soon" })] }))).toThrow(RangeError);
  });
});

describe("the shape run that the site takes", () => {
  const titled = (databaseId: number, createdAt: string, displayTitle = SHAPE_TITLE): TitledRun => ({ databaseId, createdAt, displayTitle, headSha: "a".repeat(40), url: `https://example.test/${databaseId}` });
  const runs = [titled(2, "2026-03-08T00:00:00Z"), titled(3, "2026-03-09T00:00:00Z"), titled(4, "2026-03-10T00:00:00Z", "Joint bench")];
  const same = () => versions;

  it("is the newest run with the title, while a packer waits for a result", () => {
    expect(chosenShapeRun(runs, [full], same)).toMatchObject({ taken: { run: { databaseId: 3 }, engines: versions }, left: [] });
    expect(chosenShapeRun(runs, [full, shapes()], same).taken).toBeUndefined();
    expect(chosenShapeRun([], [full], same).taken).toBeUndefined();
    expect(chosenShapeRun(runs, [full, shapes({ run: "3" }, ran("holes"))], same).taken).toBeUndefined();
  });

  it("is an older run with the engines of the newest full run, when the newest run has newer engines", () => {
    const choice = chosenShapeRun(runs, [full], (run) => (run.databaseId === 3 ? { ...versions, packing: "0.6.0" } : versions));
    expect(choice.taken?.run.databaseId).toBe(2);
    expect(choice.left).toEqual(["the run 3 gives no data, because the shape run has packing 0.6.0 and highways 0.9.0, and the newest full run has packing 0.5.0 and highways 0.9.0"]);
  });

  it("is an older run when the read of the engines of the newest run fails", () => {
    const choice = chosenShapeRun(runs, [full], (run) => {
      if (run.databaseId === 3) throw new Error("HTTP 404");
      return versions;
    });
    expect(choice.taken?.run.databaseId).toBe(2);
    expect(choice.failed).toEqual(["the engines of the run 3 are not known: HTTP 404"]);
    expect(choice.left).toEqual([]);
  });

  it("reads the engines of only some runs, and of no run when no packer waits", () => {
    const read: number[] = [];
    const other = (run: TitledRun) => (read.push(run.databaseId), { ...versions, packing: "0.6.0" });
    const many = Array.from({ length: SHAPE_LOOK + 3 }, (_, i) => titled(20 - i, `2026-02-${20 - i}T00:00:00Z`));
    expect(chosenShapeRun(many, [full], other).taken).toBeUndefined();
    expect(read).toEqual([20, 19, 18, 17, 16]);
    expect(chosenShapeRun(many, [full, shapes()], () => { throw new Error("a read"); })).toEqual({ left: [], failed: [] });
  });

  it("has the engines of the newest full run", () => {
    expect(shapeRunFault([full], versions)).toBeUndefined();
    expect(shapeRunFault([full], { ...versions, packing: "0.6.0" })).toBe("the shape run has packing 0.6.0 and highways 0.9.0, and the newest full run has packing 0.5.0 and highways 0.9.0");
  });
});

describe("the title of a shape run", () => {
  it("is the title that the workflow writes", () => {
    const text = readFileSync(fileURLToPath(new URL("../../../.github/workflows/joint-bench.yml", import.meta.url)), "utf8");
    const format = /run-name: .*format\('([^']+)', inputs\.corpus\)/.exec(text)?.[1];
    expect(format?.replace("{0}", SHAPE_CORPUS)).toBe(SHAPE_TITLE);
    const name = /run-name: .*/.exec(text)?.[0];
    expect(name).toContain(`inputs.records-run && format('${ANALYSIS_TITLE} of the run {0}', inputs.records-run)`);
    expect(name).toContain(`inputs.confirm && '${CONFIRM_TITLE}'`);
  });
});
