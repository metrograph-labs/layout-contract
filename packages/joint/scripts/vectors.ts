// The measure vectors that answer any objective (`docs/OBJECTIVE.md`, "The answer from stored vectors").
//
//   node scripts/vectors.ts <out.json> <date> [--maxBoxes=100]
//
// The script reads the headline inputs of the seed 1 of `joint-v2` with at most `maxBoxes` boxes, and it runs each pair of `PACKS` and `ROUTES`.
// The file holds no time, so the load of the machine does not change it.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { jointCorpus, kindOf, manifestFeatures, PACK_ENTRIES } from "../src/index.ts";
import { vectorFile } from "../src/vectors.ts";

const PACKS = ["rows", "skyline", "shelf", "shelf-best", "maxrects-bssf", "maxrects-bl", "maxrects-cp", "select", "rows-graph-bfs", "maxrects-bl-graph-bfs"];
const ROUTES = ["corners", "corners-smooth", "trunks", "shared", "sections", "steiner", "gaps", "interchanges"];
/** The features that a reader can know before the layout. */
const FEATURES = ["count", "sizes", "containerSize", "containerShape", "obstacles", "groups", "edgeDensity", "edgeShape", "ports", "spacing"];
const SET = "joint-v2";

const args = process.argv.slice(2);
const [out, date] = args.filter((a) => !a.startsWith("--"));
if (!out || !/^\d{4}-\d\d-\d\d$/.test(date ?? "")) throw new Error("Usage: node scripts/vectors.ts <out.json> <date> [--maxBoxes=100]");
const maxBoxes = Number(args.find((a) => a.startsWith("--maxBoxes="))?.slice(11) ?? 100);
if (!(maxBoxes >= 1)) throw new RangeError("maxBoxes is a number of 1 or more.");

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
const packs = PACKS.map((id) => PACK_ENTRIES.find((e) => e.id === id)!);
const start = performance.now();
const seconds = (): string => ((performance.now() - start) / 1000).toFixed(0);
const file = vectorFile(rows, { corpus: SET, date: date!, versions: { packing: version("packing"), highways: version("highways") }, packs, routers: ROUTES }, (done) => {
  if (done % 10 === 0) console.log(`${done} of ${rows.length} inputs, ${seconds()} s`);
});
writeFileSync(out, `${JSON.stringify(file)}\n`);
console.log(`${file.configs.length} configs on ${file.inputs.length} inputs in ${seconds()} s.`);
