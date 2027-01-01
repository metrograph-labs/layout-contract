// The atlas of the joint space (`docs/ATLAS.md`): one record of each strategy, each choice and each region of the input space, from the state of the sweep.
import { type LayoutInput, type LeaderRead, solvedProof, type StageChoice, type StrategyConfig } from "@mark1russell7/layout-contract";
import { objectiveBound } from "@mark1russell7/packing";
import { canonicalJson, deriveSeed, random } from "@mark1russell7/rigor-generators";
import { mean, quantileSorted } from "@mark1russell7/rigor-statistics";
import { ATLAS_SCHEMA, type AtlasRegion, type AtlasSensitivity, type AtlasStep, type AtlasStrategy, type JointAtlas, regionKey, type TheoryRow } from "./atlas-file.ts";
import { kindOf } from "./check.ts";
import type { JointManifest } from "./corpus.ts";
import { ALL_REGION } from "./efficacy.ts";
import type { EfficacyInterval } from "./efficacy-file.ts";
import { familyOf } from "./memory-gate.ts";
import type { SweepState } from "./night.ts";
import { packInputOf } from "./runner.ts";
import { firstOrder, jointGroupsOf } from "./sensitivity.ts";
import { configLabel } from "./space.ts";
import { spaceOfState } from "./sweep-space.ts";
import { KIND_FACTOR, manifestFeatures } from "./surrogate.ts";
import { SWEEP_SCORE, SWEEP_TIE } from "./sweep.ts";

/** The leaders of the regions on earlier nights, by the key of `regionKey`. */
export type AtlasReads = Readonly<Record<string, readonly LeaderRead[]>>;

/** The rule of a solved region. The distance to the bound is the smallest effect of the race of the sweep. */
export const ATLAS_RULE: JointAtlas["rule"] = Object.freeze({ within: SWEEP_TIE, weeks: 4, maxGapDays: 7 });

/** The largest count of the reads that a region keeps. The oldest read goes first. */
export const ATLAS_READS = 120;

/** The input of `jointAtlas`. */
export interface AtlasSource {
  readonly state: SweepState;
  readonly manifest: Pick<JointManifest, "inputs">;
  /** The inputs of the corpus of the state. The bounds come from them. An input that is not here has the bound 1. */
  readonly inputs: readonly LayoutInput[];
  readonly theory: readonly TheoryRow[];
  /** The reads of the earlier nights. */
  readonly reads?: AtlasReads;
}

/** The options of `jointAtlas`. */
export interface AtlasOptions {
  /** The seed of each draw. The default is 1. */
  readonly seed?: number;
  /** The count of the bootstrap samples. The default is 500. */
  readonly draws?: number;
  /** The smallest count of specs of a region with a leader. The default is 12, the limit of the efficacy maps. */
  readonly minSpecs?: number;
}

/** The part of the theory for each stage with strategies. The first two stages are of the bench space, and the others are of the spaces of the engines. */
const THEORY_PART: Readonly<Record<string, TheoryRow["part"]>> = Object.freeze({
  "packing.entry": "pack",
  "highways.router": "route",
  "packing.placement": "pack",
  "packing.combine": "pack",
  "highways.routing": "route",
  "highways.combine": "route",
});

const r6 = (x: number): number => Number(x.toFixed(6)) + 0;

/** This function gives the interval of the samples at 95 % around an estimate. */
function intervalOf(estimate: number, samples: readonly number[]): EfficacyInterval {
  const sorted = [...samples].sort((a, b) => a - b);
  return { estimate: r6(estimate), low: r6(quantileSorted(sorted, 0.025)), high: r6(quantileSorted(sorted, 0.975)) };
}

/**
 * This function gives an upper bound of `joint.fill` of a layout that places each box and breaks no hard rule of the pack.
 *
 * The routes can only make the hull larger, so the bound is the area of the boxes over the least area of their hull (`objectiveBound` of `packing`).
 * An input with a box in another box, or with no bound, has the bound 1.
 */
