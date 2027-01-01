// The efficacy maps of an epoch of the sweep (`docs/SWEEP.md`, "Efficacy maps"): the win regions, the fits on the input features, the performance profiles and the Pareto fronts.
import { deriveSeed, random } from "@mark1russell7/rigor-generators";
import { holm, mean, quantileSorted, ridgeSolve } from "@mark1russell7/rigor-statistics";
import { paretoRanks } from "@mark1russell7/strategy-search";
import { bestOfMany, type BestOfMany } from "./best-of-many.ts";
import { kindOf } from "./check.ts";
import type { JointManifest } from "./corpus.ts";
import { EFFICACY_REFERENCES, EFFICACY_SCHEMA, type EfficacyFit, type EfficacyFront, type EfficacyInterval, type EfficacyMap, type EfficacyMeasure, type EfficacyNoRead, type EfficacyProfile, type EfficacyReference, type EfficacyRegion, type EfficacyVerdict, type EfficacyVersus } from "./efficacy-file.ts";
import { familyOf } from "./memory-gate.ts";
import type { SweepState } from "./night.ts";
import { configLabel, namedId } from "./space.ts";
import { readsOfEpoch, type StabilityRead } from "./stability-file.ts";
import { INCUMBENT, baselineIds, type SummaryRow } from "./sweep.ts";
import { spaceOfState } from "./sweep-space.ts";
import { KIND_FACTOR, manifestFeatures } from "./surrogate.ts";

/** The feature and the value of the region of all inputs. */
export const ALL_REGION = "all";

/** The input of `efficacyMap`. */
export interface EfficacySource {
  readonly state: SweepState;
  /** The rows of the summary of the epoch (`summaryRows`). The fronts read the milliseconds from them. */
  readonly summary: readonly SummaryRow[];
  readonly manifest: Pick<JointManifest, "inputs">;
  /** The stability read. A read of another epoch gives no value. */
  readonly stability?: StabilityRead;
}

/** The options of `efficacyMap`. The defaults are the rule of `docs/SWEEP.md`. */
export interface EfficacyOptions {
  /** The seed of the folds and of each draw. The default is 1. */
  readonly seed?: number;
  /** The count of the folds. The default is 5. */
  readonly folds?: number;
  /** The smallest count of specs of a region with a read. The default is 12. */
  readonly minSpecs?: number;
  /** The level of the whole family of the region tests. The default is 0.05. */
  readonly level?: number;
  /** The count of the draws of the test and of the interval of each region (`bestOfMany`). The default is 20 000. */
  readonly runs?: number;
  /** The count of the samples of the fits, the profiles and the fronts. The default is 1000. */
  readonly draws?: number;
  /** The candidates of the ridge penalty. */
  readonly lambdas?: readonly number[];
  readonly ratios?: readonly number[];
  /** The smallest share of the samples on the front that keeps a config which is not on the front. The default is 0.05. */
  readonly frontShare?: number;
  /** The largest count of the configs with fits and profiles. The default is 12. */
  readonly maxReport?: number;
  /** The id of the incumbent. The default is `INCUMBENT` of the baseline arm. */
  readonly incumbent?: string;
}

/** One spec of the scope: its id, its features and the places of its inputs in the state. */
interface Spec {
  readonly id: string;
  readonly features: Readonly<Record<string, string>>;
  readonly inputs: readonly number[];
}

const r6 = (x: number): number => Number(x.toFixed(6)) + 0;
const interval = (estimate: number, low: number, high: number): EfficacyInterval => ({ estimate: r6(estimate), low: r6(low), high: r6(high) });
/** This function gives the interval of the values of the samples at 95 %. */
function spread(estimate: number, samples: readonly number[]): EfficacyInterval {
  const sorted = [...samples].sort((a, b) => a - b);
  return interval(estimate, quantileSorted(sorted, 0.025), quantileSorted(sorted, 0.975));
}

/** This function gives the config with the largest mean over the specs. The smaller id wins a tie. */
function bestOf(ids: readonly string[], table: ReadonlyMap<string, readonly number[]>, specs: readonly number[]): string {
  let best = ids[0]!;
  let top = -Infinity;
  for (const id of ids) {
    const row = table.get(id)!;
    let sum = 0;
    for (const s of specs) sum += row[s]!;
    if (sum > top) {
      top = sum;
      best = id;
    }
  }
  return best;
}

