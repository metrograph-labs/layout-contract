// The file `efficacy.json` of an epoch of the sweep (`docs/SWEEP.md`, "Efficacy maps"): its types and its parser. This module has no Node imports, so the site reads the file with it.
import { isRecord } from "@mark1russell7/optional/read";

/** The schema of an efficacy map. */
export const EFFICACY_SCHEMA = "efficacy-map/1";

/** The measures of an efficacy map. `score` is `sweep.score`, `time` is the natural log of the milliseconds, and `stability` is `joint.stability.mean`. */
export const EFFICACY_MEASURES = ["score", "time", "stability"] as const;
/** One measure of an efficacy map. */
export type EfficacyMeasure = (typeof EFFICACY_MEASURES)[number];

/** An estimate with its interval from a bootstrap over the specs. */
export interface EfficacyInterval {
  readonly estimate: number;
  readonly low: number;
  readonly high: number;
}

/** The effect of one feature value on one measure of a config: the mean difference from the config over its inputs. The interval is at 95 %, with no correction. */
export interface EfficacyEffect extends EfficacyInterval {
  readonly feature: string;
  readonly value: string;
  /** The count of the specs with this value. */
  readonly specs: number;
}

/** The fit of one measure of one config on the input features. */
export interface EfficacyFit {
  readonly config: string;
  readonly measure: EfficacyMeasure;
  readonly specs: number;
  /** The mean of the measure over the specs. */
  readonly mean: number;
  readonly lambda: number;
  /** The held-out R² over the folds, or `null` for a measure with one value. Below 0, the mean of the config is a better model than the features. */
  readonly r2: number | null;
  readonly effects: readonly EfficacyEffect[];
}

/** A measure of a config with no fit, and the reason. */
export interface EfficacyNoRead {
  readonly config: string;
  readonly measure: EfficacyMeasure;
  readonly reason: string;
}

/** The performance profile of one config: the share of the inputs with a ratio of at most each `t`, in the order of `EfficacyMap.ratios`. */
export interface EfficacyProfile {
  readonly config: string;
  readonly shares: readonly EfficacyInterval[];
}

/** One config of a Pareto front. */
export interface EfficacyFrontPoint {
  readonly config: string;
  /** The mean of the score, the mean milliseconds and, for a front of three objectives, the mean stability. */
  readonly score: number;
  readonly ms: number;
  readonly stability?: number;
  /** This value is `true` when no other config dominates the config. */
  readonly front: boolean;
  /** The share of the bootstrap samples with the config on the front. */
  readonly share: number;
}

/** One Pareto front: the configs on it, and each other config that is on it in `EfficacyMap.frontShare` of the samples or more. */
export interface EfficacyFront {
  /** `all` for each headline input, else a board kind. */
  readonly kind: string;
  readonly objectives: readonly EfficacyMeasure[];
  readonly configs: number;
  readonly specs: number;
  /** This value is `true` when each bootstrap sample draws the times too. With `false`, the time of a config is one fixed value. */
  readonly timesDrawn: boolean;
  readonly points: readonly EfficacyFrontPoint[];
}

/** The references of a win region: the best single config of all inputs, and the incumbent of the sweep. */
export const EFFICACY_REFERENCES = ["best", "incumbent"] as const;
/** One reference of a win region. */
export type EfficacyReference = (typeof EFFICACY_REFERENCES)[number];

/**
 * The verdict of a region against a reference.
 * `win`: the corrected p and the corrected interval show a gain, and more than half of the folds choose the same config.
 * `no one config`: the same gain, but half of the folds or more choose another config. `tie`: none of these.
 */
export type EfficacyVerdict = "win" | "no one config" | "tie";

/**
 * The mean difference of the config of a region from one reference. Its interval has the level `1 - level / tests` of the map.
 * The interval and the p are corrected for the choice of the config from all configs (`bestOfMany`).
 */
export interface EfficacyVersus extends EfficacyInterval {
  readonly reference: EfficacyReference;
  /** The one-sided p of the region, and its Holm value over all tests of the map. */
  readonly p: number;
  readonly adjusted: number;
  /** The mean difference when the other folds choose the configs. It tells what a selector gets on new inputs, and it has no interval. */
  readonly heldOut: number;
  readonly verdict: EfficacyVerdict;
}

/** One region of the feature space: one value of one feature. A region with `noRead` has no `versus`. */
export interface EfficacyRegion {
  readonly feature: string;
  readonly value: string;
  readonly specs: number;
  /** The config with the best mean on the specs of the region, and the count of the folds that choose it too. A region with no read has `null` and 0. */
  readonly config: string | null;
  readonly folds: number;
  readonly versus: readonly EfficacyVersus[];
  /** The reason of a region with no read. */
  readonly noRead?: string;
}

/** The efficacy maps of one epoch. */
export interface EfficacyMap {
  readonly schema: typeof EFFICACY_SCHEMA;
  readonly epoch: string;
  readonly corpus: string;
  /** The date of the last night of the state. */
  readonly night: string;
  readonly seed: number;
  readonly inputs: number;
  readonly specs: number;
  /** The count of the configs with a value on each headline input, and the count of the configs with values that miss an input. */
  readonly configs: number;
  readonly incomplete: number;
  /** The best single config of all inputs, and the incumbent. */
  readonly best: string;
  readonly incumbent: string;
  /** The short name of each config that the map names. */
  readonly labels: Readonly<Record<string, string>>;
  readonly folds: number;
  readonly minSpecs: number;
  /** The level of the whole family of the regions, and the count of its tests. */
  readonly level: number;
  readonly tests: number;
  readonly regions: readonly EfficacyRegion[];
  readonly fits: readonly EfficacyFit[];
  readonly noFits: readonly EfficacyNoRead[];
  readonly ratios: readonly number[];
  readonly profiles: readonly EfficacyProfile[];
  readonly frontShare: number;
  readonly fronts: readonly EfficacyFront[];
}

