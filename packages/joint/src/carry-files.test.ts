import { type LayoutInput, type LayoutRecord } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import { auditReport, carryFiles, joinLines, resumeFiles, type NamedText } from "./carry-files.ts";
import { CARRY_PROBE_SCHEMA, packKey, type CarryProbe } from "./carry.ts";
import { PACK_ENTRIES, runInput } from "./runner.ts";
import { doneKey, PRIOR_PAIRS_FILE } from "./shard-run.ts";

const rows = PACK_ENTRIES.find((p) => p.id === "rows")!;
const box = (id: string, w: number, h: number) => ({ id, w, h });
/** This function gives one small input with the id `id`. */
const inputOf = (id: string): LayoutInput => ({ schema: "layout-input/1", id, hash: `hash-${id}`, seed: 1, container: { fixed: "size", w: 200, h: 200 }, boxes: [box("a", 20, 10), box("b", 10, 10)] });
const ids = Array.from({ length: 40 }, (_, i) => `t/in${i}`);
const records: LayoutRecord[] = ids.flatMap((id) => runInput(inputOf(id), undefined, { packs: [rows], routers: ["straight"] }));
const hashes = new Map(ids.map((id) => [id, `hash-${id}`]));
const wanted = new Set(["rows+straight"]);
const line = (r: LayoutRecord, stamp = "S1", inputHash = `hash-${r.input}`) => JSON.stringify({ stamp, input: r.input, inputHash, strategy: r.strategy, wallMs: 5 });
const jsonl = (rs: readonly LayoutRecord[]): string => rs.map((r) => `${JSON.stringify(r)}\n`).join("");
const folder = (rs: readonly LayoutRecord[], stamp = "S1"): NamedText[] => [
  { name: "run/pairs-0.ndjson", text: rs.map((r) => `${line(r, stamp)}\n`).join("") },
  { name: "run/records-0.jsonl", text: jsonl(rs) },
];

describe("joinLines", () => {
  it("keeps the lines of the stamp, the input hash and the pairs of the run", () => {
    const text = [line(records[0]!), line(records[1]!, "S2"), line(records[2]!, "S1", "other"), JSON.stringify({ stamp: "S1", input: "t/in3", inputHash: "hash-t/in3", strategy: "shelf+straight", wallMs: 1 }), '{"stamp":'].join("\n");
    const read = joinLines(text, "S1", hashes, wanted);
    expect(read.lines.map((l) => l.input)).toEqual(["t/in0"]);
    expect([read.otherStamp, read.broken]).toEqual([1, 1]);
  });
});

describe("resumeFiles", () => {
  const facts = { stamp: "S1", hashes, wanted };

  it("keeps each pair with its record, one time, and writes the prior files", () => {
    const resumed = resumeFiles([...folder(records), { name: "run2/records-1.jsonl", text: jsonl(records.slice(0, 3)) }, { name: "run2/pairs-1.ndjson", text: `${line(records[0]!)}\n` }], facts);
    // The records of the second file are in the first file, so they give no file.
    expect(resumed.files.map((f) => f.name)).toEqual(["prior-0.jsonl", PRIOR_PAIRS_FILE]);
    const kept = resumed.files.filter((f) => f.name.startsWith("prior-") && f.name.endsWith(".jsonl")).flatMap((f) => f.text.trim().split("\n"));
    expect(kept).toHaveLength(records.length);
    expect(new Set(kept.map((l) => doneKey((JSON.parse(l) as LayoutRecord).input, (JSON.parse(l) as LayoutRecord).strategy))).size).toBe(records.length);
    const pairs = resumed.files.find((f) => f.name === PRIOR_PAIRS_FILE)!.text.trim().split("\n");
    expect(pairs).toHaveLength(records.length);
    expect(resumed.summary).toBe(`Stamp S1: ${records.length} of ${ids.length} pairs kept. Left out: 0 of another stamp, 0 of another input or pair, 0 cut lines, 0 with no record.`);
  });

  it("leaves out another stamp, another input hash, a cut line and a pair with no record", () => {
    const files: NamedText[] = [
      { name: "a/pairs-0.ndjson", text: [line(records[0]!), line(records[1]!, "S2"), line(records[2]!, "S1", "changed"), line(records[3]!), '{"stamp":"S1","inp'].join("\n") },
      { name: "a/records-0.jsonl", text: jsonl([records[0]!, records[1]!, records[2]!]) },
    ];
    const resumed = resumeFiles(files, facts);
    expect(resumed.summary).toContain("1 of 40 pairs kept.");
    expect(resumed.summary).toContain("1 of another stamp, 1 of another input or pair, 1 cut lines, 1 with no record.");
    expect(resumed.files.map((f) => f.name)).toEqual(["prior-0.jsonl", PRIOR_PAIRS_FILE]);
    expect(resumed.files[1]!.text.trim().split("\n")).toHaveLength(1);
  });

  it("gives only the pair file when no pair has a record", () => {
    const resumed = resumeFiles([{ name: "pairs-0.ndjson", text: `${line(records[0]!)}\n` }], facts);
    expect(resumed.files).toEqual([{ name: PRIOR_PAIRS_FILE, text: "" }]);
  });
});