/** This function gives the count of each spec in each bootstrap sample. */
function drawCounts(specs: number, draws: number, seed: number): Uint16Array[] {
  const rng = random(seed);
  return Array.from({ length: draws }, () => {
    const counts = new Uint16Array(specs);
    for (let k = 0; k < specs; k++) counts[rng.below(specs)]! += 1;
    return counts;
  });
}

/** This function gives the mean of the values with these counts. A value of `undefined` does not count. */
function weightedMean(values: readonly (number | undefined)[], counts: ArrayLike<number> | undefined): number {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    const w = counts === undefined ? 1 : counts[i]!;
    if (v === undefined || w === 0) continue;
    sum += w * v;
    n += w;
  }
  return n === 0 ? NaN : sum / n;
}

/** The one-hot design of the specs. Column 0 is the intercept. */
interface Design {
  readonly columns: readonly { readonly feature: string; readonly value: string; readonly specs: number }[];
  readonly width: number;
  /** The columns of each spec. */
  readonly rows: readonly (readonly number[])[];
  /** The first column and the count of the columns of each feature. */
  readonly blocks: readonly { readonly start: number; readonly size: number }[];
}

/** This function gives the design of the specs over each feature with 2 values or more. */
function designOf(specs: readonly Spec[], features: readonly string[]): Design {
  const columns: { feature: string; value: string; specs: number }[] = [{ feature: "", value: "", specs: specs.length }];
  const rows: number[][] = specs.map(() => [0]);
  const blocks: { start: number; size: number }[] = [];
  for (const feature of features) {
    const values = [...new Set(specs.map((s) => s.features[feature] ?? "-"))].sort();
    if (values.length < 2) continue;
    const start = columns.length;
    blocks.push({ start, size: values.length });
    for (const value of values) columns.push({ feature, value, specs: 0 });
    specs.forEach((s, i) => {
      const c = start + values.indexOf(s.features[feature] ?? "-");
      columns[c]!.specs += 1;
      rows[i]!.push(c);
    });
  }
  return { columns, width: columns.length, rows, blocks };
}

/** This function gives the coefficients of the ridge fit of the specs with these weights. The intercept has no penalty. */
function ridgeFit(design: Design, y: readonly number[], weights: ArrayLike<number>, lambda: number): number[] {
  const k = design.width;
  const gram = new Float64Array(k * k);
  const moment = new Float64Array(k);
  design.rows.forEach((row, i) => {
    const w = weights[i]!;
    if (w === 0) return;
    for (const a of row) {
      moment[a]! += w * y[i]!;
      for (const b of row) if (b <= a) gram[a * k + b]! += w;
    }
  });
  return ridgeSolve(gram, moment, lambda, { free: [0] });
}

/** This function gives the effect of each column: its coefficient minus the mean of its block over the specs. */
function effectsOf(design: Design, beta: readonly number[]): number[] {
  const n = design.rows.length;
  const effects = beta.slice();
  for (const b of design.blocks) {
    let centre = 0;
    for (let c = b.start; c < b.start + b.size; c++) centre += (design.columns[c]!.specs / n) * beta[c]!;
    for (let c = b.start; c < b.start + b.size; c++) effects[c]! -= centre;
  }
  return effects;
}

/** The facts of a fit that all configs share. */
interface FitScope {
  readonly specs: readonly Spec[];
  readonly foldOf: ReadonlyMap<string, number>;
  readonly folds: number;
  readonly features: readonly string[];
  readonly lambdas: readonly number[];
  readonly draws: number;
  readonly seed: number;
}

