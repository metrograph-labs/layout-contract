// The moves of the boxes after a small change of the input, with a cold start and with a warm start (`docs/CO-OPTIMIZATION.md`, "The placement by physics").
//
//   node scripts/physics-stability.ts [--corpus <set>] [--seeds 1,2,3] [--room <n>] [--max-boxes <n>] [--out <file>]
//
// The script prints one table row for each method. With `--out`, it writes the values as `joint-physics-stability/1`. Each value is exact, and the file has no time.
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { median, signTest } from "@mark1russell7/rigor-statistics";
import { CO_BASES, coMiss, jointCorpus, PHYSICS_METHODS, physicsStability, SET_V2, SETS, type JointSet } from "../src/index.ts";

const { values: args } = parseArgs({
  options: { corpus: { type: "string", default: SET_V2 }, seeds: { type: "string", default: "1" }, room: { type: "string", default: "1" }, "max-boxes": { type: "string", default: "100" }, out: { type: "string" } },
});
if (!(SETS as readonly string[]).includes(args.corpus)) throw new RangeError(`The corpus is one of ${SETS.join(", ")}, not "${args.corpus}".`);
const above = (name: string, text: string): number => {
  const n = Number(text);
  if (!(Number.isFinite(n) && n >= 1)) throw new RangeError(`The option --${name} is a number of 1 or more, not "${text}".`);
  return n;
};
const room = above("room", args.room);
const maxBoxes = above("max-boxes", args["max-boxes"]);
const seeds = args.seeds.split(",").map((s) => above("seeds", s));
const { manifest, inputs } = jointCorpus(args.corpus as JointSet, { seeds });
const stress = new Set(manifest.inputs.filter((e) => e.stress === true).map((e) => e.id));
const taken = inputs.filter((i) => !stress.has(i.id) && coMiss(i, maxBoxes) === undefined);
const pack = CO_BASES.at(-1)!.pack;
const r6 = (x: number): number => Number(x.toPrecision(7));

const rows = PHYSICS_METHODS.flatMap((method) =>
  taken.flatMap((input) => {
    const moves = physicsStability(input, pack, method, { room });
    return moves === undefined ? [] : [{ method: method.id, input: input.id, cold: r6(moves.cold), warm: r6(moves.warm) }];
  }),
);
console.log(`${taken.length} inputs, the packer ${pack.id}, the room ${room}.`);
console.log("| Method | Inputs | Median move, cold | Median move, warm | Warm is under half of cold | p |");
console.log("| --- | --- | --- | --- | --- | --- |");
const results = PHYSICS_METHODS.map((method) => {
  const own = rows.filter((r) => r.method === method.id);
  const [cold, warm] = [median(own.map((r) => r.cold)), median(own.map((r) => r.warm))];
  const under = own.filter((r) => r.warm < r.cold / 2).length;
  const p = signTest(own.filter((r) => r.warm < r.cold).length, own.filter((r) => r.warm > r.cold).length, 2);
  console.log(`| \`${method.id}\` | ${own.length} | ${cold.toFixed(4)} | ${warm.toFixed(4)} | ${under} | ${p.toPrecision(2)} |`);
  return { method: method.id, inputs: own.length, cold, warm, under, p };
});
if (args.out !== undefined) writeFileSync(args.out, JSON.stringify({ schema: "joint-physics-stability/1", corpus: args.corpus, seeds, pack: pack.id, room, maxBoxes, results, rows }) + "\n");
