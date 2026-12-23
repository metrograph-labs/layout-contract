// The read of the learned selector over the pair (`docs/SELECTOR.md`).
//
//   node scripts/selector.ts <state.json> <out file>
import { readFileSync, writeFileSync } from "node:fs";
import { jointCorpus, nightSelector, type SweepState } from "../src/index.ts";

const [stateFile, out] = process.argv.slice(2);
if (stateFile === undefined || out === undefined) throw new Error("Usage: node scripts/selector.ts <state.json> <out file>");
const state = JSON.parse(readFileSync(stateFile, "utf8")) as SweepState;
const { inputs, manifest } = jointCorpus(state.corpus as Parameters<typeof jointCorpus>[0], {});
const start = performance.now();
const { read, line } = nightSelector({ state, manifest, inputs });
if (read === undefined) throw new Error(line);
writeFileSync(out, JSON.stringify(read, null, 2) + "\n");
console.log(`${line} ${((performance.now() - start) / 1000).toFixed(1)} s.`);
