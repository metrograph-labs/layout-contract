import { describe, expect, it } from "vitest";
import { isRunRecordFile, readRunRecords } from "./run-records.ts";

const rec = (input: string, strategy: string, tag = "a") => `${JSON.stringify({ input, strategy, tag })}\n`;

describe("isRunRecordFile", () => {
  it("takes the files of the shards and the kept files, at any depth, and no other file", () => {
    for (const name of ["records-0.jsonl", "run/records-12.jsonl", "a\\b\\records-3.jsonl", "prior-0.jsonl", "x/prior-17.jsonl"]) expect(isRunRecordFile(name), name).toBe(true);
    for (const name of ["carry-audit.jsonl", "pairs-0.ndjson", "prior-pairs.ndjson", "prior-x.jsonl", "records.jsonl", "myrecords-0.jsonl", "records-0.json", "prior-0.jsonl.bak"]) expect(isRunRecordFile(name), name).toBe(false);
  });
});

describe("readRunRecords", () => {
  it("reads the kept records of a resume or a carry together with the records of the shards", () => {
    const rows = readRunRecords<{ input: string; strategy: string }>([
      { name: "run/records-0.jsonl", text: rec("i1", "p1") + rec("i2", "p1") },
      { name: "run/prior-0.jsonl", text: rec("i3", "p1") },
      { name: "run/prior-1.jsonl", text: rec("i4", "p1") },
    ]);
    expect(rows.map((r) => r.input).sort()).toEqual(["i1", "i2", "i3", "i4"]);
  });

  it("leaves out each file that is not a record file, and the empty lines", () => {
    const rows = readRunRecords([
      { name: "carry-audit.jsonl", text: rec("audit", "p") },
      { name: "pairs-0.ndjson", text: rec("pairs", "p") },
      { name: "records-0.jsonl", text: `\n${rec("i1", "p")}\n\n` },
    ]);
    expect(rows).toEqual([{ input: "i1", strategy: "p", tag: "a" }]);
  });

  it("gives a pair that two files hold the record of the shard file, in any order of the files", () => {
    const files = [
      { name: "records-0.jsonl", text: rec("i1", "p", "shard") },
      { name: "prior-0.jsonl", text: rec("i1", "p", "kept") + rec("i2", "p", "kept") },
    ];
    for (const list of [files, [...files].reverse()]) expect(readRunRecords<{ input: string; strategy: string; tag: string }>(list).map((r) => `${r.input} ${r.tag}`).sort()).toEqual(["i1 shard", "i2 kept"]);
  });

  it("reads the text of one file at a time, and keeps only the picked part of a record", () => {
    const reads: string[] = [];
    const file = (name: string, text: string) => ({ name, get text() { reads.push(name); return text; } });
    const files = [file("records-0.jsonl", rec("i1", "p")), file("prior-0.jsonl", rec("i2", "p")), file("other.jsonl", "{")];
    const rows = readRunRecords<{ input: string; strategy: string; tag?: string }>(files, ({ input, strategy }) => {
      reads.push(input);
      return { input, strategy };
    });
    expect(rows).toEqual([{ input: "i2", strategy: "p" }, { input: "i1", strategy: "p" }]);
    expect(reads).toEqual(["prior-0.jsonl", "i2", "records-0.jsonl", "i1"]);
  });

  it("names the file and the line of a bad line", () => {
    expect(() => readRunRecords([{ name: "x/records-0.jsonl", text: `${rec("i1", "p")}{"input":` }])).toThrow(/^x\/records-0\.jsonl, line 2:/);
  });
});
