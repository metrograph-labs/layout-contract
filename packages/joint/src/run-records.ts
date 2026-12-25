// The reader of the records of one joint run, from the texts of its files (docs/JOINT-BENCH.md, sections "Resume" and "Carry").
// A run writes `records-<shard>.jsonl`. A resume or a carry also keeps the records of the earlier run in `prior-<n>.jsonl`.
// A script that reads a run needs both kinds of file, so each script takes its records from this one reader.
import type { NamedText } from "./carry-files.ts";
import { doneKey } from "./shard-run.ts";

/** The names of the record files of a run, at any depth. They are the files of the shards, and the files that a resume or a carry keeps. */
const RUN_RECORD_FILE = /(^|[\\/])(records-[^\\/]*|prior-\d+)\.jsonl$/;

/** The kept records of a resume or a carry. They come before the records of the shards. Thus a pair that both hold takes the record of the shard. */
const PRIOR_FILE = /(^|[\\/])prior-\d+\.jsonl$/;

/** This function tells if a file name below the folder of a run is a record file of the run. */
export function isRunRecordFile(name: string): boolean {
  return RUN_RECORD_FILE.test(name);
}

/**
 * This function gives the records of a run from its files. It reads `records-<shard>.jsonl` and `prior-<n>.jsonl`, and no other file.
 * The kept records of `prior-<n>.jsonl` come first, in the order of the names. A pair that a shard file also holds takes the record of the shard file.
 * A line that is not JSON causes a `SyntaxError`, with the name of its file.
 * The function reads the text of one file at a time, so a getter `text` keeps only one file in memory.
 *
 * @param pick - The function that gives the kept part of a record. The records of a weekly run have 700 MB of text, so a script that needs some fields gives it. The default keeps the whole record.
 */
export function readRunRecords<T extends { readonly input: string; readonly strategy: string }>(files: readonly NamedText[], pick: (record: T) => T = (record) => record): T[] {
  const named = files.filter((f) => isRunRecordFile(f.name)).sort((a, b) => Number(PRIOR_FILE.test(b.name)) - Number(PRIOR_FILE.test(a.name)) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const byKey = new Map<string, T>();
  for (const { name, text } of named) {
    for (const [i, raw] of text.split("\n").entries()) {
      if (raw.trim() === "") continue;
      let record: T;
      try {
        record = JSON.parse(raw) as T;
      } catch (error) {
        throw new SyntaxError(`${name}, line ${i + 1}: ${error instanceof Error ? error.message : String(error)}`);
      }
      byKey.set(doneKey(record.input, record.strategy), pick(record));
    }
  }
  return [...byKey.values()];
}