const VERDICTS: readonly string[] = ["win", "no one config", "tie"];
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isInterval = (v: unknown): v is EfficacyInterval => isRecord(v) && isNumber(v["estimate"]) && isNumber(v["low"]) && isNumber(v["high"]) && v["low"] <= v["high"];
const isText = (v: unknown): v is string => typeof v === "string" && v !== "";
/** This function gives a fault for each item of a list that `ok` refuses, or one fault for a value that is not a list. */
const faultsOf = (v: unknown, name: string, ok: (item: Record<string, unknown>) => boolean): string[] =>
  Array.isArray(v) ? v.flatMap((item: unknown, i) => (isRecord(item) && ok(item) ? [] : [`${name}[${i}] is not valid`])) : [`${name} is not a list`];

/** This function gives the faults of one region. Each verdict needs its interval, and a win needs its config and an interval above 0. */
function regionFaults(v: unknown, at: string): string[] {
  if (!isRecord(v) || !isText(v["feature"]) || !isText(v["value"]) || !isNumber(v["specs"])) return [`${at} has no feature, value or specs`];
  const versus = v["versus"];
  if (!Array.isArray(versus)) return [`${at}.versus is not a list`];
  if (v["noRead"] !== undefined) return isText(v["noRead"]) && versus.length === 0 ? [] : [`${at} has no read, so it has a reason and no difference`];
  if (!isText(v["config"]) || versus.length === 0) return [`${at} has no config or no difference`];
  return versus.flatMap((d: unknown, i): string[] => {
    const name = `${at}.versus[${i}]`;
    if (!isInterval(d)) return [`${name} has no interval`];
    const row = d as unknown as Record<string, unknown>;
    if (!EFFICACY_REFERENCES.includes(row["reference"] as EfficacyReference) || !isNumber(row["p"]) || !isNumber(row["heldOut"]) || !isNumber(row["adjusted"]) || !VERDICTS.includes(row["verdict"] as string)) return [`${name} is not valid`];
    if (row["verdict"] === "win" && !(d.low > 0)) return [`${name} is a win with an interval that is not above 0`];
    return [];
  });
}

/**
 * This function reads an efficacy map from the JSON value of its file. It gives the map, or the list of its faults.
 * A region with a verdict and no interval is a fault, because a win region without an interval is not a result.
 */
export function readEfficacyMap(value: unknown): EfficacyMap | string[] {
  if (!isRecord(value)) return ["The file is not an object."];
  if (value["schema"] !== EFFICACY_SCHEMA) return [`The schema is not ${EFFICACY_SCHEMA}.`];
  const faults: string[] = [];
  for (const key of ["epoch", "corpus", "best", "incumbent"]) if (!isText(value[key])) faults.push(`${key} is not a text`);
  if (typeof value["night"] !== "string") faults.push("night is not a text");
  for (const key of ["seed", "inputs", "specs", "configs", "incomplete", "folds", "minSpecs", "level", "tests", "frontShare"]) if (!isNumber(value[key])) faults.push(`${key} is not a number`);
  const labels = value["labels"];
  if (!isRecord(labels) || !Object.values(labels).every(isText)) faults.push("labels is not a record of texts");
  if (!Array.isArray(value["ratios"]) || !value["ratios"].every(isNumber)) faults.push("ratios is not a list of numbers");
  const regions = value["regions"];
  if (Array.isArray(regions)) faults.push(...regions.flatMap((r: unknown, i) => regionFaults(r, `regions[${i}]`)));
  else faults.push("regions is not a list");
  const measure = (v: unknown): boolean => EFFICACY_MEASURES.includes(v as EfficacyMeasure);
  faults.push(
    ...faultsOf(value["fits"], "fits", (f) => isText(f["config"]) && measure(f["measure"]) && isNumber(f["mean"]) && (f["r2"] === null || isNumber(f["r2"])) && Array.isArray(f["effects"]) && f["effects"].every((e: unknown) => isInterval(e) && isText((e as unknown as Record<string, unknown>)["feature"]) && isText((e as unknown as Record<string, unknown>)["value"]))),
    ...faultsOf(value["noFits"], "noFits", (f) => isText(f["config"]) && measure(f["measure"]) && isText(f["reason"])),
    ...faultsOf(value["profiles"], "profiles", (p) => isText(p["config"]) && Array.isArray(p["shares"]) && p["shares"].length === (value["ratios"] as unknown[] | undefined)?.length && p["shares"].every(isInterval)),
    ...faultsOf(value["fronts"], "fronts", (f) => isText(f["kind"]) && Array.isArray(f["objectives"]) && f["objectives"].every(measure) && Array.isArray(f["points"]) && f["points"].every((p: unknown) => isRecord(p) && isText(p["config"]) && isNumber(p["score"]) && isNumber(p["ms"]) && isNumber(p["share"]) && typeof p["front"] === "boolean")),
  );
  return faults.length > 0 ? faults : (value as unknown as EfficacyMap);
}
