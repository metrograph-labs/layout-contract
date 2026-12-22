// The record count check of the analysis (`docs/JOINT-BENCH.md`, roadmap item L28). It is the empty guard of the joint run: each input of the manifest must have a record of each pair.

/** The facts of a record that the check reads. */
export interface CountedRecord {
  readonly input: string;
  readonly strategy: string;
  /** The reason of a record with no measures. */
  readonly skipped?: string;
}

/** One pair of an input with no record. */
export interface RecordHole {
  readonly input: string;
  readonly pair: string;
}

/** The options of `recordCount`. */
export interface RecordCountOptions {
  /** The inputs of the manifest that the run is permitted to miss. */
  readonly allow?: readonly string[];
  /** This value permits the inputs with records of a part of the pairs. The default is false. */
  readonly allowPartial?: boolean;
}

/** The result of the record count check. */
export interface RecordCount {
  /** The count of the inputs of the manifest: the specs times the seeds. */
  readonly manifest: number;
  /** The count of the inputs of the manifest with one measured record or more. A skipped record is not a measured record. */
  readonly recorded: number;
  /** The inputs of the manifest without a measured record, in the order of the manifest. */
  readonly missing: readonly string[];
  /** The missing inputs that the list of permitted inputs holds. */
  readonly allowed: readonly string[];
  /** The inputs with records that the manifest does not hold, in the order of the ids. */
  readonly unknown: readonly string[];
  /** The count of the pairs of the run: the union of the pairs of the records. */
  readonly pairs: number;
  /** Each pair with no record on an input that has a measured record, in the order of the manifest. A skipped record is a record. */
  readonly holes: readonly RecordHole[];
  /** This value is true when each missing input is permitted, no pair of the other inputs is missing, and each input with records is in the manifest. */
  readonly ok: boolean;
}

/**
 * This function counts the inputs and the pairs from the records, not from the manifest.
 * The check fails when an input of the manifest has no measured record and `allow` does not hold it.
 * The check also fails when an input has no record of a pair that another input has, unless `allowPartial` is true or `allow` holds the input.
 * The check also fails when a record has an input outside the manifest.
 * The check also fails when no input has measured records: an empty manifest, a run of skipped records only, or a list of permitted missing inputs that holds each input. Such a run examined nothing.
 */
export function recordCount(manifest: readonly string[], records: Iterable<CountedRecord>, options: RecordCountOptions = {}): RecordCount {
  const expected = new Set(manifest);
  const pairs = new Set<string>();
  const seen = new Map<string, Set<string>>();
  const measured = new Set<string>();
  for (const { input, strategy, skipped } of records) {
    pairs.add(strategy);
    const own = seen.get(input) ?? new Set<string>();
    own.add(strategy);
    seen.set(input, own);
    if (skipped === undefined) measured.add(input);
  }
  const allowSet = new Set(options.allow ?? []);
  const missing = manifest.filter((id) => !measured.has(id));
  const allowed = missing.filter((id) => allowSet.has(id));
  const unknown = [...seen.keys()].filter((id) => !expected.has(id)).sort();
  const order = [...pairs].sort();
  const holes = manifest.filter((id) => measured.has(id)).flatMap((input) => order.filter((pair) => seen.get(input)?.has(pair) !== true).map((pair): RecordHole => ({ input, pair })));
  const recorded = expected.size - missing.length;
  const whole = options.allowPartial === true || holes.every((hole) => allowSet.has(hole.input));
  return { manifest: expected.size, recorded, missing, allowed, unknown, pairs: pairs.size, holes, ok: recorded > 0 && allowed.length === missing.length && unknown.length === 0 && whole };
}

/** This function reads a list of input ids: one id on each line. It ignores the empty lines and the lines that start with `#`. */
export function idList(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
}
