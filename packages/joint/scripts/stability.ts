// The stability read of an epoch (`docs/SWEEP.md`, "Efficacy maps").
//
//   node scripts/stability.ts <state.json> <out.json> [--maxBoxes=100] [--configs=<efficacy.json>] [--seed=1]
//
// The script reads the headline inputs of the seed 1 with at most `maxBoxes` boxes. Each input gives one change pair: the input without one box, and the input.
// Each config packs and routes the two inputs, and the file has the two joint stability measures of each pair.
// With `--configs`, the read has the configs that the map names in its report and in its front of all inputs. Without it, the read has each config of the state with values.
// The values are exact, so the load of the machine does not change them. The engines of the read must be the engines of the epoch, so the script stops for another epoch name.
import { readFileSync, writeFileSync } from "node:fs";
import { jointCorpus, spaceNameOf, spaceOfState, stabilityOfInput, STABILITY_SCHEMA, type EfficacyMap, type JointSet, type StabilityRead, type SweepState } from "../src/index.ts";
import { epochName } from "./epoch-name.ts";

const args = process.argv.slice(2);
const [stateFile, out] = args.filter((a) => !a.startsWith("--"));
const option = (name: string): string | undefined => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
if (!stateFile || !out) throw new Error("Usage: node scripts/stability.ts <state.json> <out.json> [--maxBoxes=100] [--configs=<efficacy.json>] [--seed=1]");
const maxBoxes = Number(option("maxBoxes") ?? 100);
const seed = Number(option("seed") ?? 1);
if (!(maxBoxes >= 2) || !Number.isInteger(seed)) throw new RangeError("maxBoxes is a number of 2 or more, and seed is an integer.");

const state = JSON.parse(readFileSync(stateFile, "utf8")) as SweepState;
const own = epochName(state.corpus, spaceNameOf(state));
if (state.epoch !== own) throw new Error(`The state is of the epoch ${state.epoch}, and the engines of this package make the epoch ${own}.`);
const mapFile = option("configs");
const map = mapFile === undefined ? undefined : (JSON.parse(readFileSync(mapFile, "utf8")) as EfficacyMap);
if (map !== undefined && map.epoch !== state.epoch) throw new Error(`The map ${mapFile} is of the epoch ${map.epoch}, and the state is of the epoch ${state.epoch}. The two are of one epoch.`);
const front = map?.fronts.find((f) => f.kind === "all")?.points.map((p) => p.config) ?? [];
const ids = map === undefined ? Object.keys(state.values).filter((id) => state.values[id]!.some((v) => v !== null)).sort() : [...new Set([...map.profiles.map((p) => p.config), ...front])];
const configs = ids.map((id) => state.configs[id]!.config);
const { manifest, inputs } = jointCorpus(state.corpus as JointSet, { seeds: [1] });
const stress = new Set(manifest.inputs.filter((e) => e.stress === true).map((e) => e.id));
const scope = inputs.filter((i) => i.boxes.length <= maxBoxes && !stress.has(i.id));

const space = spaceOfState(state);
const start = performance.now();
const rows = scope.map((input, i) => {
  const read = stabilityOfInput(input, configs, { corpus: state.corpus, seed, space });
  if (i % 10 === 9) console.log(`${i + 1} of ${scope.length} inputs, ${((performance.now() - start) / 1000).toFixed(0)} s`);
  return read;
});
const r6 = (x: number | undefined): number | null => (x === undefined ? null : Number(x.toFixed(6)));
const result: StabilityRead = {
  schema: STABILITY_SCHEMA,
  epoch: state.epoch,
  seed,
  maxBoxes,
  inputs: scope.map((i) => i.id),
  configs: Object.fromEntries(ids.map((id, c) => [id, { mean: rows.map((r) => r6(r[c]?.mean)), moved: rows.map((r) => r6(r[c]?.moved)) }])),
};
writeFileSync(out, JSON.stringify(result) + "\n");
console.log(`${ids.length} configs on ${scope.length} change pairs in ${((performance.now() - start) / 1000).toFixed(1)} s. ${rows.flat().filter((r) => r === undefined).length} reads have no value.`);
