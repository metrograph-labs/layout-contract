// The check for a release of an engine, for the shape run and for the first runs. The rules are in `src/release-run.ts`, `src/shape-run.ts` and `src/first-runs.ts`.
//   gh run list -R <repository> --workflow joint-bench.yml --branch main --limit 30 --json databaseId,event,status,conclusion,createdAt,displayTitle > runs.json
//   node scripts/release-run.ts runs.json [first.json ...]
// Each file `first.json` is the same list for one workflow of the first runs, with `--event workflow_dispatch --limit 200`. Without such a file, no first run starts.
// It reads npm, the lock file and `data/joint/`. It prints the state of each engine, and writes `start=true` or `start=false` to GITHUB_OUTPUT.
// It also writes `shape=true` or `shape=false`, and `pairs` with the pairs of the shape run. The release run comes before the shape run.
// It also writes `first` with the file of a workflow and `first-inputs` with its inputs as JSON, or an empty `first`.
// At most one of the three runs starts. A first run that waits takes turns with the other two, so it can start before a release run (`checkPlan`).
// It starts no run. The workflow does that, so a local start of this script changes nothing. The clone needs its full history for the time of a pin.
import { execFileSync } from "node:child_process";
import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import { compareVersions, npmPublishTimes, parseVersion } from "@mark1russell7/site-pages";
import { type JointData, latestFull } from "../src/data.ts";
import { checkPlan, FIRST_RUNS, firstLines, firstOutput } from "../src/first-runs.ts";
import { ENGINE_SCOPE } from "../src/kpi.ts";
import { type BenchRun, type EnginePin, readBenchRuns, releaseLines, type EngineRelease, releasePlan } from "../src/release-run.ts";
import { SHAPE_CORPUS, shapeLine, shapePlan } from "../src/shape-run.ts";

/** This function writes a problem as a workflow error and stops the script. */
function stop(text: string): never {
  console.error(`::error::${text}`);
  process.exit(1);
}

/** This function reads one list of runs. A bad list stops the script. */
function runsOf(path: string): BenchRun[] {
  const list = readBenchRuns(JSON.parse(readFileSync(path, "utf8")));
  return typeof list === "string" ? stop(`${path}: ${list}`) : list;
}

const [runsFile, ...firstFiles] = process.argv.slice(2);
if (runsFile === undefined) stop("Usage: node scripts/release-run.ts <runs.json> [first.json ...]");
const runs = runsOf(runsFile);

const root = new URL("../../../", import.meta.url);
const jointDir = new URL("../data/joint/", import.meta.url);
const files = readdirSync(jointDir).map((name) => JSON.parse(readFileSync(new URL(name, jointDir), "utf8")) as JointData);
const engines = Object.keys(latestFull(files)?.versions ?? {});
if (engines.length === 0) stop("The site has no full joint run, so it names no engine.");

/** This function gives the version of an engine that the joint package has. The time is that of the commit that put it in the lock file. */
function pinOf(engine: string): EnginePin {
  const name = `${ENGINE_SCOPE}${engine}`;
  const { version } = JSON.parse(readFileSync(new URL(`packages/joint/node_modules/${name}/package.json`, root), "utf8")) as { version: string };
  const times = execFileSync("git", ["log", "--format=%cI", `-S${name}@${version}`, "--", "pnpm-lock.yaml"], { cwd: root, encoding: "utf8" }).trim().split("\n");
  const since = times.at(-1);
  if (since === undefined || since === "") stop(`No commit put ${name}@${version} in the lock file. Fetch the full history.`);
  return { version, since };
}

const { times, problems } = await npmPublishTimes({ packages: engines.map((engine) => `${ENGINE_SCOPE}${engine}`) });
if (problems.length > 0) stop(`The read of npm failed: ${problems.join(" ")}`);
const releases = engines.map((engine): EngineRelease => {
  const stable = times.filter((t) => t.name === `${ENGINE_SCOPE}${engine}` && parseVersion(t.version)?.prerelease.length === 0);
  const newest = stable.sort((a, b) => compareVersions(a.version, b.version)).at(-1);
  if (newest === undefined) stop(`npm has no stable version of ${ENGINE_SCOPE}${engine}.`);
  return { engine, version: newest.version, published: newest.date };
});

const pins = Object.fromEntries(engines.map((engine) => [engine, pinOf(engine)]));
const now = new Date();
// The lists can have a run two times. The rule asks only if a run exists and how many failed, so each run counts one time.
const firstRuns = [...new Map([...runs, ...firstFiles.flatMap(runsOf)].map((run) => [run.id, run])).values()];
const plans = { release: releasePlan({ releases, pins, files, runs, now }), shape: shapePlan({ files, pins, runs, now }) };
const { release, shape, first } = checkPlan(plans, { runs: firstRuns, now }, firstFiles.length === 0 ? [] : FIRST_RUNS);
for (const line of [...releaseLines(release), shapeLine(shape), ...(firstFiles.length === 0 ? [] : firstLines(first))]) console.log(line);
const output = process.env["GITHUB_OUTPUT"];
if (output !== undefined) appendFileSync(output, `start=${release.start}\nshape=${shape.start}\ncorpus=${SHAPE_CORPUS}\npairs=${shape.pairs.join(",")}\n${firstOutput(first).join("\n")}\n`);
