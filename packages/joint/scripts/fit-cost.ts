// The fit of the cost model of the shard plan (`docs/JOINT-BENCH.md`, roadmap items L29 and L35). It writes `data/cost-margins.json`.
//
//   node scripts/fit-cost.ts --logs <dir> --run <run id> --commit <sha> [--corpus <set>] [--out <file>] [--terms auto|pair|lane|all]
//
// <dir> holds the logs of the `run (<i>)` jobs of one full run. One call of gh writes the logs of all jobs into one file:
//   gh run view <run id> -R metrograph-labs/layout-contract --log > <dir>/run.log
// The logs of single jobs also work, one file for each job:
//   gh api repos/metrograph-labs/layout-contract/actions/jobs/<job id>/logs > <dir>/run-<i>.log
// Each shard prints one line for each input: `<input id>: <records> records, <skipped> skipped, <wall ms> ms`.
// A shard of the sweep (`docs/SWEEP.md`) prints one line for each unit: `<input id>#<k>: ..., <pairs> pairs, <passes> lane passes`.
// The script adds the times, the pairs and the passes of the units of one input.
// The script counts the pairs and the lane passes of each input of the run:
// - A line with the counts gives them.
// - A line of the bench has PACK_ENTRIES times ROUTERS pairs (130 since L32, 195 since the space `bench-3`), and the lane pairs of `laneEntries` after them (18 pairs, 24 passes).
// The old fit of the R² lines is the model of the file <out> before the script writes it.
//
// The model: the time of an input is `pairs * pair(boxes, edges) + passes * lane(boxes, edges)` milliseconds.
// Each term has the form `base + square * boxes² / 1000 + cross * boxes * edges / 1000`.
// The coefficients are 0 or more, and they make the least sum of the squares of log(real / predicted).
// Thus the fit gives the typical input of a size, and the margin of each spec gives the spread.
// The option --terms selects the terms to fit. The other term comes from the file <out>. The default `auto`:
// - fits only the pair term when the run has no lane passes.
// - fits only the lane term when each input has the same ratio of passes to pairs. Then the run cannot split the two terms.
// - fits both terms when the ratio changes between the inputs, as in a sweep.
// The margin of a spec is the q90 of real / predicted over its seeds. The default margin is the q90 over all inputs.
// `fitCostModel` of `src/fit-cost.ts` does the fit. This script reads the logs and the old model, and writes the file.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fitCostModel, inputTimes, jointCorpus, laneEntries, lanePasses, PACK_ENTRIES, parseCliOptions, parseCostModel, parseLogText, ROUTERS, SET_V2, SETS, type CostRow, type CostTerms, type JointSet } from "../src/index.ts";

const rest = process.argv.slice(2);
const args = parseCliOptions(Object.fromEntries(["commit", "corpus", "logs", "out", "run", "terms"].map((name) => [name, {}])), rest);
const set = args["corpus"] ?? SET_V2;
const isSet = (name: string): name is JointSet => SETS.some((s) => s === name);
if (!isSet(set)) throw new RangeError(`The corpus is one of ${SETS.join(", ")}, not "${set}".`);
if (args["logs"] === undefined || args["run"] === undefined || args["commit"] === undefined) throw new RangeError("The script needs --logs, --run and --commit.");
const TERMS = ["auto", "pair", "lane", "all"] as const satisfies readonly (CostTerms | "auto")[];
const terms = TERMS.find((name) => name === (args["terms"] ?? "auto"));
if (terms === undefined) throw new RangeError(`The option --terms is auto, pair, lane or all, not "${args["terms"]}".`);
const out = args["out"] ?? "data/cost-margins.json";
const LANES = laneEntries();
const before = existsSync(out) ? parseCostModel(readFileSync(out, "utf8")) : undefined;

const logs = args["logs"];
const lines = readdirSync(logs)
  .sort()
  .flatMap((name) => parseLogText(readFileSync(join(logs, name), "utf8")))
  .filter((line) => /^joint-v\d+\//.test(line.input));
const wall = inputTimes(lines, { plain: PACK_ENTRIES.length * ROUTERS.length, lanes: LANES.length, lanePasses: lanePasses(LANES) });
const rows: CostRow[] = [];
for (const input of jointCorpus(set).inputs) {
  const w = wall.get(input.id);
  if (w !== undefined) rows.push({ id: input.id, boxes: input.boxes.length, edges: input.edges?.length ?? 0, ...w });
}
if (rows.length === 0) throw new RangeError(`The logs in ${args["logs"]} have no input of ${set}.`);

const result = fitCostModel({ rows, corpus: set, run: Number(args["run"]), commit: args["commit"], terms, ...(before === undefined ? {} : { before }) });
writeFileSync(out, JSON.stringify(result.model, null, 2) + "\n");
for (const r of result.r2) console.log(`${r.name} model, pair ${r.pair.join(", ")}, lane ${r.lane.join(", ")}: R² ${r.times.toFixed(3)}, R² of the logs ${r.logs.toFixed(3)}`);
console.log(`${result.inputs} inputs, ${result.specs} specs, the terms ${result.mode}, default margin ${result.model.default}. Wrote ${out}.`);