export function fillBound(input: LayoutInput): number {
  const ids = new Set(input.boxes.map((b) => b.id));
  if (input.boxes.length === 0 || input.boxes.some((b) => b.shape !== undefined || (b.parent !== undefined && ids.has(b.parent)))) return 1;
  const pack = packInputOf(input);
  const own = objectiveBound(pack);
  // With an overflow, a layout has fewer boxes, and the bound of all boxes does not hold.
  if (own === null || own.overflow > 0 || own.items.length < (own.objective === "placed" ? 0 : pack.items.length)) return 1;
  const hull = objectiveBound({ ...pack, container: { fixed: "none" } as typeof pack.container });
  const area = input.boxes.reduce((s, b) => s + b.w * b.h, 0);
  return hull === null || !(hull.value > 0) ? 1 : Math.min(1, area / hull.value);
}

/** This function gives a lower bound of the mean route length of an input. Each edge between two different boxes crosses the gap. */
export function routeBound(input: LayoutInput): number {
  const edges = input.edges ?? [];
  if (edges.length === 0 || (input.pairGaps ?? []).length > 0) return 0;
  return (Math.max(0, input.gap ?? 0) * edges.filter((e) => e.source !== e.target).length) / edges.length;
}

/** The scores of the contest: the configs with a value on each headline input, and their mean score on each spec. */
interface Contest {
  readonly specs: readonly { readonly inputs: readonly number[]; readonly features: Readonly<Record<string, string>> }[];
  readonly ids: readonly string[];
  readonly scores: readonly (readonly number[])[];
}

/** This function gives the contest of a state. The stress inputs are not in it. */
function contestOf(state: SweepState, manifest: Pick<JointManifest, "inputs">): Contest {
  const cells = manifestFeatures(manifest);
  const stress = new Set(manifest.inputs.filter((e) => e.stress === true).map((e) => e.id));
  const bySpec = Map.groupBy([...state.inputs.keys()].filter((i) => !stress.has(state.inputs[i]!)), (i) => familyOf(state.inputs[i]!));
  const specs = [...bySpec.values()].map((inputs) => ({ inputs, features: { [KIND_FACTOR]: kindOf(state.inputs[inputs[0]!]!), ...cells(state.inputs[inputs[0]!]!) } }));
  const headline = specs.flatMap((s) => s.inputs);
  const ids = Object.keys(state.values).filter((id) => state.configs[id] !== undefined && headline.every((i) => Number.isFinite(state.values[id]![i] ?? NaN))).sort();
  return { specs, ids, scores: ids.map((id) => specs.map((s) => mean(s.inputs.map((i) => state.values[id]![i]!)))) };
}

/** This function gives the regions of the specs: each spec, then each value of each feature with two values or more. */
function regionsOf(specs: Contest["specs"]): { readonly feature: string; readonly value: string; readonly members: readonly number[] }[] {
  const all = [...specs.keys()];
  const features = [...new Set(specs.flatMap((s) => Object.keys(s.features)))].sort();
  return [
    { feature: ALL_REGION, value: ALL_REGION, members: all },
    ...features.flatMap((feature) => {
      const groups = [...Map.groupBy(all, (s) => specs[s]!.features[feature] ?? "-")].sort(([a], [b]) => (a < b ? -1 : 1));
      return groups.length < 2 ? [] : groups.map(([value, members]) => ({ feature, value, members }));
    }),
  ];
}

const meanAt = (row: readonly number[], members: readonly number[]): number => {
  let sum = 0;
  for (const s of members) sum += row[s]!;
  return sum / members.length;
};

/** This function gives the place of the largest value. The first place wins a tie. */
const topOf = (values: readonly number[], skip = -1): number => {
  let best = -1;
  for (let i = 0; i < values.length; i++) if (i !== skip && (best < 0 || values[i]! > values[best]!)) best = i;
  return best;
};

