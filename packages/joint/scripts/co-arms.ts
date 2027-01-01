// The read of the co-optimization arms against the sequential pairs (`docs/CO-OPTIMIZATION.md`).
//
//   node scripts/co-arms.ts [--corpus <set>] [--seeds 1,2,3] [--bases <id[,id]>] [--arms <id[,id]>] [--steps <n>] [--max-boxes <n>] [--out <file>]
//
// The script prints one table row for each base and arm. With `--out`, it writes the rows and the results as `joint-co/1`.
// Each value is exact, so the load of the machine does not change it. The file has no time.
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { CO_ARMS, CO_BASES, CO_SCHEMA, coMiss, coResults, type CoRow, coRows, jointCorpus, SET_V2, SETS, type JointSet } from "../src/index.ts";
import { epochName } from "./epoch-name.ts";

const { values: args } = parseArgs({
  options: {
    corpus: { type: "string", default: SET_V2 },
    seeds: { type: "string", default: "1" },
    bases: { type: "string", default: CO_BASES.map((b) => b.id).join(",") },
    arms: { type: "string", default: CO_ARMS.map((a) => a.id).join(",") },
    steps: { type: "string", default: "4000" },
    "max-boxes": { type: "string", default: "100" },
    out: { type: "string" },
  },
});
if (!(SETS as readonly string[]).includes(args.corpus)) throw new RangeError(`The corpus is one of ${SETS.join(", ")}, not "${args.corpus}".`);
const whole = (name: string, text: string): number => {
  const n = Number(text);
  if (!(Number.isInteger(n) && n > 0)) throw new RangeError(`The option --${name} is an integer of 1 or more, not "${text}".`);
  return n;
};
/** This function gives the items of a list of ids, in the order of the full list. An unknown id is an error. */
function chosen<T extends { readonly id: string }>(name: string, text: string, all: readonly T[]): T[] {
  const ids = text.split(",").map((s) => s.trim()).filter((s) => s !== "");
  const unknown = ids.filter((id) => !all.some((a) => a.id === id));
  if (unknown.length > 0) throw new RangeError(`The option --${name} does not know ${unknown.join(", ")}.`);
  return all.filter((a) => ids.includes(a.id));
}
const steps = whole("steps", args.steps);
const maxBoxes = whole("max-boxes", args["max-boxes"]);
const seeds = args.seeds.split(",").map((s) => whole("seeds", s));
const bases = chosen("bases", args.bases, CO_BASES);
const arms = chosen("arms", args.arms, CO_ARMS);
const { manifest, inputs } = jointCorpus(args.corpus as JointSet, { seeds });
const stress = new Set(manifest.inputs.filter((e) => e.stress === true).map((e) => e.id));
const taken = inputs.filter((i) => !stress.has(i.id) && coMiss(i, maxBoxes) === undefined);

const start = performance.now();
const rows: CoRow[] = [];
taken.forEach((input, i) => {
  for (const base of bases) rows.push(...coRows(input, base, arms, steps));
  if (i % 10 === 9) console.error(`${i + 1} of ${taken.length} inputs, ${((performance.now() - start) / 1000).toFixed(0)} s`);
});
const results = coResults(rows);
const ratio = (r: { readonly ratio: number; readonly low: number; readonly high: number } | undefined): string => (r === undefined ? "no value" : `${r.ratio.toFixed(3)} [${r.low.toFixed(3)}, ${r.high.toFixed(3)}]`);
console.log(`${taken.length} inputs of ${new Set(taken.map((i) => i.family)).size} families, ${steps} tries.`);
console.log("| Pair | Arm | Inputs: better, worse, equal | Families: won, lost | p (Holm) | Hard breaks: before, after | Fill | Route length | Crossings | Turn of a route | Gaps: more even, less even |");
console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
for (const r of results)
  console.log(`| \`${r.base}\` | \`${r.arm}\` | ${r.better}, ${r.worse}, ${r.tie} | ${r.wins}, ${r.losses} | ${r.pHolm.toPrecision(2)} | ${r.hard.join(", ")} | ${ratio(r.ratios["joint.fill"])} | ${ratio(r.ratios["joint.route.length"])} | ${ratio(r.ratios["route.crossings.pairs"])} | ${ratio(r.ratios["route.turn.mean"])} | ${r.gaps.join(", ")} |`);
const r6 = (x: number): number => Number(x.toPrecision(7));
if (args.out !== undefined) writeFileSync(args.out, JSON.stringify({ schema: CO_SCHEMA, epoch: epochName(args.corpus, "bench"), corpus: args.corpus, seeds, steps, maxBoxes, results, rows: rows.map((r) => ({ ...r, measures: Object.fromEntries(Object.entries(r.measures).map(([k, v]) => [k, r6(v)])) })) }) + "\n");
