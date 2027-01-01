// The stored measure vectors, and the answer of any objective from them (`docs/OBJECTIVE.md`, "The answer from stored vectors"). This module has no Node imports, so the site reads the file with it.
import { type LayoutInput, type MeasureEntry, type Objective, type ObjectiveCandidate, type ObjectiveRank, candidateOfRecord, rankByObjective } from "@mark1russell7/layout-contract";
import { isRecord } from "@mark1russell7/optional/read";
import { mean, ridgeSolve } from "@mark1russell7/rigor-statistics";
import { readerMeasures } from "./reader-measures.ts";
import { type PackEntry, pairRuns } from "./runner.ts";

/** The schema of a file of measure vectors. */
export const VECTORS_SCHEMA = "measure-vectors/1";

/** The keys of the measures that a file of vectors holds. An objective of these measures needs no new run. A key with `@` is a value in an interaction state. */
export const VECTOR_MEASURES: readonly string[] = Object.freeze([
  "joint.fill",
  "joint.aspectError",
  "joint.spill",
  "pack.overflow",
  "pack.balance.gapCv",
  "pack.balance.gapMean",
  "pack.balance.sideRange",
  "pack.balance.centroidOffset",
  "route.crossings.pairs",
  "route.through",
  "route.overlap.share",
  "route.turn.mean",
  "route.detour.mean",
  "route.ink",
  "route.bends",
  "route.clearance.mean",
  "route.clearance.tight",
  "structure.groups.silhouette",
  "structure.neighbors.kept",
  "structure.bundle.purity",
  "structure.node.crossings",
  "structure.node.angle",
  "structure.node.shared",
  "structure.node.crossings@highlight",
  "structure.node.shared@highlight",
]);

/** One measured input of a file: its id and its features by name. */
export interface VectorInput {
  readonly id: string;
  readonly features: Readonly<Record<string, string>>;
}

/** The measure vectors of some configs on some inputs. */
export interface VectorFile {
  readonly schema: typeof VECTORS_SCHEMA;
  readonly corpus: string;
  /** The day of the run, and the version of each engine. */
  readonly date: string;
  readonly versions: Readonly<Record<string, string>>;
  readonly measures: readonly string[];
  /** The pair id of each config. */
  readonly configs: readonly string[];
  readonly inputs: readonly VectorInput[];
  /** The count of the hard breaks by config and input. A config without a layout for the input has `null`. */
  readonly hard: readonly (readonly (number | null)[])[];
  /** The values by measure, config and input. A value that does not exist is `null`. */
  readonly values: readonly (readonly (readonly (number | null)[])[])[];
}

/** The facts of a run of `vectorFile`. */
export interface VectorRun {
  readonly corpus: string;
  readonly date: string;
  readonly versions: Readonly<Record<string, string>>;
  readonly packs: readonly PackEntry[];
  readonly routers: readonly string[];
}

/** This function keeps 4 significant digits, so a file stays small. */
const r4 = (v: number): number => Number(v.toPrecision(4)) + 0;

/** This function runs each pair on each input, and gives the file of the vectors. `step` gets the count of the finished inputs. */
export function vectorFile(rows: readonly { readonly input: LayoutInput; readonly cell: Readonly<Record<string, unknown>>; readonly features: Readonly<Record<string, string>> }[], run: VectorRun, step: (done: number) => void = () => {}): VectorFile {
  const configs = run.packs.flatMap((p) => run.routers.map((r) => `${p.id}+${r}`));
  const at = new Map(configs.map((c, i) => [c, i]));
  const empty = (): (number | null)[][] => configs.map(() => rows.map(() => null));
  const hard = empty();
  const values = VECTOR_MEASURES.map(empty);
  rows.forEach(({ input, cell }, i) => {
    for (const pair of pairRuns(input, cell, { packs: run.packs, routers: run.routers })) {
      const c = at.get(pair.record.strategy);
      const candidate = candidateOfRecord(pair.record);
      if (c === undefined || candidate.skipped !== undefined) continue;
      hard[c]![i] = candidate.hard ?? 0;
      const measures: Record<string, number> = { ...candidate.measures, ...readerMeasures(pair) };
      VECTOR_MEASURES.forEach((id, m) => {
        const v = measures[id];
        if (v !== undefined && Number.isFinite(v)) values[m]![c]![i] = r4(v);
      });
    }
    step(i + 1);
  });
  return { schema: VECTORS_SCHEMA, corpus: run.corpus, date: run.date, versions: run.versions, measures: VECTOR_MEASURES, configs, inputs: rows.map((r) => ({ id: r.input.id!, features: r.features })), hard, values };
}

