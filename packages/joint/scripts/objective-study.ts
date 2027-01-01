// The study of the objective families: `node scripts/objective-study.ts` prints the values of `docs/OBJECTIVE-FAMILIES.md`, "The study".
// It measures no time, so the same code gives the same numbers on each machine.
import { CLARITY_OBJECTIVE, edgeStep, HIGHLIGHT_OBJECTIVE, type LayoutInput, NEAT_OBJECTIVES, objectiveLeaders, type PackOutput, rankByObjective, stepRandom, surveyEntries, withOrbits } from "@mark1russell7/layout-contract";
import { medianGap } from "@mark1russell7/layout-contract/drawing-measures";
import { median, spearman } from "@mark1russell7/rigor-statistics";
import { ablateBundleRule, ablateTerm, drawingMeasures, GROUP_ROUTERS, ruleTerms } from "../src/ablation.ts";
import { EDGE_DIMENSIONS } from "../src/corpus.ts";
import { GROUP_TERM } from "../src/energy.ts";
import { measureSurvey } from "../src/measure-survey.ts";
import { DEFAULT_ENERGY, optimizePack } from "../src/optimizer.ts";
import { orbitSummary, orbitTrial, type OrbitCut } from "../src/orbit-study.ts";
import { PACK_ENTRIES, type PackEntry, packedInput, packEntry, packInputOf, readsLinks, ROUTERS } from "../src/runner.ts";

const SEEDS = [1, 2, 3];
const BOXES = 18;
const PACKS = ["rows", "skyline", "maxrects-bl", "maxrects-cp", "rows-graph-bfs"].map((id) => PACK_ENTRIES.find((e) => e.id === id)!);
const registry = surveyEntries(measureSurvey("2026-12-22"));

/** This function gives one input: boxes of mixed sizes, with declared groups that the edges of the shape follow or not. */
function inputOf(edgeShape: string, edgeDensity: string, seed: number): LayoutInput {
  const random = stepRandom(seed, "objective-study");
  const boxes = Array.from({ length: BOXES }, (_, i) => ({ id: `b${i}`, w: 60 + Math.floor(random() * 80), h: 40 + Math.floor(random() * 50), margin: 10 }));
  const base: LayoutInput = { schema: "layout-input/1", id: `${edgeShape}-${edgeDensity}-${seed}`, seed, container: { fixed: "none" }, boxes };
  return edgeStep(base, { edgeShape, edgeDensity, groups: "flat" } as Parameters<typeof edgeStep>[1], seed);
}

const pack = (input: LayoutInput, entry: PackEntry): PackOutput => packEntry(entry, packInputOf(input, { links: readsLinks(entry) }), input.seed ?? 0);
const areaOf = (o: PackOutput): number => o.size.w * o.size.h;
const share = (of: readonly boolean[]): string => `${of.filter(Boolean).length} of ${of.length}`;
const at = (v: number): string => v.toFixed(3);
const silhouette = (input: LayoutInput, output: PackOutput): number => drawingMeasures(input, output, "straight")["structure.groups.silhouette"] ?? Number.NaN;

const regions = EDGE_DIMENSIONS["edgeShape"]!.flatMap((shape) => EDGE_DIMENSIONS["edgeDensity"]!.map((density) => ({ id: `${shape}/${density}`, inputs: SEEDS.map((s) => inputOf(shape, density, s)) })));
const inputs = regions.flatMap((r) => r.inputs);

