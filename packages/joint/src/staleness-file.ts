// The file of the verdict of a staleness read (`docs/JOINT-BENCH.md`, "The staleness read"). The script `scripts/staleness.ts read` writes it, and the site shows it.
// This module has no import, so the site build and a page can read it.

/** The schema of the file of a verdict. */
export const STALENESS_VERDICT_SCHEMA = "staleness-verdict/1";

/** The outcomes of `stalenessVerdict` of `rigor-bench`. */
export const STALENESS_OUTCOMES = ["same", "changed", "no read"] as const;

/** One outcome of a staleness read. */
export type StalenessOutcome = (typeof STALENESS_OUTCOMES)[number];

/** The verdict of one staleness read: the full run, the engines of the new runs, and the counts of the cases. */
export interface StalenessVerdictFile {
  readonly schema: typeof STALENESS_VERDICT_SCHEMA;
  /** The id of the full run that the read compares with. */
  readonly run: string;
  /** The version of each engine of the new runs, by its name without the scope. */
  readonly engines: Readonly<Record<string, string>>;
  /** The time of the read, in UTC. */
  readonly at: string;
  readonly outcome: StalenessOutcome;
  /** The count of the cases of the sample. */
  readonly cases: number;
  /** The count of the cases with a hash of the full run and the same hash in both new runs. */
  readonly compared: number;
  /** The count of the compared cases with another hash than in the full run. */
  readonly moved: number;
  /** The count of the moved cases with the same placement and the same routes. Only their measures moved. */
  readonly measuresOnly: number;
  /** The count of the cases over the time limit. The read does not compare them. */
  readonly over: number;
}

/** The form of one read that the counts need. `StalenessCaseRead` has it. */
interface CountedRead {
  readonly base?: string;
  readonly runs?: readonly [string, string];
  readonly over?: true;
}

/** This function counts the cases of the reads. A case with two hashes on one engine is not compared, because it tells nothing about the engine change. */
export function stalenessCounts(reads: readonly CountedRead[], measuresOnly: readonly string[]): Pick<StalenessVerdictFile, "cases" | "compared" | "moved" | "measuresOnly" | "over"> {
  const compared = reads.filter((r) => r.over !== true && r.base !== undefined && r.runs !== undefined && r.runs[0] === r.runs[1]);
  return { cases: reads.length, compared: compared.length, moved: compared.filter((r) => r.base !== r.runs![0]).length, measuresOnly: measuresOnly.length, over: reads.filter((r) => r.over === true).length };
}

/**
 * This function examines the content of a verdict file, and gives the file or a list of its problems.
 * An outcome that does not agree with the counts is a problem, so a page cannot show "same" above a moved case.
 */
export function readStalenessVerdict(value: unknown): StalenessVerdictFile | string[] {
  if (typeof value !== "object" || value === null) return ["The file is not an object."];
  const file = value as Partial<StalenessVerdictFile>;
  const problems: string[] = [];
  if (file.schema !== STALENESS_VERDICT_SCHEMA) problems.push(`The schema is ${String(file.schema)}, not ${STALENESS_VERDICT_SCHEMA}.`);
  if (typeof file.run !== "string" || !/^\d+$/.test(file.run)) problems.push("The run is not the id of a run.");
  if (typeof file.at !== "string" || Number.isNaN(Date.parse(file.at))) problems.push("The time of the read is not a time.");
  if (typeof file.engines !== "object" || file.engines === null || Object.keys(file.engines).length === 0 || !Object.values(file.engines).every((v) => typeof v === "string")) problems.push("The file has no version of an engine.");
  if (!STALENESS_OUTCOMES.some((o) => o === file.outcome)) problems.push(`The outcome is ${String(file.outcome)}.`);
  const counts = [file.cases, file.compared, file.moved, file.measuresOnly, file.over];
  if (!counts.every((n) => typeof n === "number" && Number.isInteger(n) && n >= 0)) return [...problems, "A count is not a whole number."];
  const [cases, compared, moved, measuresOnly, over] = counts as [number, number, number, number, number];
  if (compared + over > cases) problems.push(`The file has ${compared} compared cases and ${over} cases over the limit, of ${cases}.`);
  if (moved > compared || measuresOnly > moved) problems.push(`The file has ${moved} moved cases of ${compared}, and ${measuresOnly} of them moved only their measures.`);
  if (file.outcome === "same" && (moved > 0 || compared === 0)) problems.push(`The outcome is same, with ${moved} moved cases of ${compared}.`);
  if (file.outcome === "changed" && moved === 0) problems.push("The outcome is changed, and no case moved.");
  return problems.length > 0 ? problems : (file as StalenessVerdictFile);
}
