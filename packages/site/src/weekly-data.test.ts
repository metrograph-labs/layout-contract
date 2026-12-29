// The tests of the weekly refresh of the joint data: the choice of the run, its facts and its stamps, and the script on a false GitHub CLI.
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DataStamps } from "@mark1russell7/site-pages";
import { afterEach, describe, expect, it } from "vitest";
import { checkResponseFile } from "./response-data.ts";
import { report as responseReport } from "../test/response-report.ts";
import { FIRST_RUNS } from "./first-runs.ts";
import { ANALYSIS_TITLE, CONFIRM_TITLE, FULL_TITLE } from "./release-run.ts";
import { SHAPE_TITLE } from "./shape-run.ts";
import { readStamps } from "./stamps.ts";
import { enginesOf, isWeekly, type ListedRun, measuredRun, newerRuns, planFault, SOURCE_DAYS, sourceWarning, WEEKLY_LOOK, withRun } from "./weekly-data.ts";

const OLD = { id: "10", url: "https://example.test/10", date: "2026-11-22T06:10:50Z", engines: { "@mark1russell7/highways": "0.19.3", "@mark1russell7/packing": "0.19.0" } };
const FLIGHT = { ...OLD, id: "20", url: "https://example.test/20", date: "2026-12-06T14:02:26Z" };
const LIMIT = { days: 14, reason: "The benchmark runs each week.", workflow: ".github/workflows/joint-bench.yml" };
const stamps: DataStamps = {
  schema: "data-stamp/1",
  pages: ["index.html", "compare.html"].map((page) => ({ page, runs: [OLD], inFlight: FLIGHT, limit: LIMIT })),
};
const weekly = (databaseId: number, createdAt: string, over: Partial<ListedRun> = {}): ListedRun => ({ databaseId, createdAt, headSha: "a".repeat(40), url: `https://example.test/${databaseId}`, event: "schedule", displayTitle: FULL_TITLE, ...over });
const manual = (databaseId: number, createdAt: string, displayTitle = FULL_TITLE): ListedRun => weekly(databaseId, createdAt, { event: "workflow_dispatch", displayTitle });
const NEW = weekly(30, "2026-12-14T20:42:34Z");
const ENGINES = { highways: "0.20.0", packing: "0.20.0" };

describe("the choice of the weekly run", () => {
  it("takes the runs after the run of the stamps, the newest run first", () => {
    const before = weekly(25, "2026-12-07T04:20:00Z");
    expect(newerRuns([before, NEW], stamps)).toEqual([NEW, before]);
  });

  it("takes a release run, and the first run that is a weekly run", () => {
    const release = manual(31, "2026-12-16T06:50:00Z");
    expect(newerRuns([NEW, release], stamps)[0]).toEqual(release);
    expect(FIRST_RUNS.filter((run) => isWeekly({ event: "workflow_dispatch", displayTitle: run.title })).map((run) => run.id)).toEqual(["one timed run"]);
  });

  it("takes no run of some pairs, no analysis, no confirmation and no pull request", () => {
    for (const title of [SHAPE_TITLE, `${ANALYSIS_TITLE} of the run 3`, CONFIRM_TITLE, `${FULL_TITLE}, a trial`]) expect(newerRuns([manual(32, "2026-12-17T06:50:00Z", title)], stamps)).toEqual([]);
    expect(isWeekly({ event: "pull_request", displayTitle: FULL_TITLE })).toBe(false);
  });

  it("takes a manual run only with the plan of a weekly run", () => {
    const plan = { run: "10", corpus: "joint-v2", cover: true };
    expect(planFault({ event: "workflow_dispatch" }, plan, "10")).toBeUndefined();
    for (const other of [{ corpus: "joint-v3" }, { run: "9" }, { cover: false }]) expect(planFault({ event: "workflow_dispatch" }, { ...plan, ...other }, "10")).toMatch(/^The manual run is not a weekly run/);
    expect(planFault({ event: "workflow_dispatch" }, null, "10")).toMatch(/is not a weekly run/);
    // The scheduled run always has the plan, and a person chooses the run of the option --run.
    expect(planFault({ event: "schedule" }, {}, "10")).toBeUndefined();
    expect(planFault({}, {}, "10")).toBeUndefined();
  });

  it("reads a fixed count of runs at most", () => {
    const runs = Array.from({ length: WEEKLY_LOOK + 2 }, (_, i) => manual(40 + i, `2026-12-${15 + i}T06:50:00Z`));
    expect(newerRuns(runs, stamps).map((run) => run.databaseId)).toEqual([44, 43, 42]);
  });

  it("takes no run when the stamps have the newest run, or when each run is older", () => {
    expect(newerRuns([NEW], withRun(stamps, NEW, ENGINES))).toEqual([]);
    expect(newerRuns([weekly(5, "2026-11-16T04:20:00Z")], stamps)).toEqual([]);
    expect(newerRuns([], stamps)).toEqual([]);
  });
});

