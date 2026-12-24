// The staleness read of a full run (`docs/JOINT-BENCH.md`, "The staleness read"). The sample is `data/staleness-sample.json`.
//
//   node scripts/staleness.ts due
//       tells if an engine has another minor version than the full run of `packages/site/data/stamps.json`. It writes due=<true|false> and run=<id> to $GITHUB_OUTPUT
//   node scripts/staleness.ts base --records <dir> --out <file>
//       reads each records file under <dir>, and writes the results of the full run for the cases of the sample
//   node scripts/staleness.ts run --base <file> --out <file> [--shards <n> --shard <i>]
//       runs the cases on the installed engines. It leaves out each case that is over the limit in the full run. Start it two times, in two processes
//   node scripts/staleness.ts read --base <file> --first <dir> --second <dir> --out <dir>
//       joins the results, and writes reads.json, verdict.md and verdict.json (the file `packages/site/data/staleness.json` of the site). The status is 0 for `same`, 1 for `changed` and 2 for `no read`
import { appendFileSync, createReadStream, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import type { LayoutRecord } from "@mark1russell7/layout-contract";
import * as bench from "@mark1russell7/rigor-bench";
import { jointCorpus, PACK_ENTRIES, ROUTERS, runStalenessCase, STALENESS_VERDICT_SCHEMA, stalenessBase, stalenessCounts, stalenessDue, stalenessReads, type JointSet, type StalenessOutcome, type StalenessVerdictFile, type StalenessResult, type StalenessSampleFile } from "../src/index.ts";

const { positionals, values: args } = parseArgs({
  allowPositionals: true,
  options: {
    records: { type: "string" },
    base: { type: "string" },
    first: { type: "string" },
    second: { type: "string" },
    out: { type: "string" },
    shards: { type: "string", default: "1" },
    shard: { type: "string", default: "0" },
  },
});
const readJson = (path: string | URL): unknown => JSON.parse(readFileSync(path, "utf8"));
const sample = readJson(new URL("../data/staleness-sample.json", import.meta.url)) as StalenessSampleFile;

/** This function gives an option that the command needs. */
function need(name: "records" | "base" | "first" | "second" | "out"): string {
  const value = args[name];
  if (value === undefined) throw new RangeError(`The command needs the option --${name}.`);
  return value;
}
/** This function gives the files under a folder that end with `.jsonl`, in a fixed order. */
const linesFiles = (dir: string): string[] => readdirSync(dir, { recursive: true }).map(String).filter((n) => n.endsWith(".jsonl")).sort().map((n) => join(dir, n));
/** This function gives the results of a file with one JSON document on each line. */
const resultsOf = (file: string): StalenessResult[] => readFileSync(file, "utf8").split("\n").filter((l) => l !== "").map((l) => JSON.parse(l) as StalenessResult);
const lines = (results: readonly StalenessResult[]): string => results.map((r) => `${JSON.stringify(r)}\n`).join("");

/** The verdict function of `rigor-bench`. A version before its release does not have it, and the read then has no verdict. */
type VerdictOf = (cases: StalenessSampleFile["cases"], reads: ReturnType<typeof stalenessReads>["reads"], axes: { readonly rows: readonly string[]; readonly columns: readonly string[] }) => { readonly outcome: StalenessOutcome; readonly lines: readonly string[] };

/** This function gives the newest full run of the stamps of the site, and the installed version of each of its engines. */
function fullRun(): { readonly run: { readonly id: string; readonly engines: Readonly<Record<string, string>> }; readonly installed: Readonly<Record<string, string>> } {
  const stamps = readJson(new URL("../../site/data/stamps.json", import.meta.url)) as { readonly pages: readonly { readonly runs: readonly { readonly id: string; readonly engines: Readonly<Record<string, string>> }[] }[] };
  const run = stamps.pages[0]?.runs[0];
  if (run === undefined) throw new RangeError("The stamps have no full run.");
  const installed = Object.fromEntries(Object.keys(run.engines).map((name) => [name, (readJson(new URL(`../node_modules/${name}/package.json`, import.meta.url)) as { readonly version: string }).version]));
  return { run, installed };
}

async function due(): Promise<void> {
  const { run, installed } = fullRun();
  const moved = stalenessDue(run.engines, installed);
  console.log(moved.length === 0 ? `No read is due: the engines have the minor versions of run ${run.id}.` : `A read is due against run ${run.id}: ${moved.join(", ")}.`);
  const output = process.env["GITHUB_OUTPUT"];
  if (output !== undefined) appendFileSync(output, `due=${String(moved.length > 0)}\nrun=${run.id}\n`);
}

async function base(): Promise<void> {
  const out = need("out");
  const kept = new Map<string, StalenessResult>();
  const files = linesFiles(need("records"));
  // The records of a full run do not fit in the memory. So the script reads one line at a time, and keeps only the results of the sample.
  for (const file of files)
    for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
      if (line === "") continue;
      for (const result of stalenessBase(sample, [JSON.parse(line) as LayoutRecord])) kept.set(result.case, result);
    }
  const results = [...kept.values()];
  writeFileSync(out, lines(results));
  console.log(`${results.length} of ${sample.cases.length} cases have a record in ${files.length} files, ${results.filter((r) => r.over).length} of them over the limit.`);
}

