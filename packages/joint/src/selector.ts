// The learned selector over the pair (`docs/SELECTOR.md`): the features of an input pick one config of the joint space before the pack.
// It learns from the scores of the sweep, and the read holds out whole specs.
import type { LayoutInput } from "@mark1russell7/layout-contract";
import { deriveSeed, random } from "@mark1russell7/rigor-generators";
import { bootstrap, holm, mean, sd, signFlipTest } from "@mark1russell7/rigor-statistics";
import type { JointManifest } from "./corpus.ts";
import type { EfficacyInterval } from "./efficacy-file.ts";
import { familyOf } from "./memory-gate.ts";
import type { SweepState } from "./night.ts";
import { configLabel } from "./space.ts";
import { BASELINE_ARM, baselineIds, INCUMBENT } from "./sweep.ts";
import { spaceOfState } from "./sweep-space.ts";

/** The schema of the read of the selector. */
export const SELECTOR_SCHEMA = "pair-selector/1";

/** The names of the features of `selectorFeatures`, in their order. */
export const SELECTOR_FEATURES: readonly string[] = Object.freeze(["boxes", "density", "obstacles", "spread", "aspect", "gap", "fixed", "shape", "nested", "ports", "hub", "load"]);

/**
 * This function gives the features of an input, in the order of `SELECTOR_FEATURES`. It needs no pack and no route, so a caller can select before both.
 *
 * - `boxes` and `obstacles` are counts on a logarithmic scale. `density` is the count of edges for each box, on the same scale.
 * - `spread` is the standard deviation of the logarithm of the box areas. `aspect` is the mean distance of a box from a square, as a logarithm.
 * - `gap` is the gap over the side of a mean box. `fixed` is the count of the fixed sides of the container. `shape` is 1 for a container that is not a rectangle.
 * - `nested` is the share of the boxes in another box. `ports` is the share of the edge ends with a port.
 * - `hub` is the share of the edges at the box with the most edges. `load` is the area of the boxes over the area of a fixed container.
 */
export function selectorFeatures(input: LayoutInput): number[] {
  const { boxes, container, edges = [], obstacles = [] } = input;
  const n = Math.max(1, boxes.length);
  const areas = boxes.map((b) => Math.log2(Math.max(b.w * b.h, 1e-9)));
  const area = boxes.reduce((s, b) => s + b.w * b.h, 0);
  const degree = new Map<string, number>();
  for (const e of edges) for (const id of new Set([e.source, e.target])) degree.set(id, (degree.get(id) ?? 0) + 1);
  const ports = edges.reduce((s, e) => s + (e.sourcePort === undefined ? 0 : 1) + (e.targetPort === undefined ? 0 : 1), 0);
  const fixed = container?.fixed ?? "none";
  const inside = fixed === "size" ? (container?.w ?? 0) * (container?.h ?? 0) : 0;
  return [
    Math.log2(n),
    Math.log2(1 + edges.length / n),
    Math.log2(1 + obstacles.length),
    areas.length < 2 ? 0 : sd(areas),
    boxes.length === 0 ? 0 : mean(boxes.map((b) => Math.abs(Math.log2(Math.max(b.w, 1e-9) / Math.max(b.h, 1e-9))))),
    area > 0 ? (input.gap ?? 0) / Math.sqrt(area / n) : 0,
    fixed === "size" ? 2 : fixed === "none" ? 0 : 1,
    container?.shape === undefined || container.shape.kind === "rect" ? 0 : 1,
    boxes.filter((b) => b.parent !== undefined).length / n,
    edges.length === 0 ? 0 : ports / (2 * edges.length),
    edges.length === 0 ? 0 : Math.max(0, ...degree.values()) / edges.length,
    inside > 0 ? area / inside : 0,
  ];
}

/** The scores of the configs on one input, with the features of the input. */
export interface SelectorRow {
  readonly input: string;
  readonly spec: string;
  readonly features: readonly number[];
  /** One score for each config, in the order of the config list. */
  readonly scores: readonly number[];
}

/** The training data of a selector. */
export interface SelectorData {
  readonly configs: readonly string[];
  readonly rows: readonly SelectorRow[];
}

/** One choice of the limits of a selector: the count of the members, the count of the neighbors, and the weight of the overall mean. */
export interface SelectorLimits {
  readonly members: number;
  readonly k: number;
  readonly shrink: number;
}

/** A selector as data. A caller can store it as JSON and pick with `selectConfig`. */
export interface Selector extends SelectorLimits {
  /** The mean and the scale of each feature over the training inputs. */
  readonly center: readonly number[];
  readonly scale: readonly number[];
  /** The ids of the members. The first one is the best single config of the training inputs. */
  readonly ids: readonly string[];
  /** The mean score of each member over the training inputs. */
  readonly base: readonly number[];
  /** The scaled features and the member scores of each training input. */
  readonly points: readonly { readonly x: readonly number[]; readonly y: readonly number[] }[];
}