/** This function gives the leader of each region with `minSpecs` specs or more. The history of an atlas uses it on the states of earlier nights. */
export function regionLeaders(state: SweepState, manifest: Pick<JointManifest, "inputs">, minSpecs = 12): Record<string, string> {
  const { specs, ids, scores } = contestOf(state, manifest);
  if (ids.length < 2) return {};
  return Object.fromEntries(
    regionsOf(specs)
      .filter((r) => r.members.length >= minSpecs)
      .map((r) => [regionKey(r), ids[topOf(scores.map((row) => meanAt(row, r.members)))]!]),
  );
}

/** This function adds the leaders of one night to the reads. A second read of one night replaces the first read. */
export function addReads(reads: AtlasReads, night: string, leaders: Readonly<Record<string, string>>): AtlasReads {
  const next: Record<string, readonly LeaderRead[]> = { ...reads };
  for (const [key, leader] of Object.entries(leaders))
    next[key] = [...(reads[key] ?? []).filter((r) => r.date !== night), { date: night, leader }].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).slice(0 - ATLAS_READS);
  return next;
}

/** One choice of a config: the name of a stage or of a param, and its value. */
function choicesOf(config: StrategyConfig): Map<string, string> {
  const choices = new Map<string, string>();
  for (const [stage, choice] of Object.entries(config.stages)) {
    choices.set(stage, choice?.option ?? "none");
    for (const [param, value] of Object.entries(choice?.params ?? {})) choices.set(`${stage}.${choice!.option}.${param}`, String(value));
  }
  return choices;
}

/** This function gives the config with one choice left out, as a text. Two configs with the same text differ in that choice only. */
function withoutChoice(config: StrategyConfig, name: string): string {
  const stages: Record<string, StageChoice | null> = {};
  for (const [stage, choice] of Object.entries(config.stages)) {
    if (stage === name) continue;
    const params = choice === null ? {} : Object.fromEntries(Object.entries(choice.params ?? {}).filter(([param]) => `${stage}.${choice.option}.${param}` !== name));
    stages[stage] = choice === null ? null : { ...choice, params };
  }
  return canonicalJson(stages);
}

/** This function gives the response to each change of one choice, over the pairs of configs that differ in that choice only. */
function stepsOf(contest: Contest, configs: readonly StrategyConfig[], samples: readonly (readonly number[])[]): AtlasStep[] {
  const choices = configs.map(choicesOf);
  const names = [...new Set(choices.flatMap((c) => [...c.keys()]))].sort();
  const steps: AtlasStep[] = [];
  for (const name of names) {
    const groups = Map.groupBy([...configs.keys()].filter((i) => choices[i]!.has(name)), (i) => withoutChoice(configs[i]!, name));
    const pairs = new Map<string, { from: string; to: string; rows: number[][] }>();
    for (const group of groups.values())
      for (const a of group)
        for (const b of group) {
          const [from, to] = [choices[a]!.get(name)!, choices[b]!.get(name)!];
          const order = Number.isFinite(Number(from)) && Number.isFinite(Number(to)) ? Number(from) - Number(to) : from < to ? -1 : from > to ? 1 : 0;
          if (order >= 0) continue;
          const key = JSON.stringify([from, to]);
          const pair = pairs.get(key) ?? { from, to, rows: [] };
          pair.rows.push(contest.scores[b]!.map((v, s) => v - contest.scores[a]![s]!));
          pairs.set(key, pair);
        }
    for (const { from, to, rows } of [...pairs.values()].sort((a, b) => b.rows.length - a.rows.length || (a.from + a.to < b.from + b.to ? -1 : 1))) {
      const change = contest.specs.map((_, s) => mean(rows.map((row) => row[s]!)));
      steps.push({ name, from, to, pairs: rows.length, change: intervalOf(mean(change), samples.map((sample) => meanAt(change, sample))) });
    }
  }
  return steps;
}