// N1, N2, C1 and I1 read each pair of a pack entry and a router on the first input of each region.
const routers = ROUTERS.filter((r) => r !== "portfolio");
const differ: boolean[] = [];
const worstHalf: Record<string, boolean[]> = {};
const nearBest: Record<string, boolean[]> = {};
const rhos: number[] = [];
let layouts = 0;
for (const region of regions) {
  const input = region.inputs[0]!;
  const table = PACKS.map((entry) => {
    const output = pack(input, entry);
    return routers.map((router) => {
      try {
        return drawingMeasures(input, output, router);
      } catch {
        return undefined;
      }
    });
  });
  const candidates = table.flat().flatMap((m) => (m?.["route.ink"] === undefined ? [] : [{ measures: m }]));
  layouts += candidates.length;
  const leaders = objectiveLeaders(candidates, NEAT_OBJECTIVES, registry);
  differ.push(leaders.some((a, i) => leaders.slice(i + 1).some((b) => !a.equal.some((x) => b.equal.includes(x)))));
  const clarity = new Map(rankByObjective(candidates, CLARITY_OBJECTIVE, registry).map((r) => [r.index, r.rank!]));
  const pressed = new Map(rankByObjective(candidates, HIGHLIGHT_OBJECTIVE, registry).map((r) => [r.index, r.losses.at(-1)!]));
  const best = Math.min(...pressed.values());
  for (const l of leaders) {
    (worstHalf[l.objective] ??= []).push(clarity.get(l.index!)! > candidates.length / 2);
    (nearBest[l.objective] ??= []).push(pressed.get(l.index!)! <= best + 0.1);
  }
  for (const row of table) {
    const drawn = row.filter((m) => m?.["structure.bundle.purity"] !== undefined);
    // One purity for all the routers has no order, so such a pack gives no value.
    const rho = drawn.length < 4 || new Set(drawn.map((m) => m!["structure.bundle.purity"])).size < 2 ? Number.NaN : spearman(drawn.map((m) => m!["structure.bundle.purity"]!), drawn.map((m) => m!["route.ink"]!));
    if (Number.isFinite(rho)) rhos.push(rho);
  }
}
console.log(`${regions.length} regions, ${PACKS.length} pack entries, ${routers.length} routers, ${layouts} layouts, ${inputs.length} inputs for the layout claims`);
console.log(`N1: two neat leaders differ in ${share(differ)} regions`);
for (const [id, list] of Object.entries(worstHalf)) console.log(`N2: ${id}: the leader is in the worst half on clarity in ${share(list)}`);
for (const [id, list] of Object.entries(nearBest)) console.log(`I1: ${id}: the leader is within 0.1 of the best pressed loss in ${share(list)}`);
console.log(`C1: purity against ink over the routers: median rho ${at(median(rhos))} on ${rhos.length} packs, below -0.3 on ${share(rhos.map((r) => r < -0.3))}`);

// C2 and F1: the layout with a group rule, from the packer with the best silhouette.
const rule = { id: "group", same: "group", weight: 4 } as const;
const gains: number[] = [];
const forms: number[] = [];
const growth: number[] = [];
for (const input of inputs) {
  const starts = PACKS.map((e) => pack(input, e)).map((output) => ({ output, value: silhouette(input, output) })).filter((s) => !Number.isNaN(s.value));
  if (starts.length === 0) continue;
  const start = starts.reduce((a, b) => (b.value > a.value ? b : a));
  const run = (terms: typeof DEFAULT_ENERGY): PackOutput => optimizePack(input, start.output, { terms: [...DEFAULT_ENERGY, ...terms] }).output;
  const ghost = run(ruleTerms([rule]));
  gains.push(silhouette(input, ghost) - start.value);
  growth.push(areaOf(ghost) / areaOf(start.output) - 1);
  forms.push(Math.abs(silhouette(input, ghost) - silhouette(input, run([{ term: GROUP_TERM, weight: rule.weight * 1.5 }]))));
}
console.log(`C2: the silhouette with the group rule less the best packer: median ${at(median(gains))}, 0.2 or more on ${share(gains.map((g) => g >= 0.2))}, area growth ${at(median(growth))}`);
console.log(`F1: ghost edges against the group force: median distance of the silhouettes ${at(median(forms))}, at most 0.05 on ${share(forms.map((f) => f <= 0.05))}`);

// The ablation of the group rule.
const ablation = ablateTerm(inputs, ruleTerms([{ ...rule, weight: 1 }])[0]!, { pack: PACKS[0]!, router: "corners", registry });
for (const v of ablation.votes) console.log(`Ablation: ${v.objective}: better ${v.better}, worse ${v.worse}, equal ${v.equal}, p ${at(v.p)}`);
console.log(`Ablation: the rule ${ablation.pays ? "pays" : "does not pay"} on ${CLARITY_OBJECTIVE.id}`);