/** The limits that the learner tries. The first row is the best single config. */
export const SELECTOR_GRID: readonly SelectorLimits[] = Object.freeze([
  { members: 1, k: 1, shrink: 0 },
  ...[2, 4, 8].flatMap((members) => [5, 15, 40].flatMap((k) => [5, 20].map((shrink) => ({ members, k, shrink })))),
]);

/** This function gives the places of the greedy members. Each step adds the config that raises the mean of the best score of each row most. The first place wins a tie. */
export function greedyMembers(rows: readonly SelectorRow[], count: number): number[] {
  const size = rows[0]?.scores.length ?? 0;
  const chosen: number[] = [];
  const best = rows.map(() => 0);
  while (chosen.length < Math.min(count, size)) {
    let top = -1;
    let gain = -Infinity;
    for (let c = 0; c < size; c++) {
      if (chosen.includes(c)) continue;
      let sum = 0;
      rows.forEach((row, i) => (sum += Math.max(best[i]!, row.scores[c]!)));
      if (sum > gain + 1e-12) [top, gain] = [c, sum];
    }
    chosen.push(top);
    rows.forEach((row, i) => (best[i] = Math.max(best[i]!, row.scores[top]!)));
  }
  return chosen;
}

/** This function fits a selector with these limits. */
export function fitSelector(data: SelectorData, limits: SelectorLimits): Selector {
  const { rows, configs } = data;
  if (rows.length === 0 || configs.length === 0) throw new RangeError("fitSelector: the data has no row or no config.");
  const places = greedyMembers(rows, limits.members);
  const columns = rows[0]!.features.map((_, f) => rows.map((r) => r.features[f]!));
  const center = columns.map((c) => mean(c));
  // A feature with one value gives no distance.
  const scale = columns.map((c) => (rows.length < 2 ? 0 : sd(c)) || Infinity);
  const points = rows.map((r) => ({ x: r.features.map((v, f) => (v - center[f]!) / scale[f]!), y: places.map((c) => r.scores[c]!) }));
  return { ...limits, center, scale: scale.map((s) => (s === Infinity ? 0 : s)), ids: places.map((c) => configs[c]!), base: places.map((_, m) => mean(points.map((p) => p.y[m]!))), points };
}

/** This function gives the place of the member that a selector picks for these features. A tie goes to the earlier member, so the best single config wins it. */
export function pickMember(selector: Selector, features: readonly number[]): number {
  if (selector.ids.length < 2) return 0;
  const x = features.map((v, f) => (selector.scale[f]! > 0 ? (v - selector.center[f]!) / selector.scale[f]! : 0));
  const near = selector.points
    .map((p, i) => ({ i, d: p.x.reduce((s, v, f) => s + (v - x[f]!) ** 2, 0) }))
    .sort((a, b) => a.d - b.d || a.i - b.i)
    .slice(0, selector.k);
  let best = 0;
  let top = -Infinity;
  selector.ids.forEach((_, m) => {
    const value = (near.reduce((s, { i }) => s + selector.points[i]!.y[m]!, 0) + selector.shrink * selector.base[m]!) / (near.length + selector.shrink);
    if (value > top + 1e-12) [best, top] = [m, value];
  });
  return best;
}

/** This function picks the id of a config for an input. */
export function selectConfig(selector: Selector, input: LayoutInput): string {
  return selector.ids[pickMember(selector, selectorFeatures(input))]!;
}

/** This function divides the specs of the rows into folds with a seed. The rows of one spec are in one fold. */
function foldsOf(rows: readonly SelectorRow[], folds: number, seed: number): number[] {
  const specs = [...new Set(rows.map((r) => r.spec))].sort();
  const order = random(seed).shuffle(specs);
  const fold = new Map(order.map((spec, i) => [spec, i % folds]));
  return rows.map((r) => fold.get(r.spec)!);
}

const scoreOf = (selector: Selector, data: SelectorData, row: SelectorRow): number => row.scores[data.configs.indexOf(selector.ids[pickMember(selector, row.features)]!)]!;

/** This function learns a selector. Folds inside the data choose the limits, and the simplest limits win a tie. */
export function learnSelector(data: SelectorData, options: { readonly seed?: number; readonly folds?: number; readonly grid?: readonly SelectorLimits[] } = {}): Selector {
  const { seed = 1, folds = 4, grid = SELECTOR_GRID } = options;
  const fold = foldsOf(data.rows, folds, deriveSeed(seed, "selector limits"));
  const totals = grid.map(() => 0);
  for (let f = 0; f < folds; f++) {
    const train = { configs: data.configs, rows: data.rows.filter((_, i) => fold[i] !== f) };
    const test = data.rows.filter((_, i) => fold[i] === f);
    if (train.rows.length === 0) continue;
    grid.forEach((limits, g) => {
      const selector = fitSelector(train, limits);
      for (const row of test) totals[g]! += scoreOf(selector, data, row);
    });
  }
  let best = 0;
  totals.forEach((total, g) => {
    if (total > totals[best]! + 1e-9) best = g;
  });
  return fitSelector(data, grid[best]!);
}