/**
 * This function makes the atlas of the joint space from the state of a night (`docs/ATLAS.md`). The same source and options give the same atlas.
 *
 * - Each option of a stage gets its best config, its response to the input features and its theory.
 * - Each pair of configs with one different choice gives the response to that choice.
 * - Each region of the input space gets its leader, its margin, its bounds and the leaders of the earlier nights. `solvedProof` gives the proof of a solved region.
 *
 * @throws RangeError for a state with fewer than two configs that have a value on each headline input.
 */
export function jointAtlas(source: AtlasSource, options: AtlasOptions = {}): JointAtlas {
  const { state, manifest } = source;
  const { seed = 1, draws = 500, minSpecs = 12 } = options;
  const contest = contestOf(state, manifest);
  const { specs, ids, scores } = contest;
  if (ids.length < 2) throw new RangeError(`jointAtlas: ${ids.length} configs have a value on each headline input. An atlas needs 2 or more.`);
  const configs = ids.map((id) => state.configs[id]!.config);
  const night = state.nights.at(-1)?.date ?? "";
  const used = new Set<string>();
  const nameOf = (id: string): string => (used.add(id), id);
  const samplesOf = (members: readonly number[], name: string): number[][] => {
    const rng = random(deriveSeed(seed, name));
    return Array.from({ length: draws }, () => members.map(() => members[rng.below(members.length)]!));
  };
  const all = [...specs.keys()];
  const regions = regionsOf(specs);

  // The bounds of each input. A score above its bound tells that the layout broke a hard rule that the bound needs, so the bound is then 1.
  const byId = new Map(source.inputs.map((input) => [input.id, input]));
  let brokenBounds = 0;
  const bounds = specs.map((spec) =>
    mean(
      spec.inputs.map((i) => {
        const input = byId.get(state.inputs[i]!);
        const bound = input === undefined ? 1 : fillBound(input);
        if (ids.every((id) => state.values[id]![i]! <= bound + 1e-6)) return bound;
        brokenBounds += 1;
        return 1;
      }),
    ),
  );

  const stages = [...new Set(configs.flatMap((c) => Object.keys(c.stages)))].sort();
  const means = scores.map((row) => meanAt(row, all));
  const strategies = stages.flatMap((stage) =>
    [...Map.groupBy([...configs.keys()], (i) => configs[i]!.stages[stage]?.option ?? "none")]
      .map(([option, members]): AtlasStrategy => {
        const best = members[topOf(members.map((i) => means[i]!))]!;
        const response: Record<string, Record<string, number>> = {};
        for (const r of regions) if (r.feature !== ALL_REGION) (response[r.feature] ??= {})[r.value] = r6(meanAt(scores[best]!, r.members));
        const row = source.theory.find((t) => t.part === THEORY_PART[stage] && t.id === option);
        const { part: _part, id: _id, ...theory } = row ?? { part: "pack", id: "", method: "", cost: { text: "", basis: "none" }, guarantee: { text: "", basis: "none" } };
        return { stage, option, configs: members.length, best: nameOf(ids[best]!), mean: r6(means[best]!), response, ...(row === undefined ? {} : { theory }) };
      })
      .sort((a, b) => b.mean - a.mean || (a.option < b.option ? -1 : 1)),
  );

  const reads = addReads(source.reads ?? {}, night, regionLeaders(state, manifest, minSpecs));
  const atlas = regions.map((region): AtlasRegion => {
    const { feature, value, members } = region;
    const own = reads[regionKey(region)] ?? [];
    if (members.length < minSpecs) return { feature, value, specs: members.length, leader: null, reads: own };
    const at = scores.map((row) => meanAt(row, members));
    const lead = topOf(at);
    const second = topOf(at, lead);
    const samples = samplesOf(members, `region ${feature} ${value}`);
    const kept = samples.filter((sample) => topOf(scores.map((row) => meanAt(row, sample))) === lead).length;
    const inputs = members.flatMap((s) => specs[s]!.inputs);
    const lengths = inputs.flatMap((i) => {
      const values = (state.stepValues?.[i] ?? []).flatMap((v) => (v?.["joint.route.length"] === undefined ? [] : [v["joint.route.length"]]));
      const input = byId.get(state.inputs[i]!);
      return values.length === 0 || input === undefined ? [] : [{ best: Math.min(...values), bound: routeBound(input) }];
    });
    const score = { measure: SWEEP_SCORE, best: r6(at[lead]!), bound: r6(Math.max(at[lead]!, meanAt(bounds, members))) };
    const solved = solvedProof({ bound: { spec: { id: SWEEP_SCORE, direction: "higher" }, best: score.best, bound: score.bound }, reads: own }, ATLAS_RULE);
    for (const read of own) used.add(read.leader);
    return {
      feature,
      value,
      specs: members.length,
      leader: nameOf(ids[lead]!),
      second: nameOf(ids[second]!),
      margin: intervalOf(at[lead]! - at[second]!, samples.map((sample) => meanAt(scores[lead]!, sample) - meanAt(scores[second]!, sample))),
      confidence: r6(kept / draws),
      score,
      ...(lengths.length === 0 ? {} : { routes: { measure: "joint.route.length", best: r6(mean(lengths.map((l) => l.best))), bound: r6(mean(lengths.map((l) => l.bound))) } }),
      misses: r6(inputs.filter((i) => state.values[ids[lead]!]![i] === 0).length / inputs.length),
      reads: own,
      ...(solved === undefined ? {} : { solved }),
    };
  });

  const covered = new Set(regions.flatMap((r, i) => (atlas[i]!.solved === undefined ? [] : r.members)));
  const sensitivity = firstOrder(state, jointGroupsOf(spaceOfState(state)), { seed, draws }).groups.map((g): AtlasSensitivity => ({ stage: g.name, estimate: r6(g.eps2), low: r6(g.low), high: r6(g.high) }));
  return {
    schema: ATLAS_SCHEMA,
    epoch: state.epoch,
    corpus: state.corpus,
    night,
    inputs: specs.reduce((s, spec) => s + spec.inputs.length, 0),
    specs: specs.length,
    configs: ids.length,
    rule: ATLAS_RULE,
    labels: Object.fromEntries([...used].sort().flatMap((id) => (state.configs[id] === undefined ? [] : [[id, configLabel(state.configs[id].config, spaceOfState(state))]]))),
    strategies,
    steps: stepsOf(contest, configs, samplesOf(all, "steps")),
    sensitivity,
    regions: atlas,
    solved: { regions: atlas.filter((r) => r.solved !== undefined).length, specs: covered.size, share: r6(covered.size / specs.length) },
    brokenBounds,
  };
}

/** The atlas of a night, or the reason that there is none. */
export interface NightAtlas {
  readonly atlas?: JointAtlas;
  /** The line of the page of the night. */
  readonly line: string;
}

/** This function makes the atlas of a night and the line of its page. An error of `jointAtlas` does not stop the night: the line has its message, and the epoch keeps its last atlas. */
export function nightAtlas(source: AtlasSource, options: AtlasOptions = {}): NightAtlas {
  try {
    const atlas = jointAtlas(source, options);
    return { atlas, line: `Atlas: ${atlas.solved.regions} of ${atlas.regions.length} regions are solved. They cover ${(100 * atlas.solved.share).toFixed(1)} % of the ${atlas.specs} specs.` };
  } catch (error) {
    return { line: `Atlas: no atlas of this night. ${error instanceof Error ? error.message : String(error)}` };
  }
}

/** This function gives the reads of an atlas, so the next night can add its leaders. */
export function readsOfAtlas(atlas: Pick<JointAtlas, "regions">): AtlasReads {
  return Object.fromEntries(atlas.regions.map((r) => [regionKey(r), r.reads]));
}
