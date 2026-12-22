// This script makes the data file of the site from the report.json of one joint benchmark run (docs/SITE.md).
//
//   pnpm --filter @layout-contract/site run data:joint -- <report.json> --run <id> --date <YYYY-MM-DD> --item <id>
//        --versions highways=<v>,packing=<v> [--corpus <set>] [--cover on] [--short on]
//        [--response <response.json>]
//        [--carry <carry.json> --measured-run <id> --measured-date <YYYY-MM-DD>]
//
// It writes packages/site/data/joint/<run>.json, and it fails when the result does not pass checkJoint.
// The corpus is joint-v2 by default. Each new result adds one file. The site shows the newest result that is not short, and it marks a cover run.
// Give --short on for a run of some chosen pairs (the workflow input pairs, L132). Such a run refreshes only its own pairs.
// Give --response with the response.json of the same report to write packages/site/data/response/<run>.json too, the record of the explorer.
// Give --carry for a run that kept records of an earlier run (L147), with the id and the date of that run. The page shows both dates.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkJoint } from "../src/data.ts";
import { jointData, type RunFacts } from "../src/joint-data.ts";
import { responseFile, type ResponseFile } from "../src/response-data.ts";

const args = process.argv.slice(2).filter((a) => a !== "--");
const flags = new Map<string, string>();
const positional: string[] = [];
for (let i = 0; i < args.length; i++) {
  const arg = args[i]!;
  const value = arg.startsWith("--") ? args[++i] : undefined;
  if (!arg.startsWith("--")) positional.push(arg);
  else if (value !== undefined) flags.set(arg.slice(2), value);
}

function fail(message: string): never {
  console.error(`joint-data: ${message}`);
  process.exit(1);
}

const [reportPath] = positional;
if (reportPath === undefined) fail("give the path of a report.json.");
/** This function gives the value of an option that the script needs. An empty value stops the script too. */
function needed(key: string): string {
  const value = flags.get(key);
  if (value === undefined || value === "") fail(`give --${key}.`);
  return value;
}
const [run, date, item, pairs] = ["run", "date", "item", "versions"].map(needed) as [string, string, string, string];
if (!/^\d+$/.test(run)) fail("--run is not the id of a CI run.");
if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail("--date is not YYYY-MM-DD.");

const versions = Object.fromEntries(
  pairs
    .split(",")
    .map((pair) => {
      const [name, version] = pair.split("=");
      if (!name || !version) fail(`the version "${pair}" is not <name>=<version>.`);
      return [name.trim(), version.trim()];
    }),
);

const carryPath = flags.get("carry");
const measuredRun = flags.get("measured-run");
const measuredDate = flags.get("measured-date");
if ((carryPath === undefined) !== (measuredRun === undefined) || (carryPath === undefined) !== (measuredDate === undefined)) fail("give --carry, --measured-run and --measured-date together.");
let carry: RunFacts["carry"];
if (carryPath !== undefined && measuredRun !== undefined && measuredDate !== undefined) {
  if (!/^\d+$/.test(measuredRun)) fail("--measured-run is not the id of a CI run.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(measuredDate)) fail("--measured-date is not YYYY-MM-DD.");
  const summary = JSON.parse(readFileSync(carryPath, "utf8")) as { readonly kept: number; readonly code?: NonNullable<NonNullable<RunFacts["carry"]>["code"]> };
  if (!Number.isInteger(summary.kept)) fail(`${carryPath} has no count kept.`);
  carry = { run: measuredRun, date: measuredDate, kept: summary.kept, ...(summary.code === undefined ? {} : { code: { from: summary.code.from, to: summary.code.to, audit: summary.code.audit, upper: summary.code.upper } }) };
}

const report = JSON.parse(readFileSync(reportPath, "utf8")) as Record<string, unknown>;
const data = jointData(report, {
  run,
  date,
  item,
  corpus: flags.get("corpus") ?? "joint-v2",
  versions,
  ...(flags.get("cover") === "on" ? { cover: true } : {}),
  ...(flags.get("short") === "on" ? { short: true } : {}),
  ...(carry === undefined ? {} : { carry }),
});
const problems = checkJoint(data);
if (problems.length > 0) fail(`the result is not good: ${problems.join("; ")}`);

// The response file comes first. A bad file stops the script before it writes a result.
const responsePath = flags.get("response");
let response: ResponseFile | undefined;
if (responsePath !== undefined) {
  try {
    response = responseFile(JSON.parse(readFileSync(responsePath, "utf8")), { run: data.run, date: data.date, versions: data.versions });
  } catch (error) {
    fail(`${responsePath}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "data", "joint", `${data.run}.json`);
mkdirSync(dirname(out), { recursive: true });
const text = `${JSON.stringify(data, null, 1)}\n`;
writeFileSync(out, text);
console.log(`joint-data: wrote data/joint/${data.run}.json (${Math.round(text.length / 1024)} KB).`);
if (response !== undefined) {
  const file = join(dirname(out), "..", "response", `${data.run}.json`);
  mkdirSync(dirname(file), { recursive: true });
  const body = JSON.stringify(response);
  writeFileSync(file, body);
  console.log(`joint-data: wrote data/response/${data.run}.json (${Math.round(body.length / 1024)} KB).`);
}
