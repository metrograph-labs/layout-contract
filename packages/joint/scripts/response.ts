// The record `response-records/1` of a joint run, for the explorer of the site (`docs/JOINT-BENCH.md`, roadmap item L104).
//
//   node scripts/response.ts --records <dir> --corpus <corpus.json> --out <file> [--run <id>] [--seeds <n>] [--folds <n>]
//   node scripts/response.ts --records <dir> --corpus <corpus.json> --out <file> --report on
//
// `--report on` writes the file `response.json` of a report: the stated sample with its fit, as `bench.ts analyze` writes it. It is for a run whose report has none.
//
// <dir> holds the files records-<shard>.jsonl of the run, and the files prior-<n>.jsonl that a resume or a carry keeps, in any folder below it.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { heldOutError, type ResponseRecord } from "@mark1russell7/rigor-statistics";
import { fitJointResponse, isRunRecordFile, jointResponseData, jointResponseFile, jointResponseTerms, readRunRecords, responseRow, type JointManifest, type JointResponseRow } from "../src/index.ts";

const { values } = parseArgs({ options: { records: { type: "string" }, corpus: { type: "string" }, out: { type: "string" }, run: { type: "string" }, seeds: { type: "string" }, folds: { type: "string" }, report: { type: "string" } } });
if (!values.records || !values.corpus || !values.out) throw new Error("Usage: node scripts/response.ts --records <dir> --corpus <corpus.json> --out <file> [--run <id>] [--seeds <n>] [--folds <n>] [--report on]");
if (values.report === "on" && [values.run, values.seeds, values.folds].some((v) => v !== undefined)) throw new Error("The file of a report has its own sample and folds. Leave out --run, --seeds and --folds.");

const files = readdirSync(values.records, { recursive: true, encoding: "utf8" }).filter(isRunRecordFile);
if (files.length === 0) throw new Error(`The folder ${values.records} has no records.`);
/** The getter reads one file at a time, because the records of a weekly run have 700 MB of text. */
const lazy = (name: string): { readonly name: string; readonly text: string } => ({
  name,
  get text() {
    return readFileSync(join(values.records!, name), "utf8");
  },
});
const rows = readRunRecords<JointResponseRow>(files.map(lazy), responseRow);
const manifest = JSON.parse(readFileSync(values.corpus, "utf8")) as JointManifest;
mkdirSync(dirname(values.out), { recursive: true });

if (values.report === "on") {
  const file = jointResponseFile(rows, manifest);
  writeFileSync(values.out, JSON.stringify(file));
  console.log(`response.json: ${file.sample.points} of ${file.sample.of} records, ${file.sample.specs} specs.`);
  printErrors(file.record);
  process.exit();
}

const name = values.run === undefined ? manifest.corpus : `${manifest.corpus}, run ${values.run}`;
const data = jointResponseData(rows, manifest, { name, ...(values.seeds === undefined ? {} : { seeds: Number(values.seeds) }) });
const start = performance.now();
const record = fitJointResponse(data, values.folds === undefined ? {} : { folds: Number(values.folds) });
const seconds = (performance.now() - start) / 1000;

const text = JSON.stringify(record);
writeFileSync(values.out, text);
const pairs = new Set(data.points.map((point) => `${point.values["pack"]}+${point.values["router"]}`)).size;
const products = jointResponseTerms(data).filter((term) => term.length === 2 && term[0]?.dimension === "pack").length;
console.log(`${rows.length} records, ${data.points.length} points, ${data.dimensions.length} dimensions, ${pairs} pairs, ${products} products of a pack and a router, ${text.length} bytes. The fit took ${seconds.toFixed(1)} s.`);
printErrors(record);

/** This function prints the held-out error of each measure. */
function printErrors(fitted: ResponseRecord): void {
  for (const model of fitted.models) {
    const error = heldOutError(fitted, model.measure);
    console.log(`${model.measure}: the fit misses by ${error.mae.toPrecision(3)}, the mean misses by ${error.baselineMae.toPrecision(3)}.`);
  }
}
