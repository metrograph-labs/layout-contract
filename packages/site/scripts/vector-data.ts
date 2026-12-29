// This script puts the measure vectors of the newest finished run of `vectors.yml` in the site (docs/OBJECTIVE.md, "The refresh of the site").
//   node packages/site/scripts/vector-data.ts [--data <folder>]
// The build of the site starts it (.github/site.json). It needs the GitHub CLI and a token that can read the repository.
// It writes the file of data/vectors/, so the page "Your objective" reads the new vectors with no commit. With no newer run, it changes nothing.
// It also prints the count of the page: in how many of the named objectives the prediction beats one pair for all inputs.
// A failed read or a bad file gives a warning, and the shown file stays.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { readVectorFile, type VectorFile } from "@layout-contract/joint/browser";
import survey from "../../../docs/measure-survey.json" with { type: "json" };
import type { MeasureSurvey } from "@mark1russell7/layout-contract";
import { objectiveSurvey, registryOf } from "../src/objectives.ts";
import { newerVectorRuns, vectorCheck, vectorCount } from "../src/vector-data.ts";
import { SOURCE_DAYS, type WeeklyRun } from "../src/weekly-data.ts";

const REPO = process.env["GITHUB_REPOSITORY"] ?? "metrograph-labs/layout-contract";
/** The time limit of one command, in milliseconds. The file of a run has some megabytes. */
const LIMIT_MS = 120_000;
/** The most runs that one start downloads. */
const MOST_RUNS = 3;
const DAY_MS = 86_400_000;

const { values } = parseArgs({ options: { data: { type: "string" } } });
const folder = values.data ?? fileURLToPath(new URL("../data/vectors/", import.meta.url));
const warn = (message: string): void => console.log(`${process.env["GITHUB_ACTIONS"] === "true" ? "::warning::" : "Warning: "}${message.replaceAll("\n", " ")}`);
const textOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** This function starts the GitHub CLI with no shell and gives its output. A failed command throws its error text. */
function gh(args: readonly string[]): string {
  const r = spawnSync("gh", args, { encoding: "utf8", timeout: LIMIT_MS, maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`gh ${args.slice(0, 2).join(" ")} failed: ${(r.error?.message ?? r.stderr).trim()}`);
  return r.stdout;
}

/** This function gives the one file of the folder with its path. */
function shownFile(): { readonly path: string; readonly file: VectorFile } {
  const names = readdirSync(folder).filter((name) => name.endsWith(".json"));
  if (names.length !== 1) throw new Error(`The folder ${folder} has ${names.length} files of vectors, not 1.`);
  const path = join(folder, names[0]!);
  const file = readVectorFile(JSON.parse(readFileSync(path, "utf8")));
  if (Array.isArray(file)) throw new Error(`The file ${path} is not good: ${file.join(" ")}`);
  return { path, file };
}

/** This function writes the file of the newest good run. A bad run gives a warning, and the run before it is next. */
function refresh(shown: ReturnType<typeof shownFile>, registry: ReturnType<typeof registryOf>, dir: string): string | undefined {
  const list = gh(["run", "list", "-R", REPO, "--workflow", "vectors.yml", "--branch", "main", "--event", "workflow_dispatch", "--status", "success", "--limit", "20", "--json", "databaseId,createdAt,headSha,url"]);
  for (const run of newerVectorRuns(JSON.parse(list) as WeeklyRun[], shown.file).slice(0, MOST_RUNS)) {
    const id = String(run.databaseId);
    try {
      gh(["run", "download", id, "-R", REPO, "-n", "vectors", "-D", join(dir, id)]);
      const check = vectorCheck(shown.file, JSON.parse(readFileSync(join(dir, id, `${shown.file.corpus}.json`), "utf8")), registry);
      if ("faults" in check) throw new Error(check.faults.join(" "));
      writeFileSync(shown.path, `${JSON.stringify(check.file)}\n`);
      console.log(`vector-data: the page has the vectors of run ${id} of ${run.createdAt}: ${check.file.configs.length} pairs on ${check.file.inputs.length} inputs.`);
      if (Date.now() - Date.parse(run.createdAt) > SOURCE_DAYS * DAY_MS) warn(`The run ${id} of the vectors is more than ${SOURCE_DAYS} days old, and GitHub removes its file after 90 days. Start this script on your computer and commit the file.`);
      return check.count;
    } catch (error) {
      warn(`The run ${id} gives the page no vectors. ${textOf(error)}`);
    }
  }
  return undefined;
}

const shown = shownFile();
const registry = registryOf(objectiveSurvey(survey as unknown as MeasureSurvey));
const dir = mkdtempSync(join(tmpdir(), "vector-data-"));
let count: string | undefined;
try {
  count = refresh(shown, registry, dir);
} catch (error) {
  warn(`The runs of the vectors are not known, and the shown file stays. ${textOf(error)}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
if (count === undefined) console.log(`vector-data: the page keeps the vectors of ${shown.file.date}: ${shown.file.configs.length} pairs on ${shown.file.inputs.length} inputs.`);
console.log(`vector-data: ${count ?? vectorCount(shown.file, registry)}`);
