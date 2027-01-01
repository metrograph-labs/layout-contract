// The command `read` of `scripts/staleness.ts`: its files, its text and its exit status for each outcome. The hashes are not from an engine.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { type StalenessResult, type StalenessSampleFile } from "./staleness.ts";
import { readStalenessVerdict, type StalenessVerdictFile } from "./staleness-file.ts";

const sample = JSON.parse(readFileSync(new URL("../data/staleness-sample.json", import.meta.url), "utf8")) as StalenessSampleFile;
const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const results = (hashOf: (index: number) => string = String): StalenessResult[] => sample.cases.map((c, i) => ({ case: c.case, hash: hashOf(i), output: "layout", ms: 1 }));

/** This function starts the command with the results of the full run and of the two processes. */
function read(base: readonly StalenessResult[], first: readonly StalenessResult[], second: readonly StalenessResult[]): { readonly status: number | null; readonly text: string; readonly file: StalenessVerdictFile | string[] } {
  const dir = mkdtempSync(join(tmpdir(), "staleness-"));
  made.push(dir);
  const write = (path: string, list: readonly StalenessResult[]): void => writeFileSync(join(dir, path), list.map((r) => `${JSON.stringify(r)}\n`).join(""));
  for (const pass of ["first", "second"]) mkdirSync(join(dir, pass));
  write("base.jsonl", base);
  // Each process has one file for each shard.
  write("first/0.jsonl", first.slice(0, 100));
  write("first/1.jsonl", first.slice(100));
  write("second/0.jsonl", second);
  const script = fileURLToPath(new URL("../scripts/staleness.ts", import.meta.url));
  const r = spawnSync(process.execPath, [script, "read", "--base", join(dir, "base.jsonl"), "--first", join(dir, "first"), "--second", join(dir, "second"), "--out", join(dir, "out")], { encoding: "utf8" });
  expect(r.stderr).toBe("");
  return { status: r.status, text: readFileSync(join(dir, "out", "verdict.md"), "utf8"), file: readStalenessVerdict(JSON.parse(readFileSync(join(dir, "out", "verdict.json"), "utf8"))) };
}

describe("the command read of the staleness read", () => {
  it("gives the status 0 and the count of the cases when each hash stays", () => {
    const { status, text, file } = read(results(), results(), results());
    expect(status).toBe(0);
    expect(text).toContain("Outcome: **same**");
    expect(text).toContain("Same: all 300 compared cases have the hash of the full run.");
    expect(file).toMatchObject({ outcome: "same", cases: 300, compared: 300, moved: 0 });
  });

  it("gives the status 1 and names the moved case with its pack entry and its router", () => {
    const next = results((i) => (i === 0 ? "moved" : String(i)));
    const { status, text, file } = read(results(), next, next);
    expect(status).toBe(1);
    expect(text).toContain("Outcome: **changed**");
    expect(text).toContain(sample.cases[0]!.row);
    expect(file).toMatchObject({ outcome: "changed", moved: 1, measuresOnly: 1 });
  });

  it("gives the status 2 when a case has no result, and when two processes do not agree", () => {
    const missing = read(results(), results(), results().slice(1));
    expect([missing.status, (missing.file as StalenessVerdictFile).outcome]).toEqual([2, "no read"]);
    expect(missing.text).toContain("1 cases have no result");
    expect(read(results(), results(), results((i) => (i === 0 ? "other" : String(i)))).status).toBe(2);
  });
});