describe("carryFiles", () => {
  const engines = (v: string) => ({ packing: v, highways: v, "layout-contract": v });
  const probe = (v: string, router = "r1"): CarryProbe => ({ schema: CARRY_PROBE_SCHEMA, corpus: "joint-v2", engines: engines(v), packs: Object.fromEntries(ids.map((id) => [packKey("rows", id), "p"])), routers: { straight: router } });
  const first = records[0]!;
  const packs = new Map([["rows", { strategy: String(first.options["packStrategy"]), options: first.options["packOptions"] as Record<string, unknown> }]]);
  const facts = { stamp: "S2", hashes, wanted, from: probe("1.0.0"), to: probe("1.0.1"), packs, run: "42" };

  it("keeps the pairs outside the audit, and writes the audit, the pair file and the summary", () => {
    const carried = carryFiles(folder(records), facts);
    const names = carried.files.map((f) => f.name);
    expect(names).toEqual(["prior-0.jsonl", PRIOR_PAIRS_FILE, "carry-audit.jsonl", "carry.json"]);
    const kept = carried.files[0]!.text.trim().split("\n");
    const audit = carried.files[2]!.text.trim().split("\n");
    expect(kept.length + audit.length).toBe(records.length);
    expect(audit.length).toBe(30);
    expect(new Set([...kept, ...audit].map((l) => (JSON.parse(l) as LayoutRecord).input)).size).toBe(records.length);
    for (const l of kept) expect((JSON.parse(l) as LayoutRecord).carried).toMatchObject({ run: "42", from: engines("1.0.0"), to: engines("1.0.1") });
    const pairLines = carried.files[1]!.text.trim().split("\n").map((l) => JSON.parse(l) as { stamp: string });
    expect(pairLines).toHaveLength(kept.length);
    expect(pairLines.every((p) => p.stamp === "S2")).toBe(true);
    expect(carried.summaryJson).toMatchObject({ run: "42", corpus: "joint-v2", cover: false, fromStamp: "S1", stamp: "S2", records: records.length, carried: records.length, audit: 30, kept: kept.length, changedShare: 0, codeChanged: [] });
    expect(carried.lines[0]).toBe(`Carry from stamp S1 to S2: ${records.length} records, ${records.length} carried (30 of them in the audit, so the run measures them again), ${kept.length} kept.`);
    expect(JSON.parse(carried.files[3]!.text)).toEqual(carried.summaryJson);
    expect(carryFiles(folder(records), { ...facts, cover: true }).summaryJson).toMatchObject({ cover: true });
  });

  it("measures a pair again when its router changed, and the audit seed follows the option seed", () => {
    const changed = carryFiles(folder(records), { ...facts, to: probe("1.0.1", "r2") });
    expect(changed.summaryJson).toMatchObject({ carried: 0, kept: 0, changedShare: 1 });
    expect(changed.files.map((f) => f.name)).toEqual([PRIOR_PAIRS_FILE, "carry-audit.jsonl", "carry.json"]);
    const a = carryFiles(folder(records), { ...facts, seed: "a" }).files[2]!.text;
    expect(carryFiles(folder(records), { ...facts, seed: "a" }).files[2]!.text).toBe(a);
    expect(carryFiles(folder(records), { ...facts, seed: "b" }).files[2]!.text).not.toBe(a);
  });

  it("refuses a folder with no pair lines", () => {
    expect(() => carryFiles([{ name: "records-0.jsonl", text: jsonl(records) }], facts)).toThrow("no pair lines");
  });
});

describe("auditReport", () => {
  const some = records.slice(0, 3);

  it("passes when the run measured the same records", () => {
    const report = auditReport(jsonl(some), some);
    expect(report.result.differing).toEqual([]);
    expect(report.lines[0]).toContain("Audit of the carry: 3 pairs, 0 with another record, 0 not measured");
    expect(JSON.parse(report.json)).toMatchObject({ pairs: 3 });
  });

  it("names a pair with another record, and a pair that was not measured", () => {
    const other = { ...some[0]!, measures: { ...some[0]!.measures, "pack.fill": 123 } };
    const report = auditReport(jsonl(some), [other, some[1]!]);
    expect(report.result.pass).toBe(false);
    expect(report.result.differing.map((d) => d.key)).toEqual([doneKey(some[0]!.input, some[0]!.strategy)]);
    expect(report.result.missing).toHaveLength(1);
    expect(report.lines[0]).toContain("1 with another record, 1 not measured");
    expect(report.lines[1]).toBe("  t/in0 rows+straight: measures");
  });
});
