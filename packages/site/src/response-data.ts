// The data file of the response explorer (`data/response/<run>.json`): its form, its check and its words.
// The build and the page read this file. The script scripts/joint-data.ts makes the data file from the `response.json` of a joint report.
import { isRecord } from "@mark1russell7/optional/read";
import { openRecord } from "@mark1russell7/site-pages/explorer";
import { isCount } from "./values.ts";

/** The schema of a data file of the explorer. */
export const RESPONSE_SCHEMA = "site-response/1";

/** The schema of the file `response.json` that `bench.ts analyze` writes. */
export const REPORT_SCHEMA = "joint-response/1";

/** The most characters of a data file. The page loads the whole file, and a sample of 3636 records has approximately 4 million. */
export const RESPONSE_MAX_LENGTH = 6_000_000;

/** This function gives the problem of a file that is too long. */
const tooLong = (length: number): string => `the file has ${length} characters, and the limit is ${RESPONSE_MAX_LENGTH}`;

/** The facts of the sample of the records. */
export interface ResponseSample {
  readonly seed: number;
  readonly points: number;
  readonly of: number;
  readonly specs: number;
  readonly packs: readonly string[];
  readonly routers: readonly string[];
}

/** One data file of the explorer. */
export interface ResponseFile {
  readonly schema: typeof RESPONSE_SCHEMA;
  /** The id of the CI run that measured the records. */
  readonly run: string;
  readonly date: string;
  readonly corpus: string;
  readonly versions: Readonly<Record<string, string>>;
  readonly sample: ResponseSample;
  /** The record `response-records/1`. Only `openRecord` reads it. */
  readonly record: unknown;
}

/** This function gives the problems of the sample of a file. The count of the points is the count of the record, so the words of the page stay true. */
function sampleProblems(sample: unknown, points: number | undefined): string[] {
  if (!isRecord(sample)) return ["sample is not an object"];
  const bad = ["seed", "points", "of", "specs"].filter((key) => !isCount(sample[key])).map((key) => `sample.${key} is not a whole number from 0`);
  const isNames = (value: unknown): boolean => Array.isArray(value) && value.length > 0 && value.every((name) => typeof name === "string");
  bad.push(...["packs", "routers"].filter((key) => !isNames(sample[key])).map((key) => `sample.${key} is not a list of names`));
  if (bad.length > 0) return bad;
  const out: string[] = [];
  if (Number(sample["points"]) > Number(sample["of"])) out.push("the sample has more points than the run has records");
  if (points !== undefined && points !== sample["points"]) out.push(`the sample states ${String(sample["points"])} points, and the record has ${points}`);
  return out;
}

/** This function gives the problems of a data file of the explorer. An empty list tells that the page can show it. */
export function checkResponse(value: unknown): string[] {
  if (!isRecord(value)) return ["the file is not an object"];
  const out: string[] = [];
  if (value["schema"] !== RESPONSE_SCHEMA) out.push(`the schema is not ${RESPONSE_SCHEMA}`);
  if (typeof value["run"] !== "string" || !/^\d+$/.test(value["run"])) out.push("run is not the id of a CI run");
  if (typeof value["date"] !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value["date"])) out.push("date is not YYYY-MM-DD");
  if (typeof value["corpus"] !== "string" || value["corpus"] === "") out.push("corpus is not a name");
  const versions = value["versions"];
  if (!isRecord(versions) || Object.keys(versions).length === 0 || Object.values(versions).some((v) => typeof v !== "string")) out.push("versions does not name the engines");
  const parsed = openRecord(value["record"]);
  if (!parsed.ok) out.push(...parsed.faults.map((fault) => `record${fault.path === "" ? "" : `.${fault.path}`}: ${fault.message}`));
  out.push(...sampleProblems(value["sample"], parsed.ok ? parsed.record.points.length : undefined));
  return out;
}

/** This function gives the problems of the text of a data file with this name. The name is `<run>.json`. */
export function checkResponseFile(name: string, text: string): string[] {
  if (text.length > RESPONSE_MAX_LENGTH) return [tooLong(text.length)];
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return [`the file is not valid JSON: ${(error as Error).message}`];
  }
  const run = isRecord(value) ? String(value["run"]) : "";
  return [...checkResponse(value), ...(`${run}.json` === name ? [] : [`the file name is not <run>.json for the run ${run}`])];
}

/** The facts of a run that its `response.json` does not hold. */
export interface ResponseFacts {
  readonly run: string;
  readonly date: string;
  readonly versions: Readonly<Record<string, string>>;
}

