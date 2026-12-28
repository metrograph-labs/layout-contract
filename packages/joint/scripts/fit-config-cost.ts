// The fit of the cost factors of the configs of the sweep (`docs/SWEEP.md`, "The cost factors of the configs"). It writes `data/config-cost.json`.
//
//   node scripts/fit-config-cost.ts --records <dir> --state <state.json> --plans <plan.json>,<plan.json> --run <run id> --night <date> [--out <file>]
//
// <dir> holds the artifacts `sweep-records-<round>-<shard>` of one run of `sweep.yml`. One call of gh downloads them:
//   gh run download <run id> -R metrograph-labs/layout-contract -p "sweep-records-*" -D <dir>
// The records give the times, and the files `shard-<round>-<shard>.json` give the real minutes of each shard.
// <state.json> is the state of the last round of the run (the artifact `sweep-night-2`). It gives the corpus, and the config of a record that no plan has.
// The plans are the `plan.json` files of the rounds of the run (the artifacts `sweep-night-1` and `sweep-night-2`). They give the run of each config.
// `fitConfigCost` does the fit. `costScale` of `sweep.ts` uses its scale until the sweep has shards of the new model.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { configRun, costRecordsOf, fitConfigCost, jobCost, jointCorpus, parseCliOptions, runsOfPlans, spaceOfState, type CostRecord, type FitPlan, type FitShard, type TimedRecord } from "../src/index.ts";

const args = parseCliOptions(Object.fromEntries(["night", "out", "plans", "records", "run", "state"].map((name) => [name, {}])), process.argv.slice(2));
for (const name of ["records", "state", "plans", "run", "night"]) if (args[name] === undefined) throw new Error(`give --${name}`);
const out = args["out"] ?? "data/config-cost.json";

const state = JSON.parse(readFileSync(args["state"]!, "utf8")) as { epoch: string; corpus: Parameters<typeof jointCorpus>[0]; configs: Record<string, { config: Parameters<typeof configRun>[0] }> };
const space = spaceOfState(state);
const plans = args["plans"]!.split(",").map((file) => JSON.parse(readFileSync(file, "utf8")) as FitPlan);
const runOf = runsOfPlans(plans, (id) => (state.configs[id] === undefined ? undefined : configRun(state.configs[id].config, space)));

const records: CostRecord[] = [];
const shards: FitShard[] = [];
for (const dir of readdirSync(args["records"]!)) {
  for (const file of readdirSync(join(args["records"]!, dir))) {
    const text = readFileSync(join(args["records"]!, dir, file), "utf8");
    if (file.startsWith("shard-") && file.endsWith(".json")) shards.push(JSON.parse(text) as FitShard);
    if (!(file.startsWith("records-") && file.endsWith(".jsonl"))) continue;
    records.push(...costRecordsOf(text.split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line) as TimedRecord), runOf));
  }
}

const { manifest, inputs: corpus } = jointCorpus(state.corpus);
const inputs = new Map(manifest.inputs.map((e, i) => [e.id, { spec: e.id.replace(/\/s\d+$/, ""), boxes: corpus[i]!.boxes.length, edges: corpus[i]!.edges?.length ?? 0 }]));
const model = fitConfigCost({
  run: Number(args["run"]),
  night: args["night"]!,
  records,
  shards,
  plans,
  job: (id, input) => {
    const c = runOf(id);
    // The cost without the factors: the run without its pack entry and its router.
    return { base: jobCost({ passes: c.passes, ...(c.iter === undefined ? {} : { iter: c.iter }) }, inputs.get(input)!), pack: c.pack, router: c.router };
  },
});
writeFileSync(out, JSON.stringify(model, null, 2) + "\n");
console.log(`${records.length} records, ${shards.length} shards, ${Object.keys(model.pack).length} pack entries, ${Object.keys(model.router).length} routers, level ${model.level}, scale ${model.scale}. Wrote ${out}.`);