async function run(): Promise<void> {
  const out = need("out");
  const [shards, shard] = [Number(args.shards), Number(args.shard)];
  if (!(Number.isInteger(shards) && Number.isInteger(shard) && shard >= 0 && shard < shards)) throw new RangeError(`The shard ${args.shard} of ${args.shards} is not a shard.`);
  const over = new Set(resultsOf(need("base")).filter((r) => r.over).map((r) => r.case));
  const { manifest, inputs } = jointCorpus(sample.corpus as JointSet);
  const byId = new Map(inputs.map((input, i) => [input.id, { input, cell: manifest.inputs[i]!.cell as Readonly<Record<string, unknown>> | undefined }]));
  writeFileSync(out, "");
  for (const item of sample.cases.filter((_, i) => i % shards === shard)) {
    if (over.has(item.case)) continue;
    const input = byId.get(item.input);
    if (input === undefined) throw new RangeError(`The corpus ${sample.corpus} has no input ${item.input}.`);
    const result = runStalenessCase(item, input, { corpus: sample.corpus });
    appendFileSync(out, lines([result]));
    console.log(`${item.row}+${item.column} on ${item.input}: ${result.skipped ?? `${Math.round(result.ms)} ms`}`);
  }
}

async function read(): Promise<void> {
  const out = need("out");
  const pass = (dir: string): StalenessResult[] => linesFiles(dir).flatMap(resultsOf);
  const found = stalenessReads(sample, resultsOf(need("base")), [pass(need("first")), pass(need("second"))]);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "reads.json"), `${JSON.stringify(found, null, 1)}\n`);
  const verdictOf = (bench as unknown as { readonly stalenessVerdict?: VerdictOf }).stalenessVerdict;
  const verdict = verdictOf?.(sample.cases, found.reads, { rows: PACK_ENTRIES.map((p) => p.id), columns: ROUTERS });
  const text = [
    "## The staleness read",
    "",
    `Outcome: **${verdict?.outcome ?? "no read"}**`,
    "",
    ...(verdict?.lines ?? ["No read: the installed `rigor-bench` has no `stalenessVerdict`. The file `reads.json` has the reads."]).map((line) => `- ${line}`),
    `- ${found.skips.length} cases are a skip in the full run and in the new run.`,
    `- ${found.measuresOnly.length} moved cases have the same placement and the same routes. Only their measures moved.`,
    "",
  ].join("\n");
  writeFileSync(join(out, "verdict.md"), text);
  const { run, installed } = fullRun();
  const file: StalenessVerdictFile = {
    schema: STALENESS_VERDICT_SCHEMA,
    run: run.id,
    engines: Object.fromEntries(Object.entries(installed).map(([name, version]) => [name.split("/").at(-1)!, version])),
    at: new Date().toISOString(),
    outcome: verdict?.outcome ?? "no read",
    ...stalenessCounts(found.reads, found.measuresOnly),
  };
  writeFileSync(join(out, "verdict.json"), `${JSON.stringify(file, null, 2)}\n`);
  console.log(text);
  process.exitCode = verdict?.outcome === "same" ? 0 : verdict?.outcome === "changed" ? 1 : 2;
}

const COMMANDS: Readonly<Record<string, () => Promise<void>>> = { due, base, run, read };
const command = COMMANDS[positionals[0] ?? ""];
if (command === undefined) throw new RangeError(`The command is one of ${Object.keys(COMMANDS).join(", ")}.`);
await command();
