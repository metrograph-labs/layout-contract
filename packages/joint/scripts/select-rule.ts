// The select rule from the joint records (`docs/JOINT-BENCH.md`, "The learned select rule").
//
//   outcomes [--corpus joint-v2] [--seeds 1,2,3,4,5,6] [--routers corners,portfolio] [--min-boxes <n>] [--max-boxes <n>] --out <file.jsonl>
//       packs and routes each input with the members of `select`, and adds one JSON line for each input. It skips the inputs that the file has.
//   learn --outcomes <file.jsonl[,file.jsonl]>
//       writes data/select-outcomes.json and data/select-rule.json, and prints the reads
//   learn
//       learns the rule again from data/select-outcomes.json
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { SELECT_TABLE } from "@mark1russell7/packing";
import { jointCorpus, PACK_ENTRIES, runInput, SET_V2, SETS, type JointSet } from "../src/index.ts";
import { HELD_OUT_SEEDS, learnSelectRule, SELECT_OUTCOMES_SCHEMA, SELECT_RULE_MEMBERS, selectOutcome, TRAIN_SEEDS, type SelectOutcome, type SelectOutcomes, type SelectRead } from "../src/select-rule.ts";

const [command, ...rest] = process.argv.slice(2);
const args: Record<string, string> = {};
for (let i = 0; i < rest.length; i += 2) args[rest[i]!.replace(/^--/, "")] = rest[i + 1] ?? "";
const list = (text: string): string[] => text.split(",").filter((x) => x !== "");
const dataFile = (name: string): URL => new URL(`../data/${name}`, import.meta.url);

/** This function gives the version of an engine that this package uses. */
const versionOf = (name: string): string => (JSON.parse(readFileSync(new URL(`../node_modules/@mark1russell7/${name}/package.json`, import.meta.url), "utf8")) as { version: string }).version;

/** This function reads the rows of a `.jsonl` file. A file that does not exist has no rows. */
function rowsOf(file: string): SelectOutcome[] {
  return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter((l) => l !== "").map((l) => JSON.parse(l) as SelectOutcome) : [];
}

/** This function gives one line about a read. */
function lineOf(name: string, read: SelectRead): string {
  const text = (v: { misses: number; score: number }): string => `${v.misses} misses, score ${v.score.toFixed(4)}`;
  const singles = Object.entries(read.single).map(([id, v]) => `${id}: ${text(v)}`);
  return `${name} (${read.inputs} inputs): learned ${text(read.learned)}; current ${text(read.current)}; ${singles.join("; ")}; oracle ${text(read.oracle)}; gain ${read.gain.mean.toFixed(4)} [${read.gain.lo.toFixed(4)}, ${read.gain.hi.toFixed(4)}]`;
}

if (command === "outcomes") {
  const set = (args["corpus"] ?? SET_V2) as JointSet;
  if (!SETS.includes(set)) throw new RangeError(`The corpus is one of ${SETS.join(", ")}, not "${set}".`);
  const out = args["out"];
  if (!out) throw new Error("The command outcomes needs --out <file.jsonl>.");
  const seeds = args["seeds"] === undefined ? [...TRAIN_SEEDS, ...HELD_OUT_SEEDS] : list(args["seeds"]).map(Number);
  const routers = list(args["routers"] ?? "corners,portfolio");
  const min = Number(args["min-boxes"] ?? 0);
  const max = Number(args["max-boxes"] ?? Number.MAX_SAFE_INTEGER);
  const packs = PACK_ENTRIES.filter((e) => SELECT_RULE_MEMBERS.includes(e.id));
  const done = new Set(rowsOf(out).map((r) => r.input));
  const { manifest, inputs } = jointCorpus(set, { seeds });
  for (const [i, input] of inputs.entries()) {
    if (done.has(input.id) || input.boxes.length < min || input.boxes.length > max) continue;
    const entry = manifest.inputs[i]!;
    const records = runInput(input, entry.cell as unknown as Readonly<Record<string, unknown>>, { packs, routers, repeat: 1, freeRoutes: true, corpus: set });
    const about = { id: input.id, seed: input.seed ?? 0, spec: input.id.replace(/\/s\d+$/, ""), kind: "", cell: {}, ...(entry.stress === true ? { stress: true } : {}) };
    appendFileSync(out, `${JSON.stringify(selectOutcome(input, about, records, routers))}\n`);
  }
} else if (command === "learn") {
  const from = args["outcomes"];
  const outcomes: SelectOutcomes =
    from === undefined
      ? (JSON.parse(readFileSync(dataFile("select-outcomes.json"), "utf8")) as SelectOutcomes)
      : { schema: SELECT_OUTCOMES_SCHEMA, corpus: args["corpus"] ?? SET_V2, versions: { packing: versionOf("packing"), highways: versionOf("highways") }, rows: list(from).flatMap(rowsOf).sort((a, b) => (a.input < b.input ? -1 : a.input > b.input ? 1 : 0)) };
  const rule = learnSelectRule(outcomes, SELECT_TABLE);
  if (from !== undefined) writeFileSync(dataFile("select-outcomes.json"), `${JSON.stringify({ ...outcomes, rows: [] }).replace(/"rows":\[\]\}$/, "")}"rows":[\n${outcomes.rows.map((r) => JSON.stringify(r)).join(",\n")}\n]}\n`);
  writeFileSync(dataFile("select-rule.json"), `${JSON.stringify(rule, null, 2)}\n`);
  for (const name of ["train", "heldOut", "stress", "newSpecs"] as const) console.log(lineOf(name, rule[name]));
  console.log(`verdict: ${rule.verdict}\n${JSON.stringify(rule.table)}`);
} else {
  throw new Error("Usage: node scripts/select-rule.ts outcomes --out <file.jsonl> | learn [--outcomes <file.jsonl>]");
}