const isTexts = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string" && x !== "") && new Set(v).size === v.length;
const isTextMap = (v: unknown): boolean => isRecord(v) && Object.values(v).every((x) => typeof x === "string");
/** This function tells if a value is a table of numbers and `null` with these counts of rows and columns. */
const isTable = (v: unknown, rows: number, columns: number): boolean =>
  Array.isArray(v) && v.length === rows && v.every((r: unknown) => Array.isArray(r) && r.length === columns && r.every((x: unknown) => x === null || (typeof x === "number" && Number.isFinite(x))));

/** This function reads a file of vectors from its JSON value. It gives the file, or the list of its faults. */
export function readVectorFile(value: unknown): VectorFile | string[] {
  if (!isRecord(value)) return ["The file is not an object."];
  if (value["schema"] !== VECTORS_SCHEMA) return [`The schema is not ${VECTORS_SCHEMA}.`];
  const { measures, configs, inputs, hard, values } = value;
  const faults: string[] = [];
  for (const key of ["corpus", "date"]) if (typeof value[key] !== "string" || value[key] === "") faults.push(`${key} is not a text`);
  if (!isTextMap(value["versions"])) faults.push("versions is not a record of texts");
  if (!isTexts(measures)) faults.push("measures is not a list of different texts");
  if (!isTexts(configs)) faults.push("configs is not a list of different texts");
  if (!Array.isArray(inputs) || !isTexts(inputs.map((i: unknown) => (isRecord(i) ? i["id"] : undefined))) || !inputs.every((i: unknown) => isRecord(i) && isTextMap(i["features"]))) faults.push("inputs is not a list of different inputs with features");
  if (faults.length > 0) return faults;
  const [m, c, i] = [(measures as string[]).length, (configs as string[]).length, (inputs as unknown[]).length];
  if (!isTable(hard, c, i)) faults.push(`hard is not a table of ${c} configs and ${i} inputs`);
  if (!Array.isArray(values) || values.length !== m || !values.every((t: unknown) => isTable(t, c, i))) faults.push(`values is not ${m} tables of ${c} configs and ${i} inputs`);
  return faults.length > 0 ? faults : (value as unknown as VectorFile);
}

/** This function gives the layouts of the configs on one input, for `rankByObjective`. */
export function candidatesOn(file: VectorFile, input: number): ObjectiveCandidate[] {
  return blend(file, (row) => row[input] ?? undefined);
}

/** This function makes one candidate for each config. `read` makes one value from the values of the inputs. */
function blend(file: VectorFile, read: (row: readonly (number | null)[], measure: number | undefined) => number | undefined): ObjectiveCandidate[] {
  return file.configs.map((_, c) => {
    const hard = read(file.hard[c]!, undefined);
    if (hard === undefined) return { measures: {}, skipped: "no layout on an input" };
    const measures: Record<string, number> = {};
    file.measures.forEach((id, m) => {
      const v = read(file.values[m]![c]!, m);
      if (v !== undefined) measures[id] = v;
    });
    return { measures, hard };
  });
}

