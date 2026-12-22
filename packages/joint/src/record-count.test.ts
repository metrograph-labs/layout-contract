import { describe, expect, it } from "vitest";
import { type CountedRecord, idList, recordCount } from "./record-count.ts";

/** This function gives one measured record of the pair `a+r` for each input. */
const of = (...inputs: string[]): CountedRecord[] => inputs.map((input) => ({ input, strategy: "a+r" }));

describe("recordCount", () => {
  const manifest = ["a/s1", "a/s2", "b/s1", "b/s2"];

  it("passes when each input of the manifest has records", () => {
    expect(recordCount(manifest, of("b/s2", "a/s1", "a/s1", "a/s2", "b/s1"))).toEqual({ manifest: 4, recorded: 4, missing: [], allowed: [], unknown: [], pairs: 1, holes: [], ok: true });
  });

  it("fails on a missing input, and passes when the list of allowed inputs holds it", () => {
    expect(recordCount(manifest, of("a/s1", "b/s1"))).toEqual({ manifest: 4, recorded: 2, missing: ["a/s2", "b/s2"], allowed: [], unknown: [], pairs: 1, holes: [], ok: false });
    expect(recordCount(manifest, of("a/s1", "b/s1"), { allow: ["b/s2"] }).ok).toBe(false);
    expect(recordCount(manifest, of("a/s1", "b/s1"), { allow: ["b/s2", "a/s2", "c/s1"] })).toMatchObject({ allowed: ["a/s2", "b/s2"], ok: true });
  });

  it("fails on records of an input outside the manifest", () => {
    expect(recordCount(manifest, of(...manifest, "z/s1"))).toMatchObject({ recorded: 4, unknown: ["z/s1"], ok: false });
  });

  it("fails on an empty run: no records at all", () => {
    expect(recordCount(manifest, [])).toMatchObject({ recorded: 0, missing: manifest, ok: false });
  });

  it("fails when no input has records, also when the allow list holds each input or the manifest is empty", () => {
    expect(recordCount(manifest, [], { allow: manifest })).toMatchObject({ recorded: 0, allowed: manifest, ok: false });
    expect(recordCount([], [])).toMatchObject({ manifest: 0, recorded: 0, ok: false });
  });

  it("fails on an input with records of a part of the pairs, and names each missing pair", () => {
    const list = [...["a+r", "b+r", "c+r"].map((strategy) => ({ input: "i1", strategy })), { input: "i2", strategy: "a+r" }];
    const count = recordCount(["i1", "i2"], list);
    expect(count).toMatchObject({ recorded: 2, missing: [], pairs: 3, ok: false });
    expect(count.holes).toEqual([
      { input: "i2", pair: "b+r" },
      { input: "i2", pair: "c+r" },
    ]);
    expect(recordCount(["i1", "i2"], list, { allowPartial: true }).ok).toBe(true);
    expect(recordCount(["i1", "i2"], list, { allow: ["i2"] }).ok).toBe(true);
    expect(recordCount(["i1", "i2"], list, { allow: ["i1"] }).ok).toBe(false);
  });

  it("fails on a run of only skipped records, also with a permitted partial analysis", () => {
    const list = manifest.map((input) => ({ input, strategy: "a+r", skipped: "error: no" }));
    expect(recordCount(manifest, list)).toMatchObject({ recorded: 0, missing: manifest, ok: false });
    expect(recordCount(manifest, list, { allowPartial: true }).ok).toBe(false);
  });

  it("counts a skipped record of a pair as a record, not as a missing pair", () => {
    const list = [...of("a/s1", "a/s2"), { input: "a/s1", strategy: "b+r" }, { input: "a/s2", strategy: "b+r", skipped: "over budget" }];
    expect(recordCount(["a/s1", "a/s2"], list)).toMatchObject({ holes: [], ok: true });
  });

  it("reads a list of ids without empty lines and comments", () => {
    expect(idList("# a comment\r\na/s1\n\n  b/s2  \n")).toEqual(["a/s1", "b/s2"]);
  });
});