/** The gain of the selector over one reference on held-out specs. */
export interface SelectorGain extends EfficacyInterval {
  readonly reference: "sequential" | "incumbent" | "single";
  readonly mean: number;
  /** The p value of the sign-flip test over the specs, and the p value after the correction of Holm. */
  readonly p: number;
  readonly adjusted: number;
}

/** The read of a selector on held-out specs, and the selector of all data. */
export interface SelectorRead {
  readonly schema: typeof SELECTOR_SCHEMA;
  readonly epoch: string;
  readonly night: string;
  readonly inputs: number;
  readonly specs: number;
  readonly configs: number;
  readonly folds: number;
  readonly repeats: number;
  /** The mean held-out score of the selector, and the mean score of the best config of each input. */
  readonly score: number;
  readonly best: number;
  /** The share of the distance from the best single config to the best config of each input that the selector closes. */
  readonly closed: number | null;
  /** The share of the inputs with the score 0: the layout did not reach the floor. */
  readonly misses: { readonly selector: number; readonly single: number; readonly best: number };
  readonly gains: readonly SelectorGain[];
  /** The share of the training runs that chose a selector with more than one member. */
  readonly selects: number;
  /** The selector of all data, without its points. */
  readonly learned: SelectorLimits & { readonly members: number; readonly ids: readonly string[]; readonly labels: readonly string[]; readonly picks: readonly number[] };
}

/** The options of `readSelector`. */
export interface SelectorOptions {
  readonly seed?: number;
  readonly folds?: number;
  readonly repeats?: number;
  /** The ids of the references. The default is the ids of the joint space. */
  readonly sequential?: string;
  readonly incumbent?: string;
}

const r6 = (x: number): number => Number(x.toFixed(6)) + 0;

/** This function makes the training data from the state of a night: each config with a value on each headline input. The stress inputs are not in it. */
export function selectorData(state: SweepState, manifest: Pick<JointManifest, "inputs">, inputs: readonly LayoutInput[]): SelectorData {
  const byId = new Map(inputs.map((input) => [input.id, input]));
  const stress = new Set(manifest.inputs.filter((e) => e.stress === true).map((e) => e.id));
  const headline = [...state.inputs.keys()].filter((i) => !stress.has(state.inputs[i]!) && byId.has(state.inputs[i]!));
  const configs = Object.keys(state.values).filter((id) => state.configs[id] !== undefined && headline.every((i) => Number.isFinite(state.values[id]![i] ?? NaN))).sort();
  return {
    configs,
    rows: headline.map((i) => ({ input: state.inputs[i]!, spec: familyOf(state.inputs[i]!), features: selectorFeatures(byId.get(state.inputs[i]!)!), scores: configs.map((id) => state.values[id]![i]!) })),
  };
}

/**
 * This function reads a learned selector on held-out specs (`docs/SELECTOR.md`). Each repeat divides the specs into new folds. The same data and options give the same read.
 *
 * @throws RangeError for data with fewer than two configs, or with no reference config.
 */
