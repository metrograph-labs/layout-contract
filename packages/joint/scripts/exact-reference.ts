// The exact joint reference on small inputs (`docs/JOINT-BENCH.md`, "The exact reference on small inputs").
//
//   node scripts/exact-reference.ts [--count <n>] [--pairs <id[,id]>] [--out <file>]
//       solves the small inputs, runs the pairs on them, prints the first pairs and the last pairs, and writes the reference as JSON with --out
//
// The site reads the file `packages/site/data/joint-exact.json`. A run has no time in its data, so the same engines give the same file.
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { EXACT_COUNT, exactReference, type ReferencePair } from "../src/index.ts";

const { values: args } = parseArgs({ options: { count: { type: "string", default: String(EXACT_COUNT) }, pairs: { type: "string" }, out: { type: "string" } } });
const count = Number(args.count);
if (!(Number.isInteger(count) && count > 0)) throw new RangeError(`The option --count is an integer of 1 or more, not "${args.count}".`);
const reference = exactReference({ count, ...(args.pairs === undefined ? {} : { pairs: args.pairs.split(",").map((s) => s.trim()) }) });

/** This function gives the version of an engine that this package uses. */
const versionOf = (name: string): string => (JSON.parse(readFileSync(new URL(`../node_modules/@mark1russell7/${name}/package.json`, import.meta.url), "utf8")) as { readonly version: string }).version;
if (args.out !== undefined) writeFileSync(args.out, `${JSON.stringify({ ...reference, versions: { packing: versionOf("packing"), highways: versionOf("highways") } })}\n`);

const { best } = reference;
console.log(`${reference.inputs.length} inputs, ${reference.pairs.length} pairs.${best === undefined ? "" : ` The best pair of each input has the median ratio ${best.median.toFixed(3)}, from ${best.least.toFixed(3)} to ${best.most.toFixed(3)}.`}`);
console.log("| Pair | Inputs | Misses | Median | Least | Most | Below the grid |");
console.log("| --- | --- | --- | --- | --- | --- | --- |");
const row = (p: ReferencePair): void => console.log(`| \`${p.pair}\` | ${p.inputs} | ${p.misses} | ${p.median.toFixed(3)} | ${p.least.toFixed(3)} | ${p.most.toFixed(3)} | ${p.below} |`);
reference.pairs.slice(0, 8).forEach(row);
reference.pairs.slice(Math.max(8, reference.pairs.length - 4)).forEach(row);