/** This function gives the mean vector of each config over some inputs. An input where no config has a value of a measure does not count for that measure. */
function meanCandidates(file: VectorFile, inputs: readonly number[]): ObjectiveCandidate[] {
  const used = file.values.map((table) => inputs.filter((i) => table.some((row) => row[i] !== null)));
  return blend(file, (row, m) => {
    const list = m === undefined ? inputs : used[m]!;
    return list.length === 0 || list.some((i) => row[i] === null) ? undefined : mean(list.map((i) => row[i]!));
  });
}

/** The name of the region of all inputs. */
export const ALL_INPUTS = "all";

/** One region: the inputs with one value of one feature. */
export interface VectorRegion {
  readonly feature: string;
  readonly value: string;
  /** The places of its inputs in the file. */
  readonly inputs: readonly number[];
}

/** The smallest count of inputs of a region with an answer. */
export const MIN_REGION = 4;

/** This function gives the regions of a file, the region of all inputs first. A feature with one value gives no region. */
export function vectorRegions(file: VectorFile, minInputs: number = MIN_REGION): VectorRegion[] {
  const out: VectorRegion[] = [{ feature: ALL_INPUTS, value: ALL_INPUTS, inputs: file.inputs.map((_, i) => i) }];
  for (const [feature, values] of featureValues(file)) {
    if (values.length < 2) continue;
    for (const value of values) {
      const inputs = file.inputs.flatMap((input, i) => (input.features[feature] === value ? [i] : []));
      if (inputs.length >= minInputs) out.push({ feature, value, inputs });
    }
  }
  return out;
}

/** This function gives the values of each feature of the measured inputs, in the order of the text. The count `10` comes before `100`. */
export function featureValues(file: VectorFile): ReadonlyMap<string, readonly string[]> {
  const out = new Map<string, Set<string>>();
  for (const { features } of file.inputs) for (const [k, v] of Object.entries(features)) out.set(k, (out.get(k) ?? new Set()).add(v));
  return new Map([...out].map(([k, v]) => [k, [...v].sort((a, b) => a.localeCompare(b, "en", { numeric: true }))]));
}

/** The answer of an objective for one region. */
export interface RegionAnswer extends VectorRegion {
  /** The config with the best mean vector, or `undefined` when no config has a layout for each input of the region. */
  readonly config: string | undefined;
  /** The other configs with the same rank. */
  readonly equal: readonly string[];
  /** The best config that is not equal to the leader. */
  readonly next: string | undefined;
  /** The loss of each tier of the leader. */
  readonly losses: readonly number[];
  /** The count of the inputs where the leader also has the first rank on the one input. */
  readonly firsts: number;
}

/** This function gives the best config of each region for an objective, from the stored vectors. It starts no layout. It throws the errors of `rankByObjective`, and it throws when the file does not hold a measure of the objective. */
export function answerObjective(file: VectorFile, objective: Objective, registry: readonly MeasureEntry[], minInputs: number = MIN_REGION): RegionAnswer[] {
  const absent = objective.tiers.flatMap((t) => t.terms.map((x) => x.measure)).filter((id) => !file.measures.includes(id));
  if (absent.length > 0) throw new RangeError(`The file of the vectors has no values of ${absent.join(", ")}.`);
  const firsts = file.inputs.map((_, i) => new Set(leadersOf(rankByObjective(candidatesOn(file, i), objective, registry))));
  return vectorRegions(file, minInputs).map((region) => {
    const ranks = rankByObjective(meanCandidates(file, region.inputs), objective, registry);
    const [best, ...equal] = leadersOf(ranks);
    const next = ranks.find((r) => r.rank !== undefined && r.rank > 1);
    return {
      ...region,
      config: best === undefined ? undefined : file.configs[best],
      equal: equal.map((c) => file.configs[c]!),
      next: next === undefined ? undefined : file.configs[next.index],
      losses: ranks[0]?.losses ?? [],
      firsts: best === undefined ? 0 : region.inputs.filter((i) => firsts[i]!.has(best)).length,
    };
  });
}