/** This function fits one measure of one config on the features of the specs. The folds by spec choose the penalty and give the held-out R². */
function fitMeasure(scope: FitScope, config: string, measure: EfficacyMeasure, y: readonly number[]): EfficacyFit {
  const design = designOf(scope.specs, scope.features);
  const fold = scope.specs.map((s) => scope.foldOf.get(s.id)!);
  let best = { lambda: scope.lambdas[0]!, error: Infinity };
  // The baseline of the R² is the mean of the training specs of each fold, so the fit and its baseline see the same specs.
  let base = 0;
  for (const lambda of scope.lambdas) {
    let error = 0;
    base = 0;
    for (let f = 0; f < scope.folds; f++) {
      const weights = fold.map((g) => (g === f ? 0 : 1));
      if (!weights.includes(1) || !weights.includes(0)) continue;
      const beta = ridgeFit(design, y, weights, lambda);
      const centre = mean(y.filter((_, i) => weights[i] === 1));
      design.rows.forEach((row, i) => {
        if (weights[i] === 1) return;
        error += (y[i]! - row.reduce((s, c) => s + beta[c]!, 0)) ** 2;
        base += (y[i]! - centre) ** 2;
      });
    }
    if (error < best.error) best = { lambda, error };
  }
  const effects = effectsOf(design, ridgeFit(design, y, new Uint8Array(y.length).fill(1), best.lambda));
  const samples = drawCounts(y.length, scope.draws, deriveSeed(scope.seed, "fit")).map((counts) => effectsOf(design, ridgeFit(design, y, counts, best.lambda)));
  return {
    config,
    measure,
    specs: y.length,
    mean: r6(mean(y)),
    lambda: best.lambda,
    r2: base < 1e-12 ? null : r6(1 - best.error / base),
    effects: design.columns.slice(1).map((c, k) => ({ feature: c.feature, value: c.value, specs: c.specs, ...spread(effects[k + 1]!, samples.map((s) => s[k + 1]!)) })),
  };
}

/** This function gives the verdict of a region against a reference (`docs/SWEEP.md`, "The rule of a win region"). */
export function verdictOf(versus: EfficacyInterval & { readonly adjusted: number }, level: number, folds: number, of: number): EfficacyVerdict {
  if (!(versus.adjusted < level) || !(versus.low > 0)) return "tie";
  return folds * 2 > of ? "win" : "no one config";
}

/** One region before its correction. */
interface RawRegion {
  readonly feature: string;
  readonly value: string;
  readonly specs: number;
  readonly config: string | null;
  readonly folds: number;
  readonly noRead?: string;
  readonly versus: readonly { readonly reference: EfficacyReference; readonly read: BestOfMany; readonly heldOut: number }[];
}

/**
 * This function makes the efficacy maps of an epoch from its state, its summary and the corpus manifest.
 * The scope is the headline inputs, and the unit of each statistic is the spec. A config is in the contest when it has a value on each headline input.
 * The function throws a `RangeError` when the contest has fewer than 2 configs, or when it does not have the incumbent.
 */