/** This function makes the data file from the `response.json` of a report. It throws an `Error` with each problem of the result. */
export function responseFile(report: unknown, facts: ResponseFacts): ResponseFile {
  if (!isRecord(report) || report["schema"] !== REPORT_SCHEMA) throw new Error(`The file does not have the schema ${REPORT_SCHEMA}.`);
  const file = { schema: RESPONSE_SCHEMA, run: facts.run, date: facts.date, corpus: report["corpus"], versions: { ...facts.versions }, sample: report["sample"], record: report["record"] };
  const { length } = JSON.stringify(file);
  const problems = [...checkResponse(file), ...(length > RESPONSE_MAX_LENGTH ? [tooLong(length)] : [])];
  if (problems.length > 0) throw new Error(`The response file is not good: ${problems.join("; ")}`);
  return file as ResponseFile;
}

/** This function gives the path of the newest run from the paths of the data files. A later CI run has a larger id. */
export function newestResponse(paths: readonly string[]): string | undefined {
  const runOf = (path: string): string => path.replace(/^.*\//, "").replace(/\.json$/, "");
  return [...paths].sort((a, b) => runOf(b).localeCompare(runOf(a), "en", { numeric: true }))[0];
}

/** The measure of the first view. */
const FIRST_MEASURE = "joint.fill";

/** The dimension of the horizontal axis of the first view: the packer. The sample has each packer on each spec, so this axis has a point for each packer. */
const FIRST_AXIS = "pack";

/** The choices of the first view, in the form of `mountExplorer`. */
export interface FirstView {
  readonly measure: string;
  readonly x: string;
  readonly hold: Readonly<Record<string, string | number>>;
}

/**
 * This function gives the first view of a record: the fill over the packers. It holds the values of the first point that has a fill.
 * The specs of a corpus are a survey and not a full grid. Thus held values that no spec has give a view with no point.
 * A record with no value of the fill gives `undefined`, and the explorer takes its own first view.
 */
export function firstView(record: unknown): FirstView | undefined {
  const parsed = openRecord(record);
  if (!parsed.ok) return undefined;
  const point = parsed.record.points.find(({ measures }) => typeof measures[FIRST_MEASURE] === "number");
  if (point === undefined) return undefined;
  const hold = Object.entries(point.values).filter((pair): pair is [string, string | number] => pair[1] !== null);
  return { measure: FIRST_MEASURE, x: FIRST_AXIS, hold: Object.fromEntries(hold) };
}

/**
 * This function tells if the explorer shows points, a fit and its held-out error for the first view of a file.
 * A file without a first view, or a record without a fit of the first measure, gives `false`.
 */
export function explorerShown(file: Pick<ResponseFile, "record"> | undefined): boolean {
  const view = firstView(file?.record);
  const parsed = openRecord(file?.record);
  if (view === undefined || !parsed.ok) return false;
  const { models, folds } = parsed.record;
  return models.some((model) => model.measure === view.measure) && folds.some((fold) => (fold.errors[view.measure]?.n ?? 0) > 0);
}

const count = new Intl.NumberFormat("en-US");

/** This function gives the sentences that state the sample, the run and the engines of a file. */
export function sampleText(file: Pick<ResponseFile, "run" | "date" | "corpus" | "versions" | "sample">): string {
  const { points, of, specs, packs, routers } = file.sample;
  const part = `This view shows a sample of ${count.format(points)} of the ${count.format(of)} records`;
  const share = ` The sample has ${packs.length} packers, each with ${routers.length} ${routers.length === 1 ? "router" : "routers"}, on the first measured input of each of the ${count.format(specs)} specs. These arms have the most records.`;
  const engines = Object.entries(file.versions).map(([name, version]) => `${name} ${version}`).join(" and ");
  return `${part} of the run ${file.run} on ${file.corpus}, from ${file.date}.${share} The engines are ${engines}.`;
}

/** The mark in the navigation of each page. The build puts the link of the explorer there when a data file exists. */
export const RESPONSE_LINK_MARK = "<!-- response-link -->";

/** This function puts the link of the explorer in the navigation of a page. With no data file, the page gets no link, because the explorer has nothing to show. It throws an `Error` when the page does not have the mark one time. */
export function withResponseLink(html: string, page: string, shown: boolean): string {
  const parts = html.split(RESPONSE_LINK_MARK);
  if (parts.length !== 2) throw new Error(`The page ${page} has ${parts.length - 1} marks ${RESPONSE_LINK_MARK}, not 1.`);
  const kind = page.replace(/\\/g, "/").endsWith("index.html") ? ' class="page-link"' : "";
  const current = page.replace(/\\/g, "/").endsWith("/response.html") || page === "response.html" ? ' aria-current="page"' : "";
  return parts.join(shown ? `<a${kind} href="response.html"${current}>Response explorer</a>` : "");
}
