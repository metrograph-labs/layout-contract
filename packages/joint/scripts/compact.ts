// The compaction after the route on a corpus (`docs/JOINT-BENCH.md`, "The compaction after the route").
//
//   node scripts/compact.ts [--corpus <set>] [--pairs <id[,id]>] [--lanes <id[,id]>] [--max-boxes <n>] [--out <dir>]
//       runs each pair and its compaction on each input, prints one table row for each pair, and writes <dir>/records.jsonl with --out
//
// The table has ratios of the new layout to the layout of its pair: the median and the least. It has no time gate, because a time on a shared computer is not a measure.
// A pair of a plain pack has little free room between its boxes. The default pairs are thus the lane pairs `lanes-max`, with one gap for all boxes.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { LayoutRecord } from "@mark1russell7/layout-contract";
import { median } from "@mark1russell7/rigor-statistics";
import { compactRun, jointCorpus, laneEntries, pairRuns, SET_V2, SETS, type JointSet } from "../src/index.ts";

const { values: args } = parseArgs({
  options: {
    corpus: { type: "string", default: SET_V2 },
    pairs: { type: "string", default: "rows+corners" },
    lanes: { type: "string", default: laneEntries().map((l) => l.id).filter((id) => id.startsWith("lanes-max.")).join(",") },
    "max-boxes": { type: "string", default: "60" },
    out: { type: "string" },
  },
});
if (!(SETS as readonly string[]).includes(args.corpus)) throw new RangeError(`The corpus is one of ${SETS.join(", ")}, not "${args.corpus}".`);
const maxBoxes = Number(args["max-boxes"]);
if (!(Number.isInteger(maxBoxes) && maxBoxes > 0)) throw new RangeError(`The option --max-boxes is an integer of 1 or more, not "${args["max-boxes"]}".`);
const list = (text: string): string[] => text.split(",").map((s) => s.trim()).filter((s) => s !== "");
const wanted = list(args.lanes);
const lanes = laneEntries().filter((l) => wanted.includes(l.id));
if (lanes.length !== wanted.length) throw new RangeError(`A lane pair of "${args.lanes}" is not an entry of laneEntries.`);

/** The measures of the table: each is a ratio of the new value to the old value. */
const RATIOS = ["pack.area", "joint.route.length", "route.crossings.pairs"] as const;
/** The facts of one pair over the inputs. */
interface Row {
  readonly ratios: Record<(typeof RATIOS)[number], number[]>;
  inputs: number;
  moved: number;
  refused: number;
}
const rows = new Map<string, Row>();
const skipped = new Map<string, number>();
if (args.out !== undefined) {
  mkdirSync(args.out, { recursive: true });
  writeFileSync(join(args.out, "records.jsonl"), "");
}

const { manifest, inputs } = jointCorpus(args.corpus as JointSet);
inputs.forEach((input, i) => {
  if (input.boxes.length > maxBoxes) return;
  for (const run of pairRuns(input, manifest.inputs[i]!.cell as Readonly<Record<string, unknown>> | undefined, { pairs: list(args.pairs), lanes, corpus: args.corpus })) {
    const record: LayoutRecord = compactRun(input, run).record;
    if (args.out !== undefined) appendFileSync(join(args.out, "records.jsonl"), `${JSON.stringify(run.record)}\n${JSON.stringify(record)}\n`);
    if (record.skipped !== undefined) {
      skipped.set(record.skipped, (skipped.get(record.skipped) ?? 0) + 1);
      continue;
    }
    const row: Row = rows.get(run.record.strategy) ?? { ratios: { "pack.area": [], "joint.route.length": [], "route.crossings.pairs": [] }, inputs: 0, moved: 0, refused: 0 };
    rows.set(run.record.strategy, row);
    row.inputs += 1;
    row.refused += record.measures["compact.refused"]!;
    if (record.measures["compact.moved"]! > 0) row.moved += 1;
    for (const name of RATIOS) {
      const before = run.record.measures[name];
      if (before !== undefined && before > 0) row.ratios[name].push(record.measures[name]! / before);
    }
  }
});

console.log(`| Pair | Inputs | Inputs with a move | Refused | ${RATIOS.map((name) => `\`${name}\`: median, least`).join(" | ")} |`);
console.log(`| --- | --- | --- | --- | ${RATIOS.map(() => "---").join(" | ")} |`);
for (const [pair, row] of rows) {
  const cells = RATIOS.map((name) => (row.ratios[name].length === 0 ? "no value" : `${median(row.ratios[name]).toFixed(3)}, ${Math.min(...row.ratios[name]).toFixed(3)}`));
  console.log(`| \`${pair}\` | ${row.inputs} | ${row.moved} | ${row.refused} | ${cells.join(" | ")} |`);
}
for (const [reason, count] of skipped) console.log(`Skipped ${count} times: ${reason}`);