export function efficacyMap(source: EfficacySource, options: EfficacyOptions = {}): EfficacyMap {
  const { state, manifest } = source;
  const seed = options.seed ?? 1;
  const folds = options.folds ?? 5;
  const minSpecs = options.minSpecs ?? 12;
  const level = options.level ?? 0.05;
  const runs = options.runs ?? 20_000;
  const draws = options.draws ?? 1000;
  const lambdas = options.lambdas ?? [0.1, 0.3, 1, 3, 10, 30, 100, 300];
  const ratios = options.ratios ?? [1, 1.01, 1.02, 1.05, 1.1, 1.25, 1.5, 2];
  const frontShare = options.frontShare ?? 0.05;
  const maxReport = options.maxReport ?? 12;
  const space = spaceOfState(state);
  const incumbent = options.incumbent ?? namedId(INCUMBENT, space);
  if (!(Number.isInteger(folds) && folds >= 2)) throw new RangeError(`efficacyMap: folds is an integer of 2 or more, not ${folds}.`);

  // The scope: the headline inputs of the state, by spec.
  const cells = manifestFeatures(manifest);
  const stress = new Set(manifest.inputs.filter((e) => e.stress === true).map((e) => e.id));
  const bySpec = new Map<string, number[]>();
  state.inputs.forEach((id, i) => {
    if (stress.has(id)) return;
    if (cells(id) === undefined) throw new RangeError(`efficacyMap: the manifest has no input ${id}.`);
    const key = familyOf(id);
    const list = bySpec.get(key);
    if (list === undefined) bySpec.set(key, [i]);
    else list.push(i);
  });
  const specs: Spec[] = [...bySpec].map(([id, inputs]) => ({ id, inputs, features: { [KIND_FACTOR]: kindOf(state.inputs[inputs[0]!]!), ...cells(state.inputs[inputs[0]!]!) } }));
  const headline = specs.flatMap((s) => s.inputs);
  const everySpec = specs.map((_, s) => s);

  // The contest: the configs with a value on each headline input.
  const withValues = Object.keys(state.values).filter((id) => state.configs[id] !== undefined && state.values[id]!.some((v) => v !== null)).sort();
  const contest = withValues.filter((id) => headline.every((i) => Number.isFinite(state.values[id]![i] ?? NaN)));
  if (contest.length < 2) throw new RangeError(`efficacyMap: ${contest.length} configs have a value on each headline input. The maps need 2 or more.`);
  if (!contest.includes(incumbent)) throw new RangeError(`efficacyMap: the incumbent ${incumbent} has no value on each headline input.`);
  const scores = new Map(contest.map((id) => [id, specs.map((s) => mean(s.inputs.map((i) => state.values[id]![i]!)))]));

  // The folds: a seeded order of the specs, so the counts of the folds differ by at most 1.
  const foldOf = new Map(random(deriveSeed(seed, "folds")).shuffle(everySpec).map((s, k) => [specs[s]!.id, k % folds]));
  const foldAt = specs.map((s) => foldOf.get(s.id)!);
  const best = bestOf(contest, scores, everySpec);
  const bestByFold = Array.from({ length: folds }, (_, f) => bestOf(contest, scores, everySpec.filter((s) => foldAt[s] !== f)));

  const features = [...new Set(specs.flatMap((s) => Object.keys(s.features)))].sort().filter((f) => new Set(specs.map((s) => s.features[f] ?? "-")).size >= 2);
  const region = (feature: string, value: string, members: readonly number[], references: readonly EfficacyReference[]): ((level: number) => RawRegion) => {
    const none = (noRead: string) => (): RawRegion => ({ feature, value, specs: members.length, config: null, folds: 0, versus: [], noRead });
    if (members.length < minSpecs) return none(`The region has ${members.length} specs. A read needs ${minSpecs} or more.`);
    // The choice of each fold comes from the specs of the other folds, so its difference on the specs of the fold is not lucky.
    const choices: string[] = [];
    for (let f = 0; f < folds; f++) {
      const training = members.filter((s) => foldAt[s] !== f);
      if (training.length === 0) throw new RangeError(`efficacyMap: one fold has each spec of the region ${feature} = ${value}.`);
      choices.push(bestOf(contest, scores, training));
    }
    const config = bestOf(contest, scores, members);
    return (regionLevel) => ({
      feature,
      value,
      specs: members.length,
      config,
      folds: choices.filter((c) => c === config).length,
      versus: references.map((reference) => {
        const base = scores.get(reference === "best" ? best : incumbent)!;
        const read = bestOfMany(contest.map((id) => members.map((s) => scores.get(id)![s]! - base[s]!)), { level: regionLevel, runs, seed: deriveSeed(seed, `region ${feature} ${value} ${reference}`) });
        const heldOut = mean(members.map((s) => scores.get(choices[foldAt[s]!]!)![s]! - scores.get(reference === "best" ? bestByFold[foldAt[s]!]! : incumbent)![s]!));
        return { reference, read, heldOut };
      }),
    });
  };
  // The choice in the region of all inputs is the best single config itself, so its one test is against the incumbent.
  const reads = [
    { references: ["incumbent"] as const, of: region(ALL_REGION, ALL_REGION, everySpec, ["incumbent"]), specs: specs.length },
    ...features.flatMap((feature) => [...new Set(specs.map((s) => s.features[feature] ?? "-"))].sort().map((value) => {
      const members = everySpec.filter((s) => (specs[s]!.features[feature] ?? "-") === value);
      return { references: EFFICACY_REFERENCES, of: region(feature, value, members, EFFICACY_REFERENCES), specs: members.length };
    })),
  ];
  // The level of an interval needs the count of the tests, so the count comes before the draws.
  const tests = reads.reduce((s, r) => s + (r.specs < minSpecs ? 0 : r.references.length), 0);
  const raw = reads.map((r) => r.of(1 - level / tests));
  const adjusted = holm(raw.flatMap((r) => r.versus.map((v) => v.read.p)), level);
  let at = 0;
  const regions: EfficacyRegion[] = raw.map((r) => {
    const versus = r.versus.map((v): EfficacyVersus => {
      const read = { ...interval(v.read.estimate, v.read.low, v.read.high), p: v.read.p, adjusted: adjusted[at++]!.adjusted };
      return { reference: v.reference, ...read, heldOut: r6(v.heldOut), verdict: verdictOf(read, level, r.folds, folds) };
    });
    return { feature: r.feature, value: r.value, specs: r.specs, config: r.config, folds: r.folds, versus, ...(r.noRead === undefined ? {} : { noRead: r.noRead }) };
  });

  // The times: the sums of the summary by board kind, or the times of the state when each config of the contest has each time.
  const timeOf = (id: string): number[] | undefined => {
    const ms = state.times?.[id];
    return ms !== undefined && headline.every((i) => (ms[i] ?? 0) > 0) ? specs.map((s) => mean(s.inputs.map((i) => ms[i]!))) : undefined;
  };
  const times = new Map(contest.flatMap((id) => { const t = timeOf(id); return t === undefined ? [] : [[id, t] as const]; }));
  const timesDrawn = times.size === contest.length;
  const sums = new Map<string, { ms: number; n: number }>();
  for (const row of source.summary) {
    if (row.cell !== "headline") continue;
    for (const kind of [ALL_REGION, row.family]) {
      const key = `${row.config}|${kind}`;
      const old = sums.get(key) ?? { ms: 0, n: 0 };
      sums.set(key, { ms: old.ms + row.ms, n: old.n + row.n });
    }
  }

  // The stability: the mean over the inputs of a spec that the read has. A spec with no input in the read has no value.
  const stabilityOf = readsOfEpoch(source.stability, state.epoch);
  const stability = new Map(contest.flatMap((id) => {
    const values = stabilityOf(id);
    if (values === undefined) return [];
    const bySpecs = specs.map((s) => { const v = s.inputs.flatMap((i) => values.get(state.inputs[i]!) ?? []); return v.length === 0 ? undefined : mean(v); });
    // A read with values only on other inputs, for example the stress inputs, has no stability here. The config is then not in the front of three objectives.
    return bySpecs.every((v) => v === undefined) ? [] : [[id, bySpecs] as const];
  }));

  const front = (kind: string, ids: readonly string[], objectives: readonly EfficacyMeasure[]): EfficacyFront | undefined => {
    const members = everySpec.filter((s) => kind === ALL_REGION || specs[s]!.features[KIND_FACTOR] === kind);
    const three = objectives.includes("stability");
    const rows = ids.flatMap((id) => {
      const sum = sums.get(`${id}|${kind}`);
      const t = times.get(id);
      const ms = timesDrawn ? weightedMean(members.map((s) => t![s]!), undefined) : sum === undefined || sum.n === 0 ? NaN : sum.ms / sum.n;
      const row = { id, ms, t: members.map((s) => t?.[s]), score: members.map((s) => scores.get(id)![s]!), stable: three ? members.map((s) => stability.get(id)![s]) : undefined };
      return Number.isFinite(ms) ? [row] : [];
    });
    if (rows.length < 2) return undefined;
    const goals = three ? (["max", "min", "min"] as const) : (["max", "min"] as const);
    const points = (counts: ArrayLike<number> | undefined): number[][] => rows.map((r) => [weightedMean(r.score, counts), timesDrawn && counts !== undefined ? weightedMean(r.t, counts) : r.ms, ...(r.stable === undefined ? [] : [weightedMean(r.stable, counts)])]);
    const own = points(undefined);
    const ranks = paretoRanks(own, goals);
    const hits = new Uint32Array(rows.length);
    const samples = drawCounts(members.length, draws, deriveSeed(seed, `front ${kind}`));
    for (const counts of samples) paretoRanks(points(counts), goals).forEach((rank, i) => { if (rank === 1) hits[i]! += 1; });
    const all = rows.map((r, i) => ({ config: r.id, score: r6(own[i]![0]!), ms: r6(own[i]![1]!), ...(three ? { stability: r6(own[i]![2]!) } : {}), front: ranks[i] === 1, share: r6(hits[i]! / draws) }));
    return { kind, objectives, configs: rows.length, specs: members.length, timesDrawn, points: all.filter((p) => p.front || p.share >= frontShare).sort((a, b) => a.ms - b.ms || (a.config < b.config ? -1 : 1)) };
  };
  const kinds = [...new Set(specs.map((s) => s.features[KIND_FACTOR]!))].sort();
  const fronts = [
    ...[ALL_REGION, ...kinds].flatMap((kind) => front(kind, contest, ["score", "time"]) ?? []),
    ...[stability.size < 2 ? undefined : front(ALL_REGION, [...stability.keys()], ["score", "time", "stability"])].filter((f) => f !== undefined),
  ];

  // The configs of the report, in the order of their use: the two references, the front, the choices of the regions and the baseline arm.
  const report = [...new Set([best, incumbent, ...(fronts[0]?.points.filter((p) => p.front).map((p) => p.config) ?? []), ...regions.flatMap((r) => r.config ?? []), ...baselineIds(space).filter((id) => contest.includes(id))])].slice(0, maxReport);
  const scope: FitScope = { specs, foldOf, folds, features, lambdas, draws, seed };
  const fits: EfficacyFit[] = [];
  const noFits: EfficacyNoRead[] = [];
  for (const id of report) {
    fits.push(fitMeasure(scope, id, "score", scores.get(id)!));
    const t = times.get(id);
    if (t !== undefined) fits.push(fitMeasure(scope, id, "time", t.map(Math.log)));
    else noFits.push({ config: id, measure: "time", reason: "The state does not have the time of this config on each headline input." });
    const stable = stability.get(id);
    const known = everySpec.filter((s) => stable?.[s] !== undefined);
    if (known.length >= minSpecs) fits.push(fitMeasure({ ...scope, specs: known.map((s) => specs[s]!) }, id, "stability", known.map((s) => stable![s]!)));
    else noFits.push({ config: id, measure: "stability", reason: stable === undefined ? "The stability read of this epoch does not have this config." : `The stability read has ${known.length} specs. A fit needs ${minSpecs} or more.` });
  }

  // The performance profiles against the best score of the contest on each input. An input with the best score 0 has no solver.
  const top = new Map(headline.map((i) => [i, Math.max(...contest.map((id) => state.values[id]![i]!))]));
  const profileDraws = drawCounts(specs.length, draws, deriveSeed(seed, "profile"));
  const profiles = report.map((id): EfficacyProfile => ({
    config: id,
    shares: ratios.map((t) => {
      const share = specs.map((s) => mean(s.inputs.map((i) => { const v = state.values[id]![i]!; return v > 0 && top.get(i)! / v <= t + 1e-9 ? 1 : 0; })));
      return spread(mean(share), profileDraws.map((counts) => weightedMean(share, counts)));
    }),
  }));

  const named = new Set([best, incumbent, ...report, ...regions.flatMap((r) => r.config ?? []), ...fronts.flatMap((f) => f.points.map((p) => p.config))]);
  return {
    schema: EFFICACY_SCHEMA,
    epoch: state.epoch,
    corpus: state.corpus,
    night: state.nights.at(-1)?.date ?? "",
    seed,
    inputs: headline.length,
    specs: specs.length,
    configs: contest.length,
    incomplete: withValues.length - contest.length,
    best,
    incumbent,
    labels: Object.fromEntries([...named].sort().map((id) => [id, configLabel(state.configs[id]!.config, space)])),
    folds,
    minSpecs,
    level,
    tests,
    regions,
    fits,
    noFits,
    ratios,
    profiles,
    frontShare,
    fronts,
  };
}

