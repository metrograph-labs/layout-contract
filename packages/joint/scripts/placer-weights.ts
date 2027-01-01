// The learned weights of a placer (`docs/CO-OPTIMIZATION.md`, "The learned weights"). It writes `data/placer-weights.json`, which the arms `proxy` and `objective` read.
//
//   node scripts/placer-weights.ts [--seeds 1,2,3] [--max-boxes <n>] [--steps <n>] [--evaluations <n>] [--folds <n>] [--out <file>]
//
// The inputs are the inputs of the read of the arms. Each value is exact, so the same engines give the same file. The file has no time.
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { mean } from "@mark1russell7/rigor-statistics";
import { CO_BASES, coMiss, crossSearch, fitRouteProxy, jointCorpus, PLACER_SCHEMA, PLACER_TERMS, placerSamples, type PlacerWeights, routedScore, SET_V2 } from "../src/index.ts";
import { epochName } from "./epoch-name.ts";

const { values: args } = parseArgs({
  options: {
    seeds: { type: "string", default: "1" },
    "max-boxes": { type: "string", default: "100" },
    steps: { type: "string", default: "500" },
    evaluations: { type: "string", default: "40" },
    folds: { type: "string", default: "5" },
    out: { type: "string" },
  },
});
const whole = (name: string, text: string): number => {
  const n = Number(text);
  if (!(Number.isInteger(n) && n > 0)) throw new RangeError(`The option --${name} is an integer of 1 or more, not "${text}".`);
  return n;
};
const [steps, evaluations, folds, maxBoxes] = [whole("steps", args.steps), whole("evaluations", args.evaluations), whole("folds", args.folds), whole("max-boxes", args["max-boxes"])];
const seeds = args.seeds.split(",").map((s) => whole("seeds", s));
const { manifest, inputs } = jointCorpus(SET_V2, { seeds });
const stress = new Set(manifest.inputs.filter((e) => e.stress === true).map((e) => e.id));
const taken = inputs.filter((i) => !stress.has(i.id) && coMiss(i, maxBoxes) === undefined);
const base = CO_BASES.at(-1)!;
const shown = (w: PlacerWeights): string => PLACER_TERMS.map((t) => `${t.id} ${w[t.id] ?? 0}`).join(", ");

const proxy = fitRouteProxy(taken.flatMap((i) => placerSamples(i, base.router, steps)), { folds });
console.log(`The proxy: ${proxy.samples} placements of ${proxy.inputs} inputs, the penalty ${proxy.lambda}.`);
console.log(`  held out: R² ${proxy.heldOut.r2.toFixed(3)}, rank ${proxy.heldOut.rank.toFixed(3)}. \`wire\` alone: R² ${proxy.wireAlone.r2.toFixed(3)}, rank ${proxy.wireAlone.rank.toFixed(3)}.`);
console.log(`  ${shown(proxy.model.all)}`);
const search = crossSearch(taken, routedScore(base, steps), { evaluations, folds });
console.log(`The objective: ${evaluations} objectives for each of ${folds} folds.`);
for (const f of search.folds) console.log(`  trained ${f.trained.toFixed(3)}, held out ${mean(Object.values(f.heldOut)).toFixed(3)}: ${shown(f.weights)}`);
console.log(`  all: ${shown(search.model.all)}`);
if (args.out !== undefined) {
  const { model, ...quality } = proxy;
  writeFileSync(args.out, JSON.stringify({ schema: PLACER_SCHEMA, epoch: epochName(SET_V2, "bench"), corpus: SET_V2, seeds, base: base.id, maxBoxes, steps, evaluations, proxy: { ...quality, ...model }, objective: { ...search.model, scores: search.folds.map(({ trained, heldOut }) => ({ trained, heldOut })) } }, undefined, 1) + "\n");
}