/** This function gives the places of the candidates with the first rank. */
const leadersOf = (ranks: readonly ObjectiveRank[]): number[] => ranks.flatMap((r) => (r.rank === 1 ? [r.index] : []));

/** The candidates of the ridge penalty of `fitVectors`. */
export const VECTOR_LAMBDAS: readonly number[] = Object.freeze([0.3, 1, 3, 10, 30, 100]);

/** A fit of the vectors on the features of the inputs. */
export interface VectorFit {
  /** The ridge penalty with the smallest error on the inputs that the fit does not see. */
  readonly lambda: number;
  /**
   * The held-out R² of each measure, over all configs, with one input out at a time. The base is the mean of the config on the other inputs.
   * Below 0, that mean predicts the measure better than the features. A measure with one value for each config has `undefined`.
   */
  readonly r2: Readonly<Record<string, number | undefined>>;
  /** This function gives the weight of each measured input in the prediction for these features. The weights have the sum 1. */
  readonly weights: (features: Readonly<Record<string, string>>) => readonly number[];
  /** This function gives the predicted vector of each config for these features. */
  readonly predict: (features: Readonly<Record<string, string>>) => ObjectiveCandidate[];
  /** This function gives the predicted vector of each config for one measured input, from a fit that does not see the input. The fit keeps the answer, because it is the same for each objective. */
  readonly heldOut: (input: number) => readonly ObjectiveCandidate[];
  /** This function gives the mean vector of each config over the other inputs. The fit keeps the answer, because it is the same for each objective. */
  readonly heldOutMean: (input: number) => readonly ObjectiveCandidate[];
}

/**
 * This function fits a ridge regression of each measure of each config on the input features.
 *
 * All fits have the same inputs. Thus the prediction of a value is one weighted sum of its measured values, and the weights are the same for each measure and config.
 * A prediction stays between the smallest and the largest measured value of its config. The hard breaks of a prediction are a whole number.
 */
export function fitVectors(file: VectorFile, lambdas: readonly number[] = VECTOR_LAMBDAS): VectorFit {
  const columns = new Map<string, number>();
  for (const [feature, values] of featureValues(file)) if (values.length > 1) for (const value of values) columns.set(`${feature}=${value}`, columns.size + 1);
  const width = columns.size + 1;
  const rowOf = (features: Readonly<Record<string, string>>): number[] => [0, ...Object.entries(features).flatMap(([k, v]) => columns.get(`${k}=${v}`) ?? [])];
  const rows = file.inputs.map((i) => rowOf(i.features));
  /** This function gives the weights for one row. The input `out` does not count, and it gets the weight 0. */
  const weightsOf = (row: readonly number[], lambda: number, out?: number): number[] => {
    const gram = new Float64Array(width * width);
    rows.forEach((r, i) => {
      if (i !== out) for (const a of r) for (const b of r) if (b <= a) gram[a * width + b]! += 1;
    });
    const moment = new Float64Array(width);
    for (const a of row) moment[a] = 1;
    const beta = ridgeSolve(gram, moment, lambda, { free: [0] });
    return rows.map((r, i) => (i === out ? 0 : r.reduce((s, a) => s + beta[a]!, 0)));
  };
  const tables = file.values.map((table) => table.filter((row) => row.some((v) => v !== null)));
  const base = file.inputs.map((_, i) => file.inputs.map((_x, j) => (i === j ? 0 : 1)));
  /** This function gives the sum of the squared held-out errors of each measure. */
  const errorsOf = (held: readonly (readonly number[])[]): number[] => tables.map((table) => table.reduce((s, row) => s + held.reduce((t, w, i) => (row[i] === null ? t : t + ((weighted(row, w) ?? row[i]!) - row[i]!) ** 2), 0), 0));
  const floor = errorsOf(base);
  const tried = lambdas.map((lambda) => {
    const errors = errorsOf(rows.map((row, i) => weightsOf(row, lambda, i)));
    return { lambda, errors, total: errors.reduce((s, e, m) => s + (floor[m]! > 0 ? e / floor[m]! : 0), 0) };
  });
  const best = tried.reduce((a, b) => (b.total < a.total ? b : a));
  const weights = (features: Readonly<Record<string, string>>): readonly number[] => weightsOf(rowOf(features), best.lambda);
  return {
    lambda: best.lambda,
    r2: Object.fromEntries(file.measures.map((id, m) => [id, floor[m]! > 0 ? 1 - best.errors[m]! / floor[m]! : undefined])),
    weights,
    predict: (features) => predicted(file, weights(features)),
    heldOut: kept((input) => predicted(file, weightsOf(rows[input]!, best.lambda, input))),
    heldOutMean: kept((input) => meanCandidates(file, file.inputs.flatMap((_, i) => (i === input ? [] : [i])))),
  };
}

