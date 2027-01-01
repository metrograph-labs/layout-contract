// The measure survey of L65: the measures of the contract and of the two engines that the joint bench runs.
// `node scripts/measure-survey.ts <YYYY-MM-DD>` writes `docs/measure-survey.json`. A test compares the file with `measureSurvey`.
import { createRequire } from "node:module";
import { MEASURES } from "@mark1russell7/highways";
import { MEASURE_REGISTRY, MEASURE_SURVEY_SCHEMA, type MeasureEntry, type MeasureSpec, type MeasureSurvey, NO_FINITE_RANGE, readUnit, type SurveyMeasure, type SurveySource, STRUCTURE_MEASURES } from "@mark1russell7/layout-contract";
import { MEASURE_SPECS } from "@mark1russell7/packing";
import { measureFacts } from "./measure-facts.ts";

const require = createRequire(import.meta.url);
const ownDeps = (require("../package.json") as { dependencies?: Record<string, string> }).dependencies ?? {};

/**
 * This function gives the version of a source package that the survey records.
 * A package of the same workspace (a `workspace:` range) gives "workspace": its version changes with each Version PR, and the survey must not change with it.
 */
export function surveyVersion(range: string | undefined, installed: string): string {
  return range?.startsWith("workspace:") ? "workspace" : installed;
}

const versionOf = (name: string): string => surveyVersion(ownDeps[name], (require(`${name}/package.json`) as { version: string }).version);

/** This function gives the unit fields of a row: the word of the registry, and the text of the source when it is another word. */
function unitOf(text: string): Pick<SurveyMeasure, "unit" | "declaredUnit"> {
  const { unit } = readUnit(text);
  return unit === text ? { unit } : { unit, declaredUnit: text };
}

/** This function adds the noise and the cost of an engine measure to its row. A measure without facts keeps its row, and a test names it. */
export function withFacts(source: string, row: SurveyMeasure): SurveyMeasure {
  const facts = measureFacts(source, row.id, row.family);
  return facts === undefined ? row : { ...row, noise: facts.noise, cost: facts.cost };
}

/** This function gives the survey row of a registry entry of the contract, with its noise, its cost and its scale. The default rules stay out of the row. */
export function entryRow(entry: MeasureEntry): SurveyMeasure {
  const rule = entry.normalize;
  const own = rule.kind === "scale" || (rule.kind === "none" && rule.reason !== NO_FINITE_RANGE);
  return { ...surveyRow(entry), noise: entry.noise, ...(entry.cost === undefined ? {} : { cost: entry.cost }), ...(own ? { normalize: rule } : {}) };
}

/** This function gives the survey row of a spec of the contract type. JSON has no `Infinity`, so a spec without an upper limit gets `max: null`. */
export function surveyRow(spec: MeasureSpec & Pick<SurveyMeasure, "states">): SurveyMeasure {
  return {
    id: spec.id,
    ...unitOf(spec.unit),
    direction: spec.direction,
    ...(spec.family === undefined ? {} : { family: spec.family }),
    min: spec.min,
    max: Number.isFinite(spec.max) ? spec.max : null,
    ...(spec.states === undefined ? {} : { states: spec.states }),
  };
}

/** A row of the table `MEASURES` of `highways`. The version 0.20.0 has no range, and the version after it has one on each row. */
interface RouteRow {
  readonly id: string;
  readonly name: string;
  readonly unit: string;
  readonly better: "lower" | "higher";
  readonly min?: number;
  readonly max?: number;
}

/**
 * This function gives the survey row of a measure of `highways`. The id is the name of the row, and the family is the id of the row.
 * JSON has no `Infinity`. Thus a row without a lower limit gets no `min`, and a row without an upper limit gets `max: null`.
 * A row without a range gets the range that its unit text names, for example `0 to 1`.
 */
export function routeRow(m: RouteRow): SurveyMeasure {
  const min = m.min !== undefined && Number.isFinite(m.min) ? { min: m.min } : {};
  const max = m.max === undefined ? {} : { max: Number.isFinite(m.max) ? m.max : null };
  const { min: low, max: high } = readUnit(m.unit);
  const named = m.min === undefined && m.max === undefined && low !== undefined && high !== undefined ? { min: low, max: high } : {};
  return { id: m.name, ...unitOf(m.unit), direction: m.better, family: m.id, ...named, ...min, ...max };
}

const byId = (a: SurveyMeasure, b: SurveyMeasure): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * This function gives the survey of the measures of the installed packages, on the day `date`.
 *
 * - The contract gives `MEASURE_REGISTRY` and `STRUCTURE_MEASURES`.
 * - `@mark1russell7/packing` gives `MEASURE_SPECS`, with the balance specs of the contract.
 * - `@mark1russell7/highways` gives `MEASURES`. `routeRow` keeps the range of a row that has one.
 *
 * `measureFacts` gives the noise and the cost of the engine measures, because the engines do not declare them.
 * The versions are the versions that the joint bench installs. Thus the survey changes when the bench updates an engine.
 */
export function measureSurvey(date: string): MeasureSurvey {
  const sources: SurveySource[] = [
    { package: "@mark1russell7/layout-contract", version: versionOf("@mark1russell7/layout-contract"), measures: [...MEASURE_REGISTRY, ...STRUCTURE_MEASURES].map(entryRow).sort(byId) },
    { package: "@mark1russell7/packing", version: versionOf("@mark1russell7/packing"), measures: Object.values(MEASURE_SPECS).map((s) => withFacts("@mark1russell7/packing", surveyRow(s))).sort(byId) },
    {
      package: "@mark1russell7/highways",
      version: versionOf("@mark1russell7/highways"),
      measures: MEASURES.map((m) => withFacts("@mark1russell7/highways", routeRow(m))).sort(byId),
    },
  ];
  return { schema: MEASURE_SURVEY_SCHEMA, date, sources };
}
