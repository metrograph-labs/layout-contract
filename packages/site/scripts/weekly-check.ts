// The check of the weekly joint run. The workflow weekly-check.yml starts it. The rule is in `src/weekly-check.ts`.
//   node scripts/weekly-check.ts ids <stamps.json> <runs.json>
//     This form writes the ids of the runs whose jobs the check reads, one on each line.
//   node scripts/weekly-check.ts check <stamps.json> <runs.json> [<jobs dir>]
//     This form reads `<jobs dir>/<id>.json` for each run that has the file. It stops with exit 1 when a finding is an error.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseDataStamps } from "@mark1russell7/site-pages";
import { type JointRun, readJobs, readRuns, weeklyFindings, weeklyIds, weeklyLines } from "../src/weekly-check.ts";

const [mode, stampsFile, runsFile, jobsDir] = process.argv.slice(2);
if ((mode !== "ids" && mode !== "check") || !stampsFile || !runsFile) {
  throw new Error("Usage: node scripts/weekly-check.ts ids|check <stamps.json> <runs.json> [<jobs dir>]");
}

/** This function writes a problem as a workflow error and stops the script. */
function stop(text: string): never {
  console.error(`::error::${text}`);
  process.exit(1);
}

const parsed = parseDataStamps(JSON.parse(readFileSync(stampsFile, "utf8")));
if (!parsed.ok) stop(`The file ${stampsFile} is not good: ${parsed.faults.join(" ")}`);
const listed = readRuns(JSON.parse(readFileSync(runsFile, "utf8")));
if (typeof listed === "string") stop(listed);

if (mode === "ids") {
  for (const id of weeklyIds(parsed.stamps, listed)) console.log(id);
} else {
  const runs: JointRun[] = listed.map((run) => {
    const file = jobsDir === undefined ? undefined : join(jobsDir, `${run.id}.json`);
    if (file === undefined || !existsSync(file)) return run;
    const jobs = readJobs(JSON.parse(readFileSync(file, "utf8")));
    if (typeof jobs === "string") stop(`${file}: ${jobs}`);
    return { ...run, jobs };
  });
  const findings = weeklyFindings(parsed.stamps, runs, new Date());
  for (const line of weeklyLines(findings)) console.log(line);
  if (findings.length === 0) console.log("Each run in flight and the newest scheduled run are good.");
  if (findings.some((f) => f.level === "error")) process.exit(1);
}
