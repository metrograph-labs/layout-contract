// The file `atlas.json` of an epoch of the sweep (`docs/ATLAS.md`): its types and its parser. This module has no Node imports, so the site reads the file with it.
import { checkSolvedProof, type LeaderRead, type SolvedField } from "@mark1russell7/layout-contract";
import { isRecord } from "@mark1russell7/optional/read";
import type { EfficacyInterval } from "./efficacy-file.ts";

/** The schema of an atlas. */
export const ATLAS_SCHEMA = "joint-atlas/1";

/** The schema of the theory of the strategies. */
export const THEORY_SCHEMA = "joint-theory/1";

/**
 * The source of a claim about a strategy. `engine` is a fact of the code or the text of the engine.
 * `method` is a fact of the published method, and nobody proved it for the code of the engine. `none` is no known fact.
 */
export type TheoryBasis = "engine" | "method" | "none";

/** One claim about a strategy. */
export interface TheoryClaim {
  readonly text: string;
  readonly basis: TheoryBasis;
}

/** The theory of one strategy: a pack entry or a router of the joint space. */
export interface TheoryRow {
  readonly part: "pack" | "route";
  /** The id of the option in the joint space. */
  readonly id: string;
  /** The method and its source. */
  readonly method: string;
  readonly url?: string;
  readonly cost: TheoryClaim;
  readonly guarantee: TheoryClaim;
}

/** One option of a stage of the joint space, with its results and its theory. */
export interface AtlasStrategy {
  /** The stage of the joint space, for example `packing.entry`. */
  readonly stage: string;
  readonly option: string;
  /** The count of the configs with this option and a value on each headline input. */
  readonly configs: number;
  /** The config with the best mean score, and the mean. */
  readonly best: string;
  readonly mean: number;
  /** The response to the input: the mean score of the best config, by feature and by value. */
  readonly response: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly theory?: Omit<TheoryRow, "part" | "id">;
}

/**
 * The response to one change of a config with all other choices fixed: `from` becomes `to` in one stage or in one param.
 * `change` is the mean difference of the score over the pairs of configs. Its interval is a bootstrap over the specs.
 */
export interface AtlasStep {
  /** The stage, or the stage and the param, for example `lanes.mode.sides.cap`. */
  readonly name: string;
  readonly from: string;
  readonly to: string;
  readonly pairs: number;
  readonly change: EfficacyInterval;
}

/** The first-order index of one stage: its share of the variance of the score inside an input. */
export interface AtlasSensitivity extends EfficacyInterval {
  readonly stage: string;
}

/** The distance of the leader of a region from a proven bound of one measure. */
export interface AtlasBound {
  readonly measure: string;
  readonly best: number;
  readonly bound: number;
}

/** One region of the input space: one value of one feature, or each input. */
export interface AtlasRegion extends SolvedField {
  readonly feature: string;
  readonly value: string;
  readonly specs: number;
  /** The config with the best mean score. A region with too few specs has `null`, and no other value. */
  readonly leader: string | null;
  /** The second config, and the mean difference of the leader from it. */
  readonly second?: string;
  readonly margin?: EfficacyInterval;
  /** The share of the bootstrap samples of the specs where the leader has the best mean. */
  readonly confidence?: number;
  /** The mean score of the leader and its upper bound. */
  readonly score?: AtlasBound;
  /** The mean route length of the best config of the baseline arm on each input, and its lower bound. The state has no route length of another config. */
  readonly routes?: AtlasBound;
  /** The share of the inputs where the leader does not reach the floor of the sweep. Its bound is 0. */
  readonly misses?: number;
  /** The leader of each night, oldest first. */
  readonly reads: readonly LeaderRead[];
}

