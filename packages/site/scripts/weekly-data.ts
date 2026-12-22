// This script puts the data of the newest finished weekly run of the joint benchmark in the site (docs/SITE.md, L162).
//   pnpm --filter @layout-contract/site run data:weekly [-- --run <id>]
// The Pages workflow and the site check start it before the build. It needs the GitHub CLI and a token that can read the repository.
// It writes data/joint/<run>.json and data/stamps.json. With no newer run, it changes nothing.
// A failed read or a bad result gives a warning, and the committed data stays. The freshness gate then judges the age of that data.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { JointData } from "../src/data.ts";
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
const warn = (message: string): void => console.log(`${process.env["GITHUB_ACTIONS"] === "true" ? "::warning::" : "Warning: "}${message.replaceAll("\n", " ")}`);

/** This function starts a command with no shell and gives its output. A failed command throws its error text. */
function run(command: string, args: readonly string[]): string {
  const r = spawnSync(command, args, { cwd: site, encoding: "utf8", timeout: LIMIT_MS, maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`${command} ${args.slice(0, 3).join(" ")} failed: ${(r.error?.message ?? r.stderr).trim()}`);
  return r.stdout;
}

/** This function gives the run of the option `--run`, or the newest finished weekly run when it is newer than the stamps. */
function chosenRun(stamps: ReturnType<typeof readStamps>): WeeklyRun | undefined {
  const at = process.argv.indexOf("--run");
  if (at !== -1) {
    const id = process.argv[at + 1] ?? "";
    if (!/^\d+$/.test(id)) throw new RangeError("Give the option --run the id of a CI run.");
    return JSON.parse(run("gh", ["run", "view", id, "-R", REPO, "--json", FIELDS])) as WeeklyRun;
  }
  const list = run("gh", ["run", "list", "-R", REPO, "--workflow", "joint-bench.yml", "--branch", "main", "--event", "schedule", "--status", "success", "--limit", "5", "--json", FIELDS]);
  return newerRun(JSON.parse(list) as WeeklyRun[], stamps);
}

/** This function writes the data file of the run and the stamps. A fault removes the new data file, so the two files always agree. */
function refresh(stamps: ReturnType<typeof readStamps>, weekly: WeeklyRun, dir: string): void {
  const id = String(weekly.databaseId);
  const isNew = !existsSync(dataFile(id));
  run("gh", ["run", "download", id, "-R", REPO, "-n", "joint-report", "-D", join(dir, "report")]);
  run("gh", ["run", "download", id, "-R", REPO, "-n", "joint-carry-audit", "-D", join(dir, "carry")]);
  const carry = join(dir, "carry", "carry.json");
  const engines = enginesOf(JSON.parse(readFileSync(carry, "utf8")));
  // The weekly run carries from the run of the stamps at its own commit, not from the run of the stamps of this checkout.
  const source = stampedRun(readStamps(run("gh", ["api", "-H", "Accept: application/vnd.github.raw+json", `repos/${REPO}/contents/${STAMPS}?ref=${weekly.headSha}`])));
  const measured = measuredRun(source, existsSync(dataFile(source.id)) ? (JSON.parse(readFileSync(dataFile(source.id), "utf8")) as JointData) : undefined);
  const versions = Object.entries(engines).map(([name, version]) => `${name}=${version}`).join(",");
  const facts = ["--run", id, "--date", weekly.createdAt.slice(0, 10), "--item", "weekly", "--versions", versions, "--cover", "on"];
  try {
    run(process.execPath, [join(site, "scripts", "joint-data.mjs"), join(dir, "report", "report.json"), ...facts, "--carry", carry, "--measured-run", measured.run, "--measured-date", measured.date]);
    const text = `${JSON.stringify(withRun(stamps, weekly, engines), null, 2)}\n`;
    const faults = stampFaults(readStamps(text), JSON.parse(readFileSync(dataFile(id), "utf8")) as JointData);
    if (faults.length > 0) throw new Error(faults.join(" "));
    writeFileSync(stampsFile, text);
  } catch (error) {
    if (isNew) rmSync(dataFile(id), { force: true });
    throw error;
  }
  console.log(`weekly-data: the site shows run ${id} of ${weekly.createdAt} (${versions}).`);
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
} finally {
  rmSync(dir, { recursive: true, force: true });
}
