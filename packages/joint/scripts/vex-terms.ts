// The cost of one Vex term in the evaluator of an objective, on the records of a run (`docs/OBJECTIVE.md`, "The cost of a formula").
//
//   node scripts/vex-terms.ts --records <dir> [--rounds 12] [--inputs 5] [--out <file>]
//
// <dir> has the `.jsonl` files of a run of the joint bench. The script prints a table, and it writes the read to <file>.
// It exits with 1 when a ranking is over the limit, or when the noise of the run lets the read decide nothing. The times need a quiet machine, so start it in CI.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type LayoutRecord, type MeasureSurvey, surveyEntries } from "@mark1russell7/layout-contract";
import { parseCliOptions } from "../src/index.ts";
import { vexCostMarkdown, vexCostRead } from "../src/vex-terms-bench.ts";

const args = parseCliOptions({ records: {}, rounds: { type: "integer", min: 6 }, inputs: { type: "integer", min: 1 }, out: {} }, process.argv.slice(2));
const dir = args["records"];
if (dir === undefined) throw new RangeError("The script needs --records <dir>.");
const records: LayoutRecord[] = [];
for (const name of readdirSync(dir, { recursive: true }).map(String).sort())
  if (name.endsWith(".jsonl")) for (const line of readFileSync(join(dir, name), "utf8").split("\n")) if (line.trim() !== "") records.push(JSON.parse(line) as LayoutRecord);
const survey = JSON.parse(readFileSync(new URL("../../../docs/measure-survey.json", import.meta.url), "utf8")) as MeasureSurvey;
const read = vexCostRead(records, { registry: surveyEntries(survey), rounds: Number(args["rounds"] ?? 12), inputs: Number(args["inputs"] ?? 5) });
console.log(vexCostMarkdown(read));
if (args["out"] !== undefined) writeFileSync(args["out"], JSON.stringify(read, null, 2) + "\n");
if (read.verdict.outcome !== "within") process.exitCode = 1;
