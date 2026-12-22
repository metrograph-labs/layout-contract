// The compaction after the route on a corpus (`docs/JOINT-BENCH.md`, "The compaction after the route").
//
//   node scripts/compact.ts [--corpus <set>] [--pairs <id[,id]>] [--lanes <id[,id]>] [--max-boxes <n>] [--out <dir>] [--report <file>]
//       runs each pair and its compaction on each input, prints one table row for each pair, and writes <dir>/records.jsonl with --out
//   node scripts/compact.ts --from <dir> [--corpus <set>] [--report <file>]
//       reads the records of an earlier run with --out, and runs no pair
//
// With --report, it writes the report as JSON. The site reads the file `packages/site/data/joint-compact.json`. The report has no time, so the same engines give the same file.
//
// The table has ratios of the new layout to the layout of its pair: the median and the least. It has no time gate, because a time on a shared computer is not a measure.
// A pair of a plain pack has little free room between its boxes. The default pairs are thus the lane pairs `lanes-max`, with one gap for all boxes.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { LayoutRecord } from "@mark1russell7/layout-contract";
import { compactReport, compactRun, jointCorpus, laneEntries, pairRuns, SET_V2, SETS, type CompactRow, type JointSet, type RatioSpread } from "../src/index.ts";

const { values: args } = parseArgs({
  options: {
    corpus: { type: "string", default: SET_V2 },
    pairs: { type: "string", default: "rows+corners" },
    lanes: { type: "string", default: laneEntries().map((l) => l.id).filter((id) => id.startsWith("lanes-max.")).join(",") },
    "max-boxes": { type: "string", default: "60" },
    out: { type: "string" },
    from: { type: "string" },
    report: { type: "string" },
  },
});
if (!(SETS as readonly string[]).includes(args.corpus)) throw new RangeError(`The corpus is one of ${SETS.join(", ")}, not "${args.corpus}".`);
const maxBoxes = Number(args["max-boxes"]);
if (!(Number.isInteger(maxBoxes) && maxBoxes > 0)) throw new RangeError(`The option --max-boxes is an integer of 1 or more, not "${args["max-boxes"]}".`);
const list = (text: string): string[] => text.split(",").map((s) => s.trim()).filter((s) => s !== "");
const wanted = list(args.lanes);
const lanes = laneEntries().filter((l) => wanted.includes(l.id));
if (lanes.length !== wanted.length) throw new RangeError(`A lane pair of "${args.lanes}" is not an entry of laneEntries.`);

if (args.from !== undefined && args.out !== undefined) throw new RangeError("The option --from reads the records of a run, so it does not go with --out.");
if (args.out !== undefined) {
  mkdirSync(args.out, { recursive: true });
  writeFileSync(join(args.out, "records.jsonl"), "");
}

const { manifest, inputs } = jointCorpus(args.corpus as JointSet);
const rows: CompactRow[] = [];
if (args.from === undefined)
  inputs.forEach((input, i) => {
    if (input.boxes.length > maxBoxes) return;
    for (const run of pairRuns(input, manifest.inputs[i]!.cell as Readonly<Record<string, unknown>> | undefined, { pairs: list(args.pairs), lanes, corpus: args.corpus })) {
      const after = compactRun(input, run).record;
      if (args.out !== undefined) appendFileSync(join(args.out, "records.jsonl"), `${JSON.stringify(run.record)}\n${JSON.stringify(after)}\n`);
      rows.push({ base: run.record, after, boxes: input.boxes.length, shaped: input.container?.shape !== undefined });
    }
  });
else {
  // The records of a run are in twos: the record of the pair, then the record after the compaction.
  const byId = new Map(inputs.map((input) => [input.id, input]));
  const records = readFileSync(join(args.from, "records.jsonl"), "utf8").trimEnd().split("\n").map((line) => JSON.parse(line) as LayoutRecord);
  for (let i = 0; i + 1 < records.length; i += 2) {
    const [base, after] = [records[i]!, records[i + 1]!];
    const input = byId.get(base.input);
    if (input === undefined || input.hash !== base.inputHash || after.input !== base.input) throw new Error(`The record ${i} of ${args.from} is not of an input of ${args.corpus}.`);
    rows.push({ base, after, boxes: input.boxes.length, shaped: input.container?.shape !== undefined });
  }
}

const report = compactReport(args.corpus, rows);
/** This function gives the version of an engine that this package uses. */
const versionOf = (name: string): string => (JSON.parse(readFileSync(new URL(`../node_modules/@mark1russell7/${name}/package.json`, import.meta.url), "utf8")) as { readonly version: string }).version;
if (args.report !== undefined) writeFileSync(args.report, `${JSON.stringify({ ...report, versions: { packing: versionOf("packing"), highways: versionOf("highways") } })}\n`);

const cell = (s: RatioSpread): string => `${s.median.toFixed(3)}, ${s.least.toFixed(3)}`;
console.log(`${report.inputs} inputs of ${report.corpus}, with ${report.maxBoxes} boxes or fewer. ${report.skipped} layouts skipped.`);
console.log("| Pair | Inputs | Inputs with a move | Refused | `pack.area`: median, least | `joint.route.length`: median, least | Shaped containers: inputs, median `pack.area` |");
console.log("| --- | --- | --- | --- | --- | --- | --- |");
for (const p of report.pairs) console.log(`| \`${p.pair}\` | ${p.inputs} | ${p.moved} | ${p.refused} | ${cell(p.area)} | ${cell(p.length)} | ${p.shaped === undefined ? "none" : `${p.shaped.inputs}, ${p.shaped.area.toFixed(3)}`} |`);
const reasons = Map.groupBy(rows.flatMap((r) => (r.after.skipped === undefined ? [] : [r.after.skipped])), (reason) => reason);
for (const [reason, all] of reasons) console.log(`Skipped ${all.length} times: ${reason}`);