describe("the facts of the weekly run", () => {
  it("reads the versions of the engines from the end of the carry", () => {
    expect(enginesOf({ from: { highways: "0.19.3", packing: "0.19.0" }, to: { ...ENGINES, "layout-contract": "0.12.1" } })).toEqual(ENGINES);
    expect(() => enginesOf({ to: { highways: "0.20.0" } })).toThrow(/no version of packing/);
    expect(() => enginesOf(null)).toThrow(/no version of highways/);
  });

  it("gives the date of the oldest kept records", () => {
    const own = { run: "10", date: "2026-11-22" };
    expect(measuredRun(OLD, undefined)).toEqual(own);
    expect(measuredRun(OLD, { carry: { run: "3", date: "2026-11-08", kept: 0 } })).toEqual(own);
    expect(measuredRun(OLD, { carry: { run: "3", date: "2026-11-08", kept: 7 } })).toEqual({ run: "3", date: "2026-11-08" });
  });
});

describe("the stamps of the weekly run", () => {
  it("puts the run on each page, removes the older run in flight, and keeps the limit", () => {
    const next = withRun(stamps, NEW, ENGINES);
    const run = { id: "30", url: NEW.url, date: NEW.createdAt, engines: { "@mark1russell7/highways": "0.20.0", "@mark1russell7/packing": "0.20.0" } };
    expect(next.pages).toEqual(["index.html", "compare.html"].map((page) => ({ page, runs: [run], limit: LIMIT })));
    expect(readStamps(JSON.stringify(next))).toEqual(next);
  });

  it("keeps a run in flight that started later", () => {
    const later = { ...FLIGHT, date: "2026-12-21T11:41:52Z" };
    const next = withRun({ ...stamps, pages: stamps.pages.map((p) => ({ ...p, inFlight: later })) }, NEW, ENGINES);
    expect(next.pages.map((p) => p.inFlight)).toEqual([later, later]);
  });

  it("removes the hold of a slow run with that run, and keeps the hold of a run that is still in flight", () => {
    const hold = { until: "2026-12-21T00:00:00Z", stallHours: 6, reason: "The shared queue of CI is full." };
    const held = (inFlight: typeof FLIGHT): DataStamps => ({ ...stamps, pages: stamps.pages.map((p) => ({ ...p, inFlight, hold })) });
    // The freshness gate refuses a hold with no run in flight, so a hold that stays would stop the next deploy.
    expect(withRun(held(FLIGHT), NEW, ENGINES).pages.map((p) => "hold" in p)).toEqual([false, false]);
    expect(withRun(held({ ...FLIGHT, date: "2026-12-21T11:41:52Z" }), NEW, ENGINES).pages).toMatchObject([{ hold }, { hold }]);
    // The stamps of the build keep the hold, because the gate reads the same file.
    expect(readStamps(JSON.stringify(held(FLIGHT))).pages).toMatchObject([{ hold }, { hold }]);
  });

  it("warns when the committed run is near the end of its artifacts", () => {
    const at = (days: number): Date => new Date(Date.parse(OLD.date) + days * 86_400_000);
    expect(sourceWarning(stamps, at(SOURCE_DAYS - 1))).toBeUndefined();
    expect(sourceWarning(stamps, at(SOURCE_DAYS))).toMatch(/run 10 is 60 days old/);
  });
});