/** This function gives a read that calculates the candidates of each input one time. */
function kept(read: (input: number) => ObjectiveCandidate[]): (input: number) => readonly ObjectiveCandidate[] {
  const known = new Map<number, readonly ObjectiveCandidate[]>();
  return (input) => {
    const candidates = known.get(input) ?? read(input);
    known.set(input, candidates);
    return candidates;
  };
}

/** This function gives the weighted mean of the measured values of a row, between its smallest and its largest value. */
function weighted(row: readonly (number | null)[], weights: readonly number[]): number | undefined {
  let sum = 0;
  let total = 0;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < row.length; i++) {
    const v = row[i];
    const w = weights[i]!;
    if (v === null || v === undefined || w === 0) continue;
    sum += w * v;
    total += w;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  return lo > hi || !(total > 1e-9) ? undefined : Math.min(hi, Math.max(lo, sum / total));
}

/** This function gives the predicted vector of each config for the weights of the measured inputs. */
function predicted(file: VectorFile, weights: readonly number[]): ObjectiveCandidate[] {
  return blend(file, (row, m) => {
    // A config that failed on a measured input has no prediction, because the features do not tell where it fails.
    if (m === undefined && row.includes(null)) return undefined;
    const v = weighted(row, weights);
    return m === undefined && v !== undefined ? Math.round(v) : v;
  });
}

/** The quality of a choice of a config on inputs that the choice did not see. It is the mean share of the other configs that the chosen config beats or equals. */
export interface VectorSkill {
  /** The choice from the predicted vectors. */
  readonly model: number;
  /** The choice of one config for all inputs: the config with the best mean vector of the other inputs. */
  readonly single: number;
  readonly inputs: number;
}

/** This function measures the choice from a fit against the choice of one config for all inputs. It takes one input out at a time. */
export function vectorSkill(file: VectorFile, fit: Pick<VectorFit, "heldOut" | "heldOutMean">, objective: Objective, registry: readonly MeasureEntry[]): VectorSkill {
  const all = file.inputs.map((_, i) => i);
  const scores = all.flatMap((i) => {
    const actual = new Map(rankByObjective(candidatesOn(file, i), objective, registry).map((r) => [r.index, r.rank ?? file.configs.length]));
    const share = (candidates: readonly ObjectiveCandidate[]): number | undefined => {
      const pick = leadersOf(rankByObjective(candidates, objective, registry))[0];
      return pick === undefined ? undefined : [...actual].filter(([c, rank]) => c !== pick && rank >= actual.get(pick)!).length / Math.max(1, file.configs.length - 1);
    };
    const model = share(fit.heldOut(i));
    const single = share(fit.heldOutMean(i));
    return model === undefined || single === undefined ? [] : [{ model, single }];
  });
  return scores.length === 0 ? { model: NaN, single: NaN, inputs: 0 } : { model: mean(scores.map((s) => s.model)), single: mean(scores.map((s) => s.single)), inputs: scores.length };
}
