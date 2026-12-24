import { type CostOrder, INTERACTION_STATES, type InteractionState, isCostOrder, measureEntry, type EntryFacts, type MeasureEntry, type MeasureNormalize, NOISE_KINDS, type NoiseKind } from "./measure-registry.ts";
import type { Direction } from "./measures.ts";

/** The schema of a measure survey. */
export const MEASURE_SURVEY_SCHEMA = "measure-survey/1";

/** One measure of a source, with the unit in the words of the registry. A measure without a range has no `min` and no `max`. A measure with no limit on the two sides has `max: null` and no `min`. */
export interface SurveyMeasure {
  readonly id: string;
  readonly unit: string;
  readonly direction: Direction;
  readonly family?: string;
  readonly min?: number;
  /** The highest value. JSON has no `Infinity`, so `null` tells that the measure has no upper limit. */
  readonly max?: number | null;
  /** The interaction states where the measure has another value. */
  readonly states?: readonly InteractionState[];
  /** The unit text of the source, when the survey holds another word for the same unit. */
  readonly declaredUnit?: string;
  /** The noise of the measure. Without it, an entry of the survey is `exact`. */
  readonly noise?: NoiseKind;
  /** The cost of one read of the measure. Without it, the cost is not known. */
  readonly cost?: CostOrder;
  /** The normalization of the measure. Without it, the range gives the default rule. */
  readonly normalize?: MeasureNormalize;
}

/** The measures of one package at one version. */
export interface SurveySource {
  readonly package: string;
  readonly version: string;
  readonly measures: readonly SurveyMeasure[];
}

/** A list of the measures of each package, kept as data in `docs/measure-survey.json`. */
export interface MeasureSurvey {
  readonly schema: typeof MEASURE_SURVEY_SCHEMA;
  /** The day of the survey, as `YYYY-MM-DD`. */
  readonly date: string;
  readonly sources: readonly SurveySource[];
}

/**
 * Two measures of two sources with one name after the stage, for example `pack.fill` and `joint.fill`, and another unit or direction.
 * The name after the stage is the id without its first part.
 */
export interface TwinConflict {
  readonly name: string;
  readonly field: "unit" | "direction";
  /** The id and the value of each measure of the twins. */
  readonly values: readonly { readonly id: string; readonly source: string; readonly value: string }[];
}

