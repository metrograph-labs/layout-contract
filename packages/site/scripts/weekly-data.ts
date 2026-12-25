// This script puts the data of the newest finished weekly run of the joint benchmark in the site (docs/SITE.md, L162).
//   pnpm --filter @layout-contract/site run data:weekly [-- --run <id> [--response <response.json>]]
// The Pages workflow and the site check start it before the build. It needs the GitHub CLI and a token that can read the repository.
// It writes data/joint/<run>.json and data/stamps.json. With no newer run, it changes nothing.
// A report with a good response.json also gives data/response/<run>.json, the record of the response explorer (L104).
// Give --response with an absolute path for a run whose report has no response.json. The script packages/joint/scripts/response.ts makes that file from the records of the run.
// It then writes the data file of the newest shape run, when a packer waits for a result (src/shape-run.ts).
// It also writes the data file of a first run whose corpus the site has no result of (src/first-runs.ts).
// A failed read or a bad result gives a warning, and the committed data stays. The freshness gate then judges the age of that data.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { lockVersions } from "@layout-contract/joint";
import type { JointData } from "../src/data.ts";
import { newerFirstRun } from "../src/first-runs.ts";
import { ENGINE_SCOPE } from "../src/kpi.ts";
import { type ResponseFacts, responseFile } from "../src/response-data.ts";
import { newerShapeRun, SHAPE_CORPUS, shapeRunFault, type TitledRun } from "../src/shape-run.ts";
import { readStamps, stampFaults } from "../src/stamps.ts";
import { enginesOf, measuredRun, newerRun, sourceWarning, stampedRun, type WeeklyRun, withRun } from "../src/weekly-data.ts";

const REPO = process.env["GITHUB_REPOSITORY"] ?? "metrograph-labs/layout-contract";
const STAMPS = "packages/site/data/stamps.json";
const FIELDS = "databaseId,createdAt,headSha,url";
/** The time limit of one command, in milliseconds. The report of a run has some megabytes. */
const LIMIT_MS = 120_000;

const site = fileURLToPath(new URL("../", import.meta.url));
const stampsFile = join(site, "data", "stamps.json");
const dataFile = (run: string): string => join(site, "data", "joint", `${run}.json`);
const explorerFile = (run: string): string => join(site, "data", "response", `${run}.json`);
const warn = (message: string): void => console.log(`${process.env["GITHUB_ACTIONS"] === "true" ? "::warning::" : "Warning: "}${message.replaceAll("\n", " ")}`);