/** The maps of one night. `map` is absent when the state cannot give them, and `line` then has the reason. */
export interface NightEfficacy {
  readonly map?: EfficacyMap;
  /** The line of the page of the night. */
  readonly line: string;
}

/**
 * This function makes the maps of a night and the line of its page. An error of `efficacyMap` does not stop the night: the line has its message, and the epoch keeps its last map.
 */
export function nightEfficacy(source: EfficacySource, options: EfficacyOptions = {}): NightEfficacy {
  try {
    const map = efficacyMap(source, options);
    const wins = (reference: EfficacyReference): number => map.regions.reduce((s, r) => s + r.versus.filter((v) => v.reference === reference && v.verdict === "win").length, 0);
    const stable = source.stability?.epoch === map.epoch ? `The stability read has ${Object.keys(source.stability.configs).length} configs on ${source.stability.inputs.length} change pairs.` : "There is no stability read of this epoch.";
    return { map, line: `Efficacy maps: ${map.configs} configs on ${map.specs} specs, ${map.tests} tests. Wins over the best single config: ${wins("best")}, over the incumbent: ${wins("incumbent")}. ${stable}` };
  } catch (error) {
    return { line: `Efficacy maps: no map of this night. ${error instanceof Error ? error.message : String(error)}` };
  }
}