/** The facts of a survey that feed the idea queue. */
export interface SurveyFindings {
  /** The count of the distinct ids over all sources. */
  readonly ids: number;
  /** The count of the measures of each source. */
  readonly bySource: Readonly<Record<string, number>>;
  /** The ids that two sources declare, with another unit or direction. */
  readonly conflicts: readonly { readonly id: string; readonly field: "unit" | "direction"; readonly sources: readonly string[] }[];
  /** The twins of two sources with another unit or another direction. */
  readonly twins: readonly TwinConflict[];
  /** The ids without a range. An objective cannot normalize them with the rule `range` or `scale`. */
  readonly noRange: readonly string[];
  /** The distinct units, with the count of the measures of each. */
  readonly units: Readonly<Record<string, number>>;
  /** The ids without a cost. */
  readonly noCost: readonly string[];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** This function gives the faults of a survey, as plain text. An empty list tells that the survey is good. */
export function checkSurvey(v: unknown): string[] {
  const out: string[] = [];
  if (!isObj(v)) return ["the survey is not an object"];
  if (v["schema"] !== MEASURE_SURVEY_SCHEMA) out.push(`the schema is not ${MEASURE_SURVEY_SCHEMA}`);
  if (typeof v["date"] !== "string" || !DATE.test(v["date"])) out.push("the date is not YYYY-MM-DD");
  const sources = v["sources"];
  if (!Array.isArray(sources) || sources.length === 0) return [...out, "the survey has no sources"];
  const names = new Set<string>();
  for (const [i, s] of sources.entries()) {
    const at = `sources[${i}]`;
    if (!isObj(s)) {
      out.push(`${at} is not an object`);
      continue;
    }
    if (typeof s["package"] !== "string" || s["package"].length === 0) out.push(`${at}.package is empty`);
    else if (names.has(s["package"])) out.push(`${at}.package ${s["package"]} is not unique`);
    else names.add(s["package"]);
    if (typeof s["version"] !== "string" || s["version"].length === 0) out.push(`${at}.version is empty`);
    const measures = s["measures"];
    if (!Array.isArray(measures)) {
      out.push(`${at}.measures is not a list`);
      continue;
    }
    const ids = new Set<string>();
    for (const [j, m] of measures.entries()) {
      const mat = `${at}.measures[${j}]`;
      if (!isObj(m)) {
        out.push(`${mat} is not an object`);
        continue;
      }
      if (typeof m["id"] !== "string" || m["id"].length === 0) out.push(`${mat}.id is empty`);
      else if (ids.has(m["id"])) out.push(`${mat}.id ${m["id"]} is not unique in its source`);
      else ids.add(m["id"]);
      if (typeof m["unit"] !== "string" || m["unit"].length === 0) out.push(`${mat}.unit is empty`);
      if (m["direction"] !== "lower" && m["direction"] !== "higher") out.push(`${mat}.direction is not lower or higher`);
      const states = m["states"];
      if (states !== undefined && !(Array.isArray(states) && states.length > 0 && states.every((s) => INTERACTION_STATES.includes(s as InteractionState)))) out.push(`${mat}.states is not a list of ${INTERACTION_STATES.join(", ")}`);
      const min = m["min"];
      const max = m["max"];
      if (min === undefined ? max !== undefined && max !== null : max === undefined) out.push(`${mat} has min or max, not both`);
      if (m["declaredUnit"] !== undefined && (typeof m["declaredUnit"] !== "string" || m["declaredUnit"].length === 0 || m["declaredUnit"] === m["unit"])) out.push(`${mat}.declaredUnit is not another word than the unit`);
      if (m["noise"] !== undefined && !NOISE_KINDS.includes(m["noise"] as NoiseKind)) out.push(`${mat}.noise is not one of ${NOISE_KINDS.join(", ")}`);
      if (m["cost"] !== undefined && !isCostOrder(m["cost"])) out.push(`${mat}.cost is not an order of growth`);
      if (min !== undefined && (typeof min !== "number" || !Number.isFinite(min))) out.push(`${mat}.min is not a finite number`);
      if (max !== undefined && max !== null && (typeof max !== "number" || !Number.isFinite(max) || !(typeof min === "number" && max > min))) out.push(`${mat}.max is not a number above min, or null`);
    }
  }
  return out;
}

/** This function gives the name of an id after its stage: the id without its first part. An id without a dot is its own name. */
export function nameAfterStage(id: string): string {
  const dot = id.indexOf(".");
  return dot < 0 ? id : id.slice(dot + 1);
}

/** This function gives the findings of a good survey. `checkSurvey` examines the survey first. */
export function surveyFindings(survey: MeasureSurvey): SurveyFindings {
  const bySource: Record<string, number> = {};
  const byId = new Map<string, { source: string; m: SurveyMeasure }[]>();
  const units: Record<string, number> = {};
  const noRange = new Set<string>();
  const noCost = new Set<string>();
  for (const s of survey.sources) {
    bySource[s.package] = s.measures.length;
    for (const m of s.measures) {
      const list = byId.get(m.id) ?? [];
      list.push({ source: s.package, m });
      byId.set(m.id, list);
      units[m.unit] = (units[m.unit] ?? 0) + 1;
      if (m.min === undefined) noRange.add(m.id);
      if (m.cost === undefined) noCost.add(m.id);
    }
  }
  const conflicts: { id: string; field: "unit" | "direction"; sources: string[] }[] = [];
  for (const [id, list] of byId)
    for (const field of ["unit", "direction"] as const)
      if (new Set(list.map((e) => e.m[field])).size > 1) conflicts.push({ id, field, sources: list.map((e) => e.source) });

  const byName = new Map<string, { id: string; source: string; m: SurveyMeasure }[]>();
  for (const [id, list] of byId) {
    const name = nameAfterStage(id);
    const group = byName.get(name) ?? [];
    for (const e of list) group.push({ id, ...e });
    byName.set(name, group);
  }
  const twins: TwinConflict[] = [];
  for (const [name, group] of [...byName].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (new Set(group.map((e) => e.source)).size < 2) continue;
    for (const field of ["unit", "direction"] as const)
      if (new Set(group.map((e) => e.m[field])).size > 1) twins.push({ name, field, values: group.map((e) => ({ id: e.id, source: e.source, value: e.m[field] })) });
  }
  return { ids: byId.size, bySource, conflicts, twins, noRange: [...noRange].sort(), units, noCost: [...noCost].sort() };
}

/**
 * This function gives the registry entry of each measure of a survey, so an objective can use the measures of each engine.
 * A measure with no range gets the range `-Infinity` to `Infinity` and the rule `none`. The noise, the cost and the normalization come from the survey.
 * The caller gives the added facts of a measure by its id, and these facts win over the survey.
 * When two sources declare one id, the first source wins.
 */
export function surveyEntries(survey: MeasureSurvey, facts: Readonly<Record<string, Omit<EntryFacts, "source">>> = {}): MeasureEntry[] {
  const out = new Map<string, MeasureEntry>();
  for (const source of survey.sources)
    for (const m of source.measures) {
      if (out.has(m.id)) continue;
      const spec = { id: m.id, unit: m.unit, direction: m.direction, min: m.min ?? -Infinity, max: m.max ?? Infinity, ...(m.family === undefined ? {} : { family: m.family }) };
      const own = {
        ...(m.states === undefined ? {} : { states: m.states }),
        ...(m.noise === undefined ? {} : { noise: m.noise }),
        ...(m.cost === undefined ? {} : { cost: m.cost }),
        ...(m.normalize === undefined ? {} : { normalize: m.normalize }),
      };
      out.set(m.id, measureEntry(spec, { ...own, ...(Object.hasOwn(facts, m.id) ? facts[m.id] : {}), source: source.package }));
    }
  return [...out.values()];
}
