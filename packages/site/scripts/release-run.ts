// The check for a release of an engine, and for the shape run. The rules are in `src/release-run.ts` and `src/shape-run.ts`.
//   gh run list -R <repository> --workflow joint-bench.yml --branch main --limit 30 --json databaseId,event,status,conclusion,createdAt,displayTitle > runs.json
//   node scripts/release-run.ts runs.json
// It reads npm, the lock file and `data/joint/`. It prints the state of each engine, and writes `start=true` or `start=false` to GITHUB_OUTPUT.
// With no release that waits, it also writes `shape=true` or `shape=false`, and `pairs` with the pairs of the shape run.
// It starts no run. The workflow does that, so a local start of this script changes nothing. The clone needs its full history for the time of a pin.
import { execFileSync } from "node:child_process";
import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import { compareVersions, npmPublishTimes, parseVersion } from "@mark1russell7/site-pages";
import { type JointData, latestFull } from "../src/data.ts";
import { ENGINE_SCOPE } from "../src/kpi.ts";
import { type EnginePin, readBenchRuns, releaseLines, type EngineRelease, releasePlan } from "../src/release-run.ts";
import { SHAPE_CORPUS, shapeLine, shapePlan } from "../src/shape-run.ts";

/** This function writes a problem as a workflow error and stops the script. */
function stop(text: string): never {
  console.error(`::error::${text}`);
  process.exit(1);
}

const [runsFile] = process.argv.slice(2);
if (runsFile === undefined) stop("Usage: node scripts/release-run.ts <runs.json>");
const runs = readBenchRuns(JSON.parse(readFileSync(runsFile, "utf8")));
if (typeof runs === "string") stop(runs);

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
const plan = releasePlan({ releases, pins, files, runs, now });
const shape = shapePlan({ files, pins, runs, now });
for (const line of [...releaseLines(plan), shapeLine(shape)]) console.log(line);
const output = process.env["GITHUB_OUTPUT"];
if (output !== undefined) appendFileSync(output, `start=${plan.start}\nshape=${shape.start && !plan.start}\ncorpus=${SHAPE_CORPUS}\npairs=${shape.pairs.join(",")}\n`);