/** This function starts a command with no shell and gives its output. A failed command throws its error text. */
function run(command: string, args: readonly string[]): string {
  const r = spawnSync(command, args, { cwd: site, encoding: "utf8", timeout: LIMIT_MS, maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`${command} ${args.slice(0, 3).join(" ")} failed: ${(r.error?.message ?? r.stderr).trim()}`);
  return r.stdout;
}

/** This function gives the value of an option of the command line. */
function option(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? undefined : (process.argv[at + 1] ?? "");
}

/** This function gives the run of the option `--run`, or the newest finished weekly run when it is newer than the stamps. */
function chosenRun(stamps: ReturnType<typeof readStamps>): WeeklyRun | undefined {
  const id = option("run");
  if (id !== undefined) {
    if (!/^\d+$/.test(id)) throw new RangeError("Give the option --run the id of a CI run.");
    return JSON.parse(run("gh", ["run", "view", id, "-R", REPO, "--json", FIELDS])) as WeeklyRun;
  }
  const list = run("gh", ["run", "list", "-R", REPO, "--workflow", "joint-bench.yml", "--branch", "main", "--event", "schedule", "--status", "success", "--limit", "5", "--json", FIELDS]);
  return newerRun(JSON.parse(list) as WeeklyRun[], stamps);
}

/**
 * This function gives the option `--response` of `joint-data.ts` for a downloaded report. A report of older code has no `response.json`, and it gives no option.
 * A bad file gives a warning and no option, because the joint data of the run is good without the explorer.
 */
function responseOption(report: string, facts: ResponseFacts): readonly string[] {
  const own = join(report, "response.json");
  const path = existsSync(own) ? own : (option("response") ?? own);
  if (!existsSync(path)) {
    console.log(`weekly-data: the report of run ${facts.run} has no response.json, so the response explorer gets no new record.`);
    return [];
  }
  try {
    responseFile(JSON.parse(readFileSync(path, "utf8")), facts);
    return ["--response", path];
  } catch (error) {
    warn(`The response explorer gets no record from run ${facts.run}. ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
}

/** This function writes the data files of the run and the stamps. A fault removes each new data file, so the files always agree. */
function refresh(stamps: ReturnType<typeof readStamps>, weekly: WeeklyRun, dir: string): void {
  const id = String(weekly.databaseId);
  const added = [dataFile(id), explorerFile(id)].filter((file) => !existsSync(file));
  run("gh", ["run", "download", id, "-R", REPO, "-n", "joint-report", "-D", join(dir, "report")]);
  run("gh", ["run", "download", id, "-R", REPO, "-n", "joint-carry-audit", "-D", join(dir, "carry")]);
  const carry = join(dir, "carry", "carry.json");
  const engines = enginesOf(JSON.parse(readFileSync(carry, "utf8")));
  // The weekly run carries from the run of the stamps at its own commit, not from the run of the stamps of this checkout.
  const source = stampedRun(readStamps(fileAt(STAMPS, weekly.headSha)));
  const measured = measuredRun(source, existsSync(dataFile(source.id)) ? (JSON.parse(readFileSync(dataFile(source.id), "utf8")) as JointData) : undefined);
  const versions = Object.entries(engines).map(([name, version]) => `${name}=${version}`).join(",");
  const facts = ["--run", id, "--date", weekly.createdAt.slice(0, 10), "--item", "weekly", "--versions", versions, "--cover", "on", ...responseOption(join(dir, "report"), { run: id, date: weekly.createdAt.slice(0, 10), versions: engines })];
  try {
    run(process.execPath, [join(site, "scripts", "joint-data.ts"), join(dir, "report", "report.json"), ...facts, "--carry", carry, "--measured-run", measured.run, "--measured-date", measured.date]);
    const text = `${JSON.stringify(withRun(stamps, weekly, engines), null, 2)}\n`;
    const faults = stampFaults(readStamps(text), JSON.parse(readFileSync(dataFile(id), "utf8")) as JointData);
    if (faults.length > 0) throw new Error(faults.join(" "));
    writeFileSync(stampsFile, text);
  } catch (error) {
    for (const file of added) rmSync(file, { force: true });
    throw error;
  }
  console.log(`weekly-data: the site shows run ${id} of ${weekly.createdAt} (${versions}).`);
}

/** This function gives the text of a file of the repository at a commit. */
function fileAt(path: string, sha: string): string {
  return run("gh", ["api", "-H", "Accept: application/vnd.github.raw+json", `repos/${REPO}/contents/${path}?ref=${sha}`]);
}

/** This function gives the finished manual runs of the bench with their titles, the newest run first. */
function manualRuns(limit: number): TitledRun[] {
  return JSON.parse(run("gh", ["run", "list", "-R", REPO, "--workflow", "joint-bench.yml", "--branch", "main", "--event", "workflow_dispatch", "--status", "success", "--limit", String(limit), "--json", `${FIELDS},displayTitle`])) as TitledRun[];
}

/** This function gives the data files of the site. */
function jointFiles(): JointData[] {
  const joint = join(site, "data", "joint");
  return readdirSync(joint).filter((name) => name.endsWith(".json")).map((name) => JSON.parse(readFileSync(join(joint, name), "utf8")) as JointData);
}

/** This function gives the versions of the engines of a run, from the lock file of its commit. */
function lockEngines(source: TitledRun): Record<string, string> {
  return Object.fromEntries(Object.entries(lockVersions(fileAt("pnpm-lock.yaml", source.headSha), "packages/joint")).map(([name, version]) => [name.slice(ENGINE_SCOPE.length), version]));
}

/** This function writes the data file of a run of some pairs. The stamps do not change, because the pages show the weekly run. */
function addShort(source: TitledRun, engines: Readonly<Record<string, string>>, corpus: string, kind: "shape run" | "first run", dir: string): void {
  const id = String(source.databaseId);
  run("gh", ["run", "download", id, "-R", REPO, "-n", "joint-report", "-D", join(dir, id)]);
  const versions = Object.entries(engines).map(([name, version]) => `${name}=${version}`).join(",");
  const facts = ["--run", id, "--date", source.createdAt.slice(0, 10), "--item", kind === "shape run" ? "shapes" : kind, "--versions", versions, "--corpus", corpus, "--short", "on"];
  run(process.execPath, [join(site, "scripts", "joint-data.ts"), join(dir, id, "report.json"), ...facts]);
  console.log(`weekly-data: the site has the ${kind} ${id} of ${source.createdAt} on ${corpus} (${versions}).`);
}

/** This function writes the data file of the newest shape run, when a packer waits for a result. A run of other engines than the newest full run gives no file. */
function refreshShapes(dir: string): void {
  const files = jointFiles();
  const shape = newerShapeRun(manualRuns(20), files);
  if (shape === undefined) return console.log("weekly-data: no shape run is new.");
  const engines = lockEngines(shape);
  const fault = shapeRunFault(files, engines);
  if (fault !== undefined) return console.log(`weekly-data: the run ${shape.databaseId} gives no data, because ${fault}.`);
  addShort(shape, engines, SHAPE_CORPUS, "shape run", dir);
}

/**
 * This function writes the data file of the newest first run that gives the site data. Its corpus has no other result, so a run of older engines also counts.
 * The page shows the engines of the run next to its rows, and the counts of the coverage take only runs of one set of engines.
 */
function refreshFirst(dir: string): void {
  const first = newerFirstRun(manualRuns(100), jointFiles());
  if (first === undefined) return console.log("weekly-data: no first run gives new data.");
  addShort(first.run, lockEngines(first.run), first.corpus, "first run", dir);
}

const stamps = readStamps(readFileSync(stampsFile, "utf8"));
const old = sourceWarning(stamps, new Date());
if (old !== undefined) warn(old);
const dir = mkdtempSync(join(tmpdir(), "weekly-data-"));
try {
  const weekly = chosenRun(stamps);
  if (weekly === undefined) console.log(`weekly-data: no finished weekly run is newer than run ${stampedRun(stamps).id} of the stamps.`);
  else refresh(stamps, weekly, dir);
} catch (error) {
  warn(`The weekly run did not refresh the site, and the committed data stays. ${error instanceof Error ? error.message : String(error)}`);
}
try {
  refreshShapes(dir);
} catch (error) {
  warn(`The shape run did not refresh the site. ${error instanceof Error ? error.message : String(error)}`);
}
try {
  refreshFirst(dir);
} catch (error) {
  warn(`The first run did not refresh the site. ${error instanceof Error ? error.message : String(error)}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