// The false `gh` answers from a folder of files. A missing file is a failed read, as a token with no access gives.
const FALSE_GH = `#!/usr/bin/env node
const { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync } = require("node:fs");
const { basename, join } = require("node:path");
const args = process.argv.slice(2);
const home = process.env.FALSE_GH;
appendFileSync(join(home, "calls.txt"), args.join(" ") + "\\n");
const of = (flag) => args[args.indexOf(flag) + 1];
const names = { "joint-report": "report.json", "joint-carry-audit": "carry.json" };
const bad = args[1] === "download" && existsSync(join(home, args[2] + ".bad"));
if (bad) { console.error("no artifact matches any of the names or patterns provided"); process.exit(1); }
if (args[1] === "download" && of("-n") === "joint-carry-audit" && existsSync(join(home, args[2] + ".carry.json"))) {
  mkdirSync(of("-D"), { recursive: true }); copyFileSync(join(home, args[2] + ".carry.json"), join(of("-D"), "carry.json")); process.exit(0); }
const file = join(home, args[1] === "list" ? (args.includes("workflow_dispatch") ? "shapes.json" : "list.json") : args[1] === "download" ? names[of("-n")] : args.some((a) => a.includes("pnpm-lock.yaml")) ? "lock.yaml" : "stamps.json");
if (!existsSync(file)) { console.error("HTTP 403: Resource not accessible by integration"); process.exit(1); }
if (args[1] === "download") { mkdirSync(of("-D"), { recursive: true }); copyFileSync(file, join(of("-D"), basename(file)));
  const response = join(home, "response.json");
  if (of("-n") === "joint-report" && existsSync(response)) copyFileSync(response, join(of("-D"), "response.json")); }
else if (args.includes("--event")) process.stdout.write(JSON.stringify(JSON.parse(readFileSync(file, "utf8")).filter((run) => run.event === of("--event"))));
else process.stdout.write(readFileSync(file));
`;

const site = fileURLToPath(new URL("../", import.meta.url));
const made: string[] = [];

/** This function makes a copy of the scripts and the sources of the site with the old stamps, and a false `gh` with a new weekly run. */
function falseSite(): { readonly root: string; readonly gh: string; readonly start: (...args: string[]) => string } {
  const root = mkdtempSync(join(tmpdir(), "weekly-data-test-"));
  made.push(root);
  const gh = join(root, "gh-home");
  for (const d of [gh, join(root, "bin"), join(root, "data", "joint")]) mkdirSync(d, { recursive: true });
  for (const d of ["src", "scripts"]) cpSync(join(site, d), join(root, d), { recursive: true });
  symlinkSync(join(site, "node_modules"), join(root, "node_modules"), "junction");
  writeFileSync(join(root, "package.json"), `{ "type": "module" }`);
  writeFileSync(join(root, "bin", "package.json"), `{ "type": "commonjs" }`);
  writeFileSync(join(root, "bin", "gh"), FALSE_GH);
  chmodSync(join(root, "bin", "gh"), 0o755);
  const text = `${JSON.stringify(stamps, null, 2)}\n`;
  writeFileSync(join(root, "data", "stamps.json"), text);
  writeFileSync(join(gh, "stamps.json"), text);
  writeFileSync(join(gh, "list.json"), JSON.stringify([NEW]));
  writeFileSync(join(gh, "shapes.json"), "[]");
  writeFileSync(join(gh, "carry.json"), JSON.stringify({ run: "10", corpus: "joint-v2", cover: true, to: ENGINES, kept: 5 }));
  writeFileSync(join(gh, "report.json"), JSON.stringify(reportOf()));
  const start = (...args: string[]): string => {
    const env = { ...process.env, PATH: `${join(root, "bin")}${delimiter}${dirname(process.execPath)}${delimiter}${process.env["PATH"] ?? ""}`, FALSE_GH: gh, GITHUB_ACTIONS: "true" };
    const r = spawnSync(process.execPath, [join(root, "scripts", "weekly-data.ts"), ...args], { cwd: root, encoding: "utf8", env });
    expect(r.status, r.stderr).toBe(0);
    return r.stdout;
  };
  return { root, gh, start };
}

/** This function gives a small report with the cells that the site needs. */
function reportOf(): unknown {
  const gain = { mean: 0.1, lo: 0.05, hi: 0.2, open: false };
  const cell = {
    rule: "all",
    cap: 1.25,
    best: { pair: "a+b", misses: 0, score: 0.5 },
    oracle: { score: 0.4, gain, wins: 1 },
    portfolios: [{ k: 1, share: gain }],
    ranking: [{ rank: 1, group: "g", members: ["a+b"], misses: 0, score: 0.5 }],
    baselines: [],
    compare: [],
  };
  return { records: 2, pairs: 1, inputs: 2, cells: [cell], stress: { inputs: 1, cells: [cell] }, predictions: [] };
}

afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe.skipIf(process.platform === "win32")("the script weekly-data.ts", () => {
  it("writes the data file and the stamps of the newest weekly run, and does nothing at the second start", () => {
    const { root, gh, start } = falseSite();
    expect(start()).toMatch(/the site shows run 30 of 2026-12-14T20:42:34Z/);
    const data = JSON.parse(readFileSync(join(root, "data", "joint", "30.json"), "utf8")) as Record<string, unknown>;
    expect(data).toMatchObject({ run: "30", date: "2026-12-14", item: "weekly", cover: true, carry: { run: "10", date: "2026-11-22", kept: 5 }, versions: ENGINES });
    expect(readStamps(readFileSync(join(root, "data", "stamps.json"), "utf8"))).toEqual(withRun(stamps, NEW, ENGINES));
    expect(readFileSync(join(gh, "calls.txt"), "utf8")).toContain(`stamps.json?ref=${NEW.headSha}`);
    expect(start()).toMatch(/no finished weekly run is newer than run 30/);
  });

  it("shows a release run that a person or the daily check started", () => {
    const { root, gh, start } = falseSite();
    writeFileSync(join(gh, "list.json"), JSON.stringify([NEW, manual(31, "2026-12-16T06:50:00Z")]));
    expect(start()).toMatch(/the site shows run 31 of 2026-12-16T06:50:00Z/);
    expect(readStamps(readFileSync(join(root, "data", "stamps.json"), "utf8")).pages[0]!.runs[0]!.id).toBe("31");
  });

  it("shows the weekly run when a newer manual run has the same title and another corpus", () => {
    const { root, gh, start } = falseSite();
    writeFileSync(join(gh, "list.json"), JSON.stringify([NEW, manual(31, "2026-12-16T06:50:00Z")]));
    writeFileSync(join(gh, "31.carry.json"), JSON.stringify({ run: "9", corpus: "joint-v3", cover: false, to: ENGINES, kept: 5 }));
    const out = start();
    expect(out).toMatch(/^::warning::The run 31 gives no data.*carries from the run 9 on the corpus joint-v3, without the cover/m);
    expect(out).toMatch(/the site shows run 30/);
    expect(existsSync(join(root, "data", "joint", "31.json"))).toBe(false);
  });

  it("shows the weekly run when a newer manual run has no report", () => {
    const { root, gh, start } = falseSite();
    writeFileSync(join(gh, "list.json"), JSON.stringify([NEW, manual(31, "2026-12-16T06:50:00Z")]));
    writeFileSync(join(gh, "31.bad"), "");
    const out = start();
    expect(out).toMatch(/^::warning::The run 31 gives no data, so the site reads the run before it\..*no artifact matches/m);
    expect(out).toMatch(/the site shows run 30/);
    expect(existsSync(join(root, "data", "joint", "31.json"))).toBe(false);
  });

  it("writes the record of the response explorer when the report has a response.json", () => {
    const { root, gh, start } = falseSite();
    writeFileSync(join(gh, "response.json"), JSON.stringify(responseReport()));
    expect(start()).toMatch(/the site shows run 30/);
    const text = readFileSync(join(root, "data", "response", "30.json"), "utf8");
    expect(checkResponseFile("30.json", text)).toEqual([]);
    expect(JSON.parse(text)).toMatchObject({ run: "30", date: "2026-12-14", versions: ENGINES });
  });

  it("takes the response.json of the option for a run whose report has none", () => {
    const { root, gh, start } = falseSite();
    const made = join(gh, "made.json");
    writeFileSync(made, JSON.stringify(responseReport()));
    expect(start("--response", made)).toMatch(/the site shows run 30/);
    expect(checkResponseFile("30.json", readFileSync(join(root, "data", "response", "30.json"), "utf8"))).toEqual([]);
  });

  it.each([
    ["a bad", { schema: "x" }, /^::warning::The response explorer gets no record from run 30.*joint-response\/1/m],
    ["no", undefined, /the report of run 30 has no response\.json/],
  ])("still shows the run with %s response.json", (_, response, message) => {
    const { root, gh, start } = falseSite();
    if (response !== undefined) writeFileSync(join(gh, "response.json"), JSON.stringify(response));
    const out = start();
    expect(out).toMatch(message);
    expect(out).toMatch(/the site shows run 30/);
    expect(existsSync(join(root, "data", "response"))).toBe(false);
  });

  it("removes the new record of the explorer when a later step fails", () => {
    const { root, gh, start } = falseSite();
    writeFileSync(join(gh, "response.json"), JSON.stringify(responseReport()));
    // The false script writes its good files, and then breaks the joint data. So the check of the stamps fails after the write.
    writeFileSync(join(root, "scripts", "joint-data.ts"), `${readFileSync(join(root, "scripts", "joint-data.ts"), "utf8")}\nwriteFileSync(out, "{}");\n`);
    expect(start()).toMatch(/^::warning::The weekly run did not refresh the site/m);
    expect(existsSync(join(root, "data", "response", "30.json"))).toBe(false);
    expect(existsSync(join(root, "data", "joint", "30.json"))).toBe(false);
  });

  it.each(["list.json", "report.json", "carry.json", "stamps.json"])("keeps the committed data with a warning when it cannot read %s", (file) => {
    const { root, gh, start } = falseSite();
    rmSync(join(gh, file));
    expect(start()).toMatch(/^::warning::The weekly run did not refresh the site.*HTTP 403/m);
    expect(readStamps(readFileSync(join(root, "data", "stamps.json"), "utf8"))).toEqual(stamps);
    expect(existsSync(join(root, "data", "joint", "30.json"))).toBe(false);
  });

  /** This function puts a full run that skipped a packer on the false site, and a finished shape run of the given engines on the false GitHub. */
  function withShapes(root: string, gh: string, packing: string): void {
    const view = { inputs: 10, ranking: [{ rank: 1, group: "holes+corners", members: ["holes+corners", "holes+portfolio"], misses: 10, score: 0 }], byPacker: [{ id: "holes" }], byRouter: [] };
    writeFileSync(join(root, "data", "joint", "10.json"), JSON.stringify({ run: "10", date: "2026-11-22", corpus: "joint-v2", cover: true, versions: ENGINES, headline: view, stress: view }));
    writeFileSync(join(gh, "list.json"), "[]");
    writeFileSync(join(gh, "shapes.json"), JSON.stringify([manual(40, "2026-12-15T08:00:00Z", SHAPE_TITLE)]));
    writeFileSync(join(gh, "lock.yaml"), ["importers:", "", "  packages/joint:", "    dependencies:", "      '@mark1russell7/highways':", "        version: 0.20.0", "      '@mark1russell7/packing':", `        version: ${packing}`, ""].join("\n"));
  }

  it("writes the data file of a shape run while a packer waits for a result, and leaves the stamps", () => {
    const { root, gh, start } = falseSite();
    withShapes(root, gh, "0.20.0");
    expect(start()).toMatch(/the site has the shape run 40 of 2026-12-15T08:00:00Z/);
    expect(JSON.parse(readFileSync(join(root, "data", "joint", "40.json"), "utf8"))).toMatchObject({ run: "40", date: "2026-12-15", item: "shapes", corpus: "joint-v3", short: true, versions: ENGINES });
    expect(readStamps(readFileSync(join(root, "data", "stamps.json"), "utf8"))).toEqual(stamps);
    expect(start()).toMatch(/no shape run is new/);
  });

  it("writes no file for a shape run of other engines, or when it cannot read the lock file", () => {
    const { root, gh, start } = falseSite();
    withShapes(root, gh, "0.21.0");
    expect(start()).toMatch(/the run 40 gives no data, because the shape run has packing 0\.21\.0/);
    rmSync(join(gh, "lock.yaml"));
    expect(start()).toMatch(/^::warning::The shape run did not refresh the site from each run, because the engines of the run 40 are not known:.*HTTP 403/m);
    expect(existsSync(join(root, "data", "joint", "40.json"))).toBe(false);
  });

  it("writes the data file of a first run with a corpus of its own, also when the full run has newer engines", () => {
    const { root, gh, start } = falseSite();
    const sizes = FIRST_RUNS.find((entry) => entry.data !== undefined)!;
    withShapes(root, gh, "0.19.0");
    writeFileSync(join(gh, "shapes.json"), JSON.stringify([manual(41, "2026-12-16T08:00:00Z", sizes.title)]));
    expect(start()).toMatch(/the site has the first run 41 of 2026-12-16T08:00:00Z on joint-v4/);
    expect(JSON.parse(readFileSync(join(root, "data", "joint", "41.json"), "utf8"))).toMatchObject({ run: "41", item: "first run", corpus: "joint-v4", short: true, versions: { ...ENGINES, packing: "0.19.0" } });
    expect(readStamps(readFileSync(join(root, "data", "stamps.json"), "utf8"))).toEqual(stamps);
    expect(start()).toMatch(/no first run gives new data/);
    rmSync(join(root, "data", "joint", "41.json"));
    rmSync(join(gh, "report.json"));
    expect(start()).toMatch(/^::warning::The first run did not refresh the site.*HTTP 403/m);
  });

  it("keeps the committed data when the report of the run is bad", () => {
    const { root, gh, start } = falseSite();
    writeFileSync(join(gh, "report.json"), "{}");
    expect(start()).toMatch(/^::warning::.*no cell with the rule/m);
    expect(readStamps(readFileSync(join(root, "data", "stamps.json"), "utf8"))).toEqual(stamps);
    expect(existsSync(join(root, "data", "joint", "30.json"))).toBe(false);
  });
});
