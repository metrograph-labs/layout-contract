// The measure vectors that answer any objective (`docs/OBJECTIVE.md`, "The answer from stored vectors").
//
//   node scripts/vectors.ts --out <file.json> --date <YYYY-MM-DD> [--set first] [--maxBoxes 100] [--part 1/8]
//   node scripts/vectors.ts --out <file.json> --merge <folder of the parts> [--set first] [--maxBoxes 100]
//
// The script reads the headline inputs of the seed 1 of `joint-v2`, and it runs each pair of the set (`src/vector-sets.ts`).
// With `--part`, it runs one part of the inputs. With `--merge`, it joins the parts into one file and runs nothing.
// The file holds no time, so the load of the machine does not change it.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { parseCliOptions } from "../src/cli-options.ts";
import { jointCorpus, kindOf, manifestFeatures, PACK_ENTRIES } from "../src/index.ts";
import { mergeVectorFiles, partOf, readPart, VECTOR_SETS, type VectorSet } from "../src/vector-sets.ts";
import { vectorFile } from "../src/vectors.ts";

/** The features that a reader can know before the layout. */
const FEATURES = ["count", "sizes", "containerSize", "containerShape", "obstacles", "groups", "edgeDensity", "edgeShape", "ports", "spacing"];
const SET = "joint-v2";

const args = parseCliOptions({ out: {}, date: {}, set: { choices: Object.keys(VECTOR_SETS) }, maxBoxes: { type: "integer", min: 1 }, part: {}, merge: {} }, process.argv.slice(2));
const { out, date, merge } = args;
if (out === undefined || (merge === undefined && !/^\d{4}-\d\d-\d\d$/.test(date ?? ""))) throw new Error("The script needs --out <file.json>, and --date <YYYY-MM-DD> or --merge <folder>.");
const set: VectorSet = VECTOR_SETS[(args["set"] ?? "first") as keyof typeof VECTOR_SETS];
const maxBoxes = Number(args["maxBoxes"] ?? set.maxBoxes);

const require = createRequire(import.meta.url);
const version = (name: string): string => (JSON.parse(readFileSync(require.resolve(`@mark1russell7/${name}/package.json`), "utf8")) as { version: string }).version;
const { manifest, inputs } = jointCorpus(SET, { seeds: [1] });
const entries = new Map(manifest.inputs.map((e) => [e.id, e]));
const featuresOf = manifestFeatures(manifest);
const rows = inputs
  .filter((i) => i.boxes.length <= maxBoxes && entries.get(i.id!)!.stress !== true)
  .map((input) => {
    const cell = featuresOf(input.id!)!;
    return { input, cell: entries.get(input.id!)!.cell as Readonly<Record<string, unknown>>, features: { board: kindOf(input.id!), ...Object.fromEntries(FEATURES.flatMap((f) => (cell[f] === undefined ? [] : [[f, cell[f]]]))) } };
  });
if (merge === undefined) {
  const mine = partOf(rows, (r) => r.input.boxes.length, readPart(args["part"] ?? "1/1"));
  // A run with no part keeps the order of the corpus.
  const chosen = rows.filter((r) => mine.includes(r));
  const packs = set.packs.map((id) => PACK_ENTRIES.find((e) => e.id === id)!);
  const start = performance.now();
  const seconds = (): string => ((performance.now() - start) / 1000).toFixed(0);
  const file = vectorFile(chosen, { corpus: SET, date: date!, versions: { packing: version("packing"), highways: version("highways") }, packs, routers: set.routers }, (done) => {
    if (done % 10 === 0) console.log(`${done} of ${chosen.length} inputs, ${seconds()} s`);
  });
  writeFileSync(out, `${JSON.stringify(file)}\n`);
  console.log(`${file.configs.length} configs on ${file.inputs.length} inputs in ${seconds()} s.`);
} else {
  const parts = readdirSync(merge).filter((f) => f.endsWith(".json")).sort();
  const file = mergeVectorFiles(parts.map((f) => JSON.parse(readFileSync(join(merge, f), "utf8")) as unknown), rows.map((r) => r.input.id!));
  writeFileSync(out, `${JSON.stringify(file)}\n`);
  console.log(`${file.configs.length} configs on ${file.inputs.length} inputs from ${parts.length} parts.`);
}
