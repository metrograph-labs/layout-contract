// The commands resume, carry and carry-audit of `scripts/bench.ts`, as functions of texts (docs/JOINT-BENCH.md, section "Carry").
// Each function takes the texts of the files that a command reads and gives the texts that it writes, so a test needs no folder and no process.
// The script only reads the folder, calls the function, and writes the files.
import { type LayoutRecord } from "@mark1russell7/layout-contract";
import { auditCompare, auditSample, carryPlan, type AuditResult, type CarryFacts, type CarryProbe } from "./carry.ts";
import { doneKey, isPairFile, keptRecordLines, parsePairLines, PRIOR_PAIRS_FILE, type PairLine } from "./shard-run.ts";

/** One file of a folder: its name below the folder, and its text. */
export interface NamedText {
  readonly name: string;
  readonly text: string;
}

/** This function gives the lines of a pair file that join a run. A line joins when it has the stamp of the run, a pair of the run, and an input with the same hash. */
export function joinLines(text: string, stamp: string, hashes: ReadonlyMap<string, string>, wanted: ReadonlySet<string>): ReturnType<typeof parsePairLines> {
  const read = parsePairLines(text, stamp);
  return { ...read, lines: read.lines.filter((line) => hashes.get(line.input) === line.inputHash && wanted.has(line.strategy)) };
}

/** The facts of a run for `resumeFiles`. */
export interface ResumeFacts {
  /** The stamp of the code of this run. */
  readonly stamp: string;
  /** The hash of each input of the run, by the id of the input. */
  readonly hashes: ReadonlyMap<string, string>;
  /** The pairs of the run, by strategy. */
  readonly wanted: ReadonlySet<string>;
}

/** The files that a command writes, and the line that it prints. */
export interface CommandFiles {
  readonly files: readonly NamedText[];
  readonly summary: string;
}

/** This function gives the files of an earlier run in the order of their names. */
const sortedFiles = (files: readonly NamedText[]): NamedText[] => [...files].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

/**
 * This function is the command resume. It keeps the pairs of an earlier run that have the stamp of this code and a pair of this run. Their input has the same hash.
 * It gives the record files `prior-<n>.jsonl` and the pair file `PRIOR_PAIRS_FILE`. A pair line with no whole record is not a finished pair, so it goes out.
 * Each kept record file comes from one file of the earlier run, so no file grows past the size that a reader takes.
 */
export function resumeFiles(files: readonly NamedText[], facts: ResumeFacts): CommandFiles {
  const { stamp, hashes, wanted } = facts;
  const sorted = sortedFiles(files);
  const byKey = new Map<string, PairLine>();
  let otherStamp = 0;
  let broken = 0;
  let outside = 0;
  for (const { text } of sorted.filter((f) => isPairFile(f.name))) {
    const all = parsePairLines(text, stamp);
    const read = joinLines(text, stamp, hashes, wanted);
    otherStamp += all.otherStamp;
    broken += all.broken;
    outside += all.lines.length - read.lines.length;
    for (const line of read.lines) if (!byKey.has(doneKey(line.input, line.strategy))) byKey.set(doneKey(line.input, line.strategy), line);
  }
  const seen = new Set<string>();
  const accepted = new Set(byKey.keys());
  const out: NamedText[] = [];
  for (const { text } of sorted.filter((f) => f.name.endsWith(".jsonl"))) {
    const lines = keptRecordLines(text, accepted, seen);
    if (lines.length > 0) out.push({ name: `prior-${out.length}.jsonl`, text: `${lines.join("\n")}\n` });
  }
  const pairLines = [...seen].map((key) => byKey.get(key)!);
  out.push({ name: PRIOR_PAIRS_FILE, text: pairLines.map((line) => `${JSON.stringify(line)}\n`).join("") });
  const total = hashes.size * wanted.size;
  const summary = `Stamp ${stamp}: ${pairLines.length} of ${total} pairs kept. Left out: ${otherStamp} of another stamp, ${outside} of another input or pair, ${broken} cut lines, ${byKey.size - pairLines.length} with no record.`;
  return { files: out, summary };
}

/** The facts of a run for `carryFiles`. */
export interface CarryFilesFacts extends ResumeFacts {
  /** The probe of the engines of the earlier run, and the probe of the engines of this run. */
  readonly from: CarryProbe;
  readonly to: CarryProbe;
  /** The pack entries of the run, as `packFacts` gives them. */
  readonly packs: CarryFacts["packs"];
  /** The change of the measure code, or `undefined` when the code has the same text. */
  readonly code?: CarryFacts["code"];
  /** The files of the measure code that changed since the earlier run, for `carry.json`. */
  readonly changed?: readonly string[];
  /** The id of the earlier run. */
  readonly run: string;
  /** This value is true when the run has the pairs of the cover. `carry.json` holds it, so a reader can tell a weekly run from another manual run. */
  readonly cover?: boolean;
  /** The seed of the audit of a carry with no code change. The default is `run`. */
  readonly seed?: string | number;
}

/** The size of one prior file of a carry, in records. */
const CARRY_CHUNK = 20000;

/**
 * This function is the command carry. A record of an earlier run joins this run with no new measure. The probes of its pack and its router must agree at the two versions.
 * The earlier run has one stamp: the stamp of most of its pair lines. The function gives `prior-<n>.jsonl`, `PRIOR_PAIRS_FILE`, `carry-audit.jsonl` and `carry.json`.
 * The pairs of the audit are measured again, so they are not in the prior files.
 * It throws a `RangeError` when the files have no pair lines.
 */