const d4 = (x: number): string => x.toFixed(4);
const ci = (v: EfficacyInterval, f: (x: number) => string = d4): string => `${f(v.estimate)} [${f(v.low)}, ${f(v.high)}]`;
const table = (head: readonly string[], rows: readonly (readonly string[])[]): string[] => [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.join(" | ")} |`)];

/** This function gives the report of an efficacy map in Markdown. */
export function efficacyMarkdown(map: EfficacyMap): string {
  const name = (id: string | null): string => (id === null ? "-" : `\`${map.labels[id] ?? id}\``);
  const read = map.regions.filter((r) => r.noRead === undefined);
  const lines = [
    `# Efficacy maps of the epoch \`${map.epoch}\``,
    "",
    `The maps have ${map.configs} configs on ${map.inputs} headline inputs of ${map.specs} specs, after the night of ${map.night}. ${map.incomplete} more configs miss an input.`,
    "",
    `- The best single config: ${name(map.best)}.`,
    `- The incumbent: ${name(map.incumbent)}.`,
    "",
    "## Win regions",
    "",
    map.tests === 0 ? "The family has no tests, because each region has too few specs." : `The family has ${map.tests} tests. Each interval has the level ${(1 - map.level / map.tests).toFixed(5)}, and Holm corrects each p.`,
    "",
    ...table(["Region", "Specs", "Config", "Folds", "Against", "Gain and interval", "Held-out gain", "Corrected p", "Verdict"], read.flatMap((r) => r.versus.map((v) => [`${r.feature} = ${r.value}`, String(r.specs), name(r.config), `${r.folds} of ${map.folds}`, v.reference, ci(v), d4(v.heldOut), v.adjusted.toPrecision(2), v.verdict]))),
    "",
    `${map.regions.length - read.length} regions have no read, because they have fewer than ${map.minSpecs} specs.`,
    "",
    "## Fits",
    "",
    ...table(["Config", "Measure", "Specs", "Mean", "Held-out R²", "The two features with the largest spread of effects"], map.fits.map((f) => [name(f.config), f.measure, String(f.specs), d4(f.mean), f.r2 === null ? "-" : f.r2.toFixed(3), effectSpreads(f).slice(0, 2).map((s) => `${s.feature} ${d4(s.spread)}`).join(", ")])),
    "",
    ...[...new Set(map.noFits.map((n) => `${n.measure}: ${n.reason}`))].map((n) => `- No fit of the ${n}`),
    "",
    "## Performance profiles",
    "",
    ...table(["Config", ...map.ratios.map(String)], map.profiles.map((p) => [name(p.config), ...p.shares.map((s) => ci(s, (x) => x.toFixed(2)))])),
    "",
    "## Pareto fronts",
    "",
    ...map.fronts.flatMap((f) => [
      `### ${f.kind}: ${f.objectives.join(", ")}`,
      "",
      `${f.points.filter((p) => p.front).length} of ${f.configs} configs are on the front, over ${f.specs} specs. ${f.timesDrawn ? "Each sample draws the times too." : "The time of a config is one fixed value in each sample."}`,
      "",
      ...table(["Config", "Score", "ms", "Stability", "On the front", "Share of the samples"], f.points.map((p) => [name(p.config), d4(p.score), p.ms.toFixed(1), p.stability === undefined ? "-" : d4(p.stability), p.front ? "yes" : "no", p.share.toFixed(2)])),
      "",
    ]),
  ];
  return lines.join("\n");
}

/** This function gives the spread of the effects of each feature of a fit: the largest effect minus the smallest. The largest spread comes first. */
export function effectSpreads(fit: Pick<EfficacyFit, "effects">): { readonly feature: string; readonly spread: number }[] {
  const by = new Map<string, number[]>();
  for (const e of fit.effects) by.set(e.feature, [...(by.get(e.feature) ?? []), e.estimate]);
  return [...by].map(([feature, v]) => ({ feature, spread: Math.max(...v) - Math.min(...v) })).sort((a, b) => b.spread - a.spread || (a.feature < b.feature ? -1 : 1));
}
