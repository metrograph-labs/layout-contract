// The read of the optimizer on each kind of input (`docs/OPTIMIZER.md`, "The kinds of input").
//
//   node scripts/optimizer-kinds.ts [--corpus <set>] [--seeds 1,2,3] [--starts <id[,id]>] [--min-boxes <n>] [--max-boxes <n>]
//
// The script prints one table row for each kind and start. It has no router, and the stress inputs do not count.
// The hash reads all the layouts of a row. Two commits with the same hash give the same layouts. Only the column of the time depends on the machine.
import { parseArgs } from "node:util";
import { type LayoutInput, outputHash, packHard, type PackOutput } from "@mark1russell7/layout-contract";
import { jointCorpus, optimizePack, PACK_ENTRIES, packEntry, packInputOf, readsLinks, SET_V2, SETS, type JointSet } from "../src/index.ts";

const { values: args } = parseArgs({
  options: {
    corpus: { type: "string", default: SET_V2 },
    seeds: { type: "string", default: "" },
    starts: { type: "string", default: "rows,maxrects-cp,select" },
    "min-boxes": { type: "string", default: "0" },
    "max-boxes": { type: "string", default: "120" },
  },
});
if (!(SETS as readonly string[]).includes(args.corpus)) throw new RangeError(`The corpus is one of ${SETS.join(", ")}, not "${args.corpus}".`);
const whole = (name: string, text: string, least = 1): number => {
  const n = Number(text);
  if (!(Number.isInteger(n) && n >= least)) throw new RangeError(`The option --${name} is an integer of ${least} or more, not "${text}".`);
  return n;
};
const [least, most] = [whole("min-boxes", args["min-boxes"], 0), whole("max-boxes", args["max-boxes"])];
const starts = args.starts.split(",").map((id) => {
  const entry = PACK_ENTRIES.find((p) => p.id === id);
  if (entry === undefined) throw new RangeError(`The option --starts does not know ${id}.`);
  return entry;
});
const { manifest, inputs } = jointCorpus(args.corpus as JointSet, args.seeds === "" ? {} : { seeds: args.seeds.split(",").map((s) => whole("seeds", s)) });
const stress = new Set(manifest.inputs.filter((e) => e.stress === true).map((e) => e.id));

/** The kinds of an input, with the word `plain` for an input with none. */
function kindOf({ container, obstacles = [], pairGaps = [], boxes }: LayoutInput): string {
  const kinds = [
    ["shape", container?.shape !== undefined],
    ["obstacles", obstacles.length > 0],
    ["pair gaps", pairGaps.length > 0],
    ["anchors", boxes.some((b) => b.anchor !== undefined)],
    ["parents", boxes.some((b) => b.parent !== undefined)],
  ] as const;
  return kinds.flatMap(([kind, has]) => (has ? [kind] : [])).join(" and ") || "plain";
}

interface Row {
  readonly moved: boolean;
  readonly broke: boolean;
  readonly energy: readonly [number, number];
  readonly ms: number;
  readonly hash: string;
}
const rows = new Map<string, Row[]>();
for (const input of inputs) {
  if (stress.has(input.id) || input.boxes.length < least || input.boxes.length > most) continue;
  const breaks = (output: PackOutput): number => Object.values(packHard(input, output)).reduce((sum, n) => sum + n, 0);
  for (const entry of starts) {
    const start = packEntry(entry, packInputOf(input, { links: readsLinks(entry) }), input.seed ?? 0);
    const from = performance.now();
    const { output, start: first, end } = optimizePack(input, start);
    const ms = performance.now() - from;
    const key = `${kindOf(input)} | ${entry.id}`;
    rows.set(key, [...(rows.get(key) ?? []), { moved: output !== start, broke: breaks(output) > breaks(start), energy: [first.total, end.total], ms, hash: outputHash(output.placements) }]);
  }
}
const mean = (values: readonly number[]): string => (values.reduce((sum, v) => sum + v, 0) / values.length).toFixed(2);
console.log("| Kind | Start | Runs | Boxes moved | More hard breaks | Energy of the start | Energy of the result | Longest run (s) | Hash |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
for (const [key, all] of [...rows].sort(([a], [b]) => (a < b ? -1 : 1))) {
  const cells = [all.length, all.filter((r) => r.moved).length, all.filter((r) => r.broke).length, mean(all.map((r) => r.energy[0])), mean(all.map((r) => r.energy[1])), (Math.max(...all.map((r) => r.ms)) / 1000).toFixed(1), outputHash(all.map((r) => r.hash)).slice(0, 16)];
  console.log(`| ${key} | ${cells.join(" | ")} |`);
}