/** The atlas of the joint space on one night. */
export interface JointAtlas {
  readonly schema: typeof ATLAS_SCHEMA;
  readonly epoch: string;
  readonly corpus: string;
  readonly night: string;
  readonly inputs: number;
  readonly specs: number;
  readonly configs: number;
  /** The rule of a solved region: the largest distance to the bound, the weeks of one leader, and the days between two reads. */
  readonly rule: { readonly within: number; readonly weeks: number; readonly maxGapDays: number };
  readonly labels: Readonly<Record<string, string>>;
  readonly strategies: readonly AtlasStrategy[];
  readonly steps: readonly AtlasStep[];
  readonly sensitivity: readonly AtlasSensitivity[];
  readonly regions: readonly AtlasRegion[];
  /** The count of the solved regions, and the share of the specs in one or more of them. */
  readonly solved: { readonly regions: number; readonly specs: number; readonly share: number };
  /** The count of the inputs with a score above their bound. The bound of such an input is then 1. */
  readonly brokenBounds: number;
}

/** This function gives the key of a region in a list of reads. */
export function regionKey(region: Pick<AtlasRegion, "feature" | "value">): string {
  return `${region.feature}=${region.value}`;
}

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isText = (v: unknown): v is string => typeof v === "string" && v !== "";
const isInterval = (v: unknown): boolean => isRecord(v) && isNumber(v["estimate"]) && isNumber(v["low"]) && isNumber(v["high"]);
const isBound = (v: unknown): boolean => v === undefined || (isRecord(v) && isText(v["measure"]) && isNumber(v["best"]) && isNumber(v["bound"]));
const isRead = (v: unknown): boolean => isRecord(v) && isText(v["date"]) && isText(v["leader"]);
/** This function gives a fault for each item of a list that `ok` refuses, or one fault for a value that is not a list. */
const faultsOf = (v: unknown, name: string, ok: (item: Record<string, unknown>) => boolean): string[] =>
  Array.isArray(v) ? v.flatMap((item: unknown, i) => (isRecord(item) && ok(item) ? [] : [`${name}[${i}] is not valid`])) : [`${name} is not a list`];

/**
 * This function reads an atlas from the JSON value of its file. It gives the atlas, or the list of its faults.
 * It examines the proof of each solved region again (`checkSolvedProof`).
 */
export function readAtlas(value: unknown): JointAtlas | string[] {
  if (!isRecord(value)) return ["The file is not an object."];
  if (value["schema"] !== ATLAS_SCHEMA) return [`The schema is not ${ATLAS_SCHEMA}.`];
  const faults: string[] = [];
  for (const key of ["epoch", "corpus", "night"]) if (!isText(value[key])) faults.push(`${key} is not a text`);
  for (const key of ["inputs", "specs", "configs", "brokenBounds"]) if (!isNumber(value[key])) faults.push(`${key} is not a number`);
  const { labels, rule, solved } = value;
  if (!isRecord(labels) || !Object.values(labels).every(isText)) faults.push("labels is not a record of texts");
  if (!isRecord(rule) || !isNumber(rule["within"]) || !isNumber(rule["weeks"])) faults.push("rule is not valid");
  if (!isRecord(solved) || !isNumber(solved["regions"]) || !isNumber(solved["share"])) faults.push("solved is not valid");
  faults.push(
    ...faultsOf(value["strategies"], "strategies", (s) => isText(s["stage"]) && isText(s["option"]) && isText(s["best"]) && isNumber(s["mean"]) && isNumber(s["configs"]) && isRecord(s["response"])),
    ...faultsOf(value["steps"], "steps", (s) => isText(s["name"]) && isText(s["from"]) && isText(s["to"]) && isNumber(s["pairs"]) && isInterval(s["change"])),
    ...faultsOf(value["sensitivity"], "sensitivity", (s) => isText(s["stage"]) && isInterval(s)),
    ...faultsOf(value["regions"], "regions", (r) => {
      if (!isText(r["feature"]) || !isText(r["value"]) || !isNumber(r["specs"]) || !Array.isArray(r["reads"]) || !r["reads"].every(isRead)) return false;
      if (r["leader"] === null) return true;
      return isText(r["leader"]) && isInterval(r["margin"]) && isNumber(r["confidence"]) && isBound(r["score"]) && isBound(r["routes"]);
    }),
  );
  if (Array.isArray(value["regions"]))
    value["regions"].forEach((r: unknown, i) => {
      if (isRecord(r) && r["solved"] !== undefined) faults.push(...checkSolvedProof(r["solved"]).map((fault) => `regions[${i}].${fault}`));
    });
  return faults.length > 0 ? faults : (value as unknown as JointAtlas);
}
