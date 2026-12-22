// The read of the cost of the sampled wrappers (`docs/WRAPPERS.md`).
//
//   node scripts/wrapper-cost.ts --out <file> [--per <configs of each wrapper>] [--seed <n>] [--packs <cap>] [--limits] [--rows <file>]
//
// The file of --out has the read. The file of --rows has a row for each config and input, with the reason of each refusal.
// With --packs, each config gets a cap of the packs (`capWrapper`). With --limits, it gets all limits of the sweep (`limitWrapper`).
import { writeFileSync } from "node:fs";
import type { StrategyConfig } from "@mark1russell7/layout-contract";
import { capWrapper, type FactorSpread, jointCorpus, limitWrapper, parseCliOptions, wrapperInputs, wrapperRead, wrapperRows } from "../src/index.ts";

const args = parseCliOptions({ per: {}, seed: {}, packs: {}, limits: { optionalValue: true }, out: {}, rows: {} }, process.argv.slice(2));
if (args["out"] === undefined) throw new Error("give --out");
const inputs = wrapperInputs(jointCorpus("joint-v2", { seeds: [1] }).inputs);
const packs = args["packs"] === undefined ? undefined : Number(args["packs"]);
const limit = args["limits"] !== undefined ? limitWrapper : packs === undefined ? undefined : (c: StrategyConfig): StrategyConfig => capWrapper(c, packs);
const rows = wrapperRows(inputs, { perWrapper: Number(args["per"] ?? 12), seed: Number(args["seed"] ?? 1), ...(limit === undefined ? {} : { limit }) });
const read = wrapperRead(rows);
writeFileSync(args["out"], `${JSON.stringify(read, null, 1)}\n`);
if (args["rows"] !== undefined) writeFileSync(args["rows"], `${JSON.stringify(rows)}\n`);

const { wrappers, ...whole } = read;
console.log(JSON.stringify(whole, null, 1));
const cell = (f: FactorSpread | undefined): string => (f === undefined ? "" : `${f.median}, ${f.max}`);
for (const w of wrappers) console.log(`| \`${w.wrapper}\` | ${w.run} of ${w.configs} | ${w.packs === undefined ? "" : `${w.packs.median}, ${w.packs.max}`} | ${cell(w.packFactor)} | ${cell(w.pairFactor)} |`);