export function carryFiles(files: readonly NamedText[], facts: CarryFilesFacts): CommandFiles & { readonly summaryJson: Readonly<Record<string, unknown>>; readonly lines: readonly string[] } {
  const { hashes, wanted, from, to, code } = facts;
  const sorted = sortedFiles(files);
  const pairTexts = sorted.filter((f) => isPairFile(f.name)).map((f) => f.text);
  const counts = new Map<unknown, number>();
  for (const text of pairTexts)
    for (const raw of text.split("\n")) {
      if (raw.trim() === "") continue;
      try {
        const stamp = (JSON.parse(raw) as { readonly stamp?: unknown }).stamp;
        counts.set(stamp, (counts.get(stamp) ?? 0) + 1);
      } catch {
        // A cut line.
      }
    }
  const fromStamp = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] as string | undefined;
  if (fromStamp === undefined) throw new RangeError("The folder of the records has no pair lines.");
  const byKey = new Map<string, PairLine>();
  for (const text of pairTexts) for (const line of joinLines(text, fromStamp, hashes, wanted).lines) if (!byKey.has(doneKey(line.input, line.strategy))) byKey.set(doneKey(line.input, line.strategy), line);
  const seen = new Set<string>();
  const records: LayoutRecord[] = [];
  const accepted = new Set(byKey.keys());
  for (const { text } of sorted.filter((f) => f.name.endsWith(".jsonl"))) for (const raw of keptRecordLines(text, accepted, seen)) records.push(JSON.parse(raw) as LayoutRecord);
  const plan = carryPlan(records, { from, to, packs: facts.packs, run: facts.run, ...(code === undefined ? {} : { code }) });
  // A code bridge takes the code audit of the plan. Its seed comes from the two commits, so the option seed does not change it.
  const audit = new Set(plan.audit ?? auditSample(plan.carried.map((r) => doneKey(r.input, r.strategy)), facts.seed ?? facts.run));
  const kept = plan.carried.filter((r) => !audit.has(doneKey(r.input, r.strategy)));
  const out: NamedText[] = [];
  for (let i = 0; i * CARRY_CHUNK < kept.length; i += 1) out.push({ name: `prior-${i}.jsonl`, text: `${kept.slice(i * CARRY_CHUNK, (i + 1) * CARRY_CHUNK).map((r) => JSON.stringify(r)).join("\n")}\n` });
  out.push({ name: PRIOR_PAIRS_FILE, text: kept.map((r) => `${JSON.stringify({ ...byKey.get(doneKey(r.input, r.strategy)), stamp: facts.stamp })}\n`).join("") });
  out.push({ name: "carry-audit.jsonl", text: plan.carried.filter((r) => audit.has(doneKey(r.input, r.strategy))).map((r) => `${JSON.stringify(r)}\n`).join("") });
  const changedPairs = plan.counts["pack changed"] + plan.counts["router changed"] + plan.counts["options changed"];
  const changedShare = records.length === 0 ? 0 : changedPairs / records.length;
  const summaryJson = { run: facts.run, corpus: to.corpus, cover: facts.cover === true, fromStamp, stamp: facts.stamp, from: from.engines, to: to.engines, records: records.length, carried: plan.carried.length, audit: audit.size, kept: kept.length, again: plan.counts, changedShare, codeChanged: facts.changed ?? [], ...(plan.code === undefined ? {} : { code: plan.code }) };
  out.push({ name: "carry.json", text: `${JSON.stringify(summaryJson, null, 2)}\n` });
  const lines = [
    `Carry from stamp ${fromStamp} to ${facts.stamp}: ${records.length} records, ${plan.carried.length} carried (${audit.size} of them in the audit, so the run measures them again), ${kept.length} kept.`,
    `Measured again: ${JSON.stringify(plan.counts)}. Changed share: ${(100 * changedShare).toFixed(2)} %.`,
    ...(plan.code === undefined ? [] : [`Code bridge: ${plan.code.audit} audit pairs, a 95 % upper bound of ${(100 * plan.code.upper).toFixed(2)} % for the rate of a difference with 0 differences.`]),
  ];
  return { files: out, summary: lines.join("\n"), summaryJson, lines };
}

/** The report of the command carry-audit: the result, the lines to print and the text of the JSON file. */
export interface AuditReport {
  readonly result: AuditResult;
  readonly lines: readonly string[];
  readonly json: string;
}

/**
 * This function is the command carry-audit. The run measured the audit pairs again, and one pair with another record, without the times, fails the carry.
 * `auditText` is the file `carry-audit.jsonl`, and `records` are the records of the run.
 */
export function auditReport(auditText: string, records: readonly LayoutRecord[]): AuditReport {
  const carried = auditText.split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line) as LayoutRecord);
  const result = auditCompare(carried, records);
  const key = (k: string): string => k.replaceAll("\n", " ");
  const lines = [
    `Audit of the carry: ${result.pairs} pairs, ${result.differing.length} with another record, ${result.missing.length} not measured, ${result.unread.length} with no read (a skip of the time budget). ` +
      `${result.read} reads give a 95 % upper bound of ${(100 * result.upper).toFixed(3)} % for the rate of a difference. ${result.unreadStrata.length} strata with no read. ${result.pass ? "pass" : "fail"}.`,
    ...result.differing.slice(0, 20).map((d) => `  ${key(d.key)}: ${d.fields.join(", ")}`),
    ...result.unread.slice(0, 20).map((k) => `  no read: ${key(k)}`),
    ...result.unreadStrata.slice(0, 20).map((s) => `  stratum with no read: ${key(s)}`),
  ];
  return { result, lines, json: `${JSON.stringify(result, null, 2)}\n` };
}