// B1 to B3: the group rule in the bundles, on one pack of each input. A form of the portfolio is not a router of its own, so it does not count.
const bundling = GROUP_ROUTERS.filter((r) => !r.includes(":"));
const purities: number[] = [];
const inks: number[] = [];
let pays = 0;
for (const router of bundling) {
  const { votes, change, pays: paid, inputs: drawn } = ablateBundleRule(inputs, { ...rule, weight: 9 }, { pack: PACKS[0]!, router, registry });
  const vote = votes[0]!;
  // The mean ink of the router without the rule makes the change of the ink a share.
  const ink = median(inputs.map((input) => drawingMeasures(input, pack(input, PACKS[0]!), router)["route.ink"] ?? Number.NaN).filter((v) => !Number.isNaN(v)));
  purities.push(change["structure.bundle.purity"]!);
  inks.push(change["route.ink"]! / ink);
  if (paid) pays++;
  console.log(`Bundles: ${router}: ${drawn} inputs, purity ${at(purities.at(-1)!)}, ink ${at(inks.at(-1)!)}, ${vote.objective} better ${vote.better}, worse ${vote.worse}, equal ${vote.equal}, p ${at(vote.p)}`);
}
console.log(`B1: the median change of the purity over the routers is ${at(median(purities))}`);
console.log(`B2: the median change of the ink over the routers is ${at(median(inks))}`);
console.log(`B3: the rule pays on ${pays} of ${bundling.length} routers`);

// O1: the engines that read the field. The router has a hard margin of 4, because its default margin of 10 is the orbit of half the gap.
const ORBIT_MARGIN = 4;
const cutText = ({ inputs: n, cut, least, most }: OrbitCut): string => (cut === undefined || least === undefined ? "no input has an intrusion" : `the median cut is ${at(cut)} on ${n} inputs with an intrusion, the least is ${at(least)}, 0.8 or more on ${most}`);
for (const entry of PACKS.filter((e) => e.strategy === "maxrects")) {
  for (const size of [0.5, 1, 2]) {
    const result = orbitSummary(inputs.flatMap((input) => orbitTrial(input, { pack: entry, share: size, margin: ORBIT_MARGIN }) ?? []));
    console.log(`O1: ${entry.id}, orbit ${size} of the gap: ${result.inputs} inputs, the area grows by ${at(result.area)} and the ink by ${at(result.ink)}`);
    console.log(`O1:   boxes: ${cutText(result.boxes)}`);
    console.log(`O1:   lines: ${cutText(result.lines)}`);
  }
}

// O1 without an engine that reads the field: each box gets half of the orbit as more margin, so each gap grows by the orbit.
const grown: number[] = [];
const cuts: Record<"structure.orbit.boxes" | "structure.orbit.lines", number[]> = { "structure.orbit.boxes": [], "structure.orbit.lines": [] };
for (const input of inputs) {
  const before = pack(input, PACKS[0]!);
  const gap = medianGap(packedInput(input, before, "o1").input.boxes.map((b) => ({ x: b.x!, y: b.y!, w: b.w, h: b.h })));
  if (gap <= 0) continue;
  const orbit = gap / 2;
  const plain = withOrbits(input, orbit);
  const roomy = { ...plain, boxes: plain.boxes.map((b) => ({ ...b, margin: 10 + orbit / 2 })) };
  const after = pack(roomy, PACKS[0]!);
  grown.push(areaOf(after) / areaOf(before) - 1);
  const [a, b] = [drawingMeasures(plain, before, "corners"), drawingMeasures(roomy, after, "corners")];
  for (const id of ["structure.orbit.boxes", "structure.orbit.lines"] as const) if (a[id]! > 0) cuts[id].push(1 - b[id]! / a[id]!);
}
console.log(`O1 as margin: the area grows by ${at(median(grown))}`);
for (const [id, list] of Object.entries(cuts)) console.log(`O1 as margin: ${id}: ${list.length} inputs with an intrusion${list.length === 0 ? "" : `, the median cut is ${at(median(list))}, 0.8 or more on ${share(list.map((c) => c >= 0.8))}`}`);