export function readSelector(data: SelectorData, about: { readonly epoch: string; readonly night: string }, labelOf: (id: string) => string = (id) => id, options: SelectorOptions = {}): SelectorRead {
  const { seed = 1, folds = 5, repeats = 10 } = options;
  // Two reference ids make the space of the epoch needless, so a read of other data does not need the names of the baseline arm.
  const arm = options.sequential !== undefined && options.incumbent !== undefined ? [] : baselineIds(spaceOfState(about));
  const [sequential, incumbent] = [options.sequential ?? arm[0]!, options.incumbent ?? arm[BASELINE_ARM.indexOf(INCUMBENT)]!];
  const { rows, configs } = data;
  if (configs.length < 2) throw new RangeError(`readSelector: ${configs.length} configs have a value on each headline input. A selector needs 2 or more.`);
  const place = (id: string): number => {
    const at = configs.indexOf(id);
    if (at < 0) throw new RangeError(`readSelector: the reference config "${id}" has no value on each headline input.`);
    return at;
  };
  const references = { sequential: place(sequential), incumbent: place(incumbent) };
  const own = rows.map(() => ({ selector: 0, single: 0, selectorMiss: 0, singleMiss: 0 }));
  let selects = 0;
  for (let r = 0; r < repeats; r++) {
    const fold = foldsOf(rows, folds, deriveSeed(seed, `selector split ${r}`));
    for (let f = 0; f < folds; f++) {
      const train = { configs, rows: rows.filter((_, i) => fold[i] !== f) };
      const selector = learnSelector(train, { seed: deriveSeed(seed, `selector ${r} ${f}`) });
      if (selector.ids.length > 1) selects += 1;
      const single = configs.indexOf(selector.ids[0]!);
      rows.forEach((row, i) => {
        if (fold[i] !== f) return;
        const picked = scoreOf(selector, data, row);
        const cell = own[i]!;
        cell.selector += picked / repeats;
        cell.single += row.scores[single]! / repeats;
        cell.selectorMiss += picked === 0 ? 1 / repeats : 0;
        cell.singleMiss += row.scores[single] === 0 ? 1 / repeats : 0;
      });
    }
  }
  const best = rows.map((row) => Math.max(...row.scores));
  const bySpec = [...Map.groupBy(rows.keys(), (i) => rows[i]!.spec).values()];
  const meanOf = (value: (i: number) => number): number => mean(bySpec.map((members) => mean(members.map(value))));
  const score = meanOf((i) => own[i]!.selector);
  const singleScore = meanOf((i) => own[i]!.single);
  const bestScore = meanOf((i) => best[i]!);
  const raw = (["sequential", "incumbent", "single"] as const).map((reference) => {
    const value = (i: number): number => (reference === "single" ? own[i]!.single : rows[i]!.scores[references[reference]]!);
    const change = bySpec.map((members) => mean(members.map((i) => own[i]!.selector - value(i))));
    const { low, high } = bootstrap(change, (sample) => mean(sample), { seed: deriveSeed(seed, `selector ${reference}`) });
    const p = change.every((v) => v === 0) ? 1 : signFlipTest(change, { seed: deriveSeed(seed, `selector test ${reference}`) }).p;
    return { reference, mean: r6(meanOf(value)), estimate: r6(mean(change)), low: r6(low), high: r6(high), p: r6(p) };
  });
  const adjusted = holm(raw.map((g) => g.p));
  const learned = learnSelector(data, { seed });
  const picks = learned.ids.map(() => 0);
  for (const row of rows) picks[pickMember(learned, row.features)]! += 1;
  return {
    schema: SELECTOR_SCHEMA,
    ...about,
    inputs: rows.length,
    specs: bySpec.length,
    configs: configs.length,
    folds,
    repeats,
    score: r6(score),
    best: r6(bestScore),
    closed: bestScore - singleScore > 1e-9 ? r6((score - singleScore) / (bestScore - singleScore)) : null,
    misses: { selector: r6(meanOf((i) => own[i]!.selectorMiss)), single: r6(meanOf((i) => own[i]!.singleMiss)), best: r6(meanOf((i) => (best[i] === 0 ? 1 : 0))) },
    gains: raw.map((g, i) => ({ ...g, adjusted: r6(adjusted[i]!.adjusted) })),
    selects: r6(selects / (repeats * folds)),
    learned: { members: learned.members, k: learned.k, shrink: learned.shrink, ids: learned.ids, labels: learned.ids.map(labelOf), picks },
  };
}

/** This function gives the name of a config of a state. */
export function stateLabel(state: SweepState): (id: string) => string {
  return (id) => (state.configs[id] === undefined ? id : configLabel(state.configs[id].config, spaceOfState(state)));
}

/** This function gives the line of the read for the page of a night. */
export function selectorLine(read: SelectorRead): string {
  const words = { sequential: "the sequential baseline", incumbent: "the incumbent", single: "the best single config" } as const;
  const gains = read.gains.map((g) => `${g.estimate >= 0 ? "+" : ""}${g.estimate.toFixed(3)} [${g.low.toFixed(3)}, ${g.high.toFixed(3)}] over ${words[g.reference]}`);
  return `Selector: held-out score ${read.score.toFixed(3)}, ${gains.join(", ")}. It closes ${read.closed === null ? "no distance" : `${(100 * read.closed).toFixed(0)} %`} to the best config of each input (${read.best.toFixed(3)}).`;
}

/** This function reads the selector of a night, and the line of its page. An error does not stop the night: the line has its message. */
export function nightSelector(source: { readonly state: SweepState; readonly manifest: Pick<JointManifest, "inputs">; readonly inputs: readonly LayoutInput[] }, options: SelectorOptions = {}): { readonly read?: SelectorRead; readonly line: string } {
  try {
    const { state, manifest, inputs } = source;
    const read = readSelector(selectorData(state, manifest, inputs), { epoch: state.epoch, night: state.nights.at(-1)?.date ?? "" }, stateLabel(state), options);
    return { read, line: selectorLine(read) };
  } catch (error) {
    return { line: `Selector: no read of this night. ${error instanceof Error ? error.message : String(error)}` };
  }
}
