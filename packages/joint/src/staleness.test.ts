import { readFileSync } from "node:fs";
import type { LayoutRecord } from "@mark1russell7/layout-contract";
import type { PackOutput } from "@mark1russell7/packing";
import { stalenessSample } from "@mark1russell7/rigor-bench";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BUDGET_SKIPS } from "./carry.ts";
import { jointCorpus, SET_V2 } from "./corpus.ts";
import { PACK_ENTRIES, ROUTERS } from "./runner.ts";
import { runStalenessCase, STALENESS_CASE_MS, stalenessAnswer, stalenessBase, stalenessDue, stalenessKey, stalenessReads, stalenessResult, type StalenessCase, type StalenessInput, type StalenessSampleFile } from "./staleness.ts";

/** The engine copy of the flip: `move` changes the pack output of one strategy. Without it, the engine is the installed one. */
const copy = vi.hoisted(() => ({ move: undefined as ((strategy: string, output: unknown) => unknown) | undefined }));
vi.mock(import("@mark1russell7/packing"), async (original) => {
  const engine = await original();
  return { ...engine, packWith: ((strategy: string, ...rest: unknown[]) => {
    const output = (engine.packWith as (...args: unknown[]) => unknown)(strategy, ...rest);
    return copy.move === undefined ? output : copy.move(strategy, output);
  }) as typeof engine.packWith };
});
afterEach(() => {
  copy.move = undefined;
});

const sample = JSON.parse(readFileSync(new URL("../data/staleness-sample.json", import.meta.url), "utf8")) as StalenessSampleFile;
const { manifest, inputs } = jointCorpus(SET_V2);
const byId = new Map(inputs.map((input, i): [string, StalenessInput] => [input.id, { input, cell: manifest.inputs[i]!.cell as unknown as Readonly<Record<string, unknown>> }]));
/** The cases of the tests: small inputs with a layout, for two pack entries. */
const small: readonly StalenessCase[] = ["rows", "shelf"].map((row) => sample.cases.find((c) => c.row === row && c.column !== "straight" && byId.get(c.input)!.input.boxes.length <= 100 && runStalenessCase(c, byId.get(c.input)!, { corpus: SET_V2 }).skipped === undefined)!);
const part: StalenessSampleFile = { ...sample, cases: small };
const run = (): ReturnType<typeof stalenessBase> => small.map((c) => runStalenessCase(c, byId.get(c.input)!, { corpus: SET_V2 }));

describe("the sample of the staleness read", () => {
  it("has one case for each of 20 pack entries with each of 15 routers", () => {
    expect([sample.schema, sample.corpus]).toEqual(["staleness-sample/1", SET_V2]);
    expect(sample.cases).toHaveLength(300);
    expect(new Set(sample.cases.map((c) => `${c.row}+${c.column}`)).size).toBe(300);
    expect([new Set(sample.cases.map((c) => c.row)).size, new Set(sample.cases.map((c) => c.column)).size]).toEqual([20, 15]);
  });

  it("names only pack entries, routers and inputs that exist", () => {
    const packs = new Set(PACK_ENTRIES.map((p) => p.id));
    for (const c of sample.cases) {
      expect(packs.has(c.row) && ROUTERS.includes(c.column) && byId.has(c.input), c.case).toBe(true);
      expect(c.input.startsWith(`${c.family}/s`), c.case).toBe(true);
    }
  });

  it("is the draw of rigor-bench from its seed, so nobody chose a case", () => {
    const families: Record<string, string[]> = {};
    for (const id of byId.keys()) (families[id.slice(0, id.lastIndexOf("/s"))] ??= []).push(id);
    const [rows, columns] = [[...new Set(sample.cases.map((c) => c.row))], [...new Set(sample.cases.map((c) => c.column))]];
    expect(stalenessSample({ rows, columns, families, seed: sample.seed })).toEqual(sample.cases);
  });

  it("goes across the families of the corpus", () => {
    expect(new Set(sample.cases.map((c) => c.family)).size).toBeGreaterThanOrEqual(90);
  });
});

describe("runStalenessCase", () => {
  it("gives the same hashes in two runs of one engine", () => {
    expect(run().map(({ case: name, hash, output }) => [name, hash, output])).toEqual(run().map(({ case: name, hash, output }) => [name, hash, output]));
  });

  // The flip: an engine copy with one changed placement.
  it("gives another hash for the case of a changed placement, and the same hash for the other case", () => {
    const base = run();
    copy.move = (strategy, output) => {
      if (strategy !== "rows") return output;
      const { placements } = output as PackOutput;
      // The last box goes 1 unit to the right. The strategy, its options and each other box stay.
      return { ...(output as PackOutput), placements: placements.map((p, i) => (i === placements.length - 1 ? { ...p, x: p.x + 1 } : p)) };
    };
    const moved = run();
    expect(moved.map((r, i) => r.hash === base[i]!.hash)).toEqual([false, true]);
    const { reads, measuresOnly } = stalenessReads(part, base, [moved, run()]);
    expect(reads.map((r) => [r.runs![0] === r.runs![1], r.base === r.runs![0]])).toEqual([[true, false], [true, true]]);
    expect(measuresOnly).toEqual([]);
    // The verdict names the pack entry of the changed placement. The same engine two times gives the outcome "same".
    expect(stalenessAnswer(part, { reads })).toMatchObject({ outcome: "changed", compared: 2, moved: [{ case: small[0]!.case }], movedRows: { rows: 1 } });
    copy.move = undefined;
    expect(stalenessAnswer(part, stalenessReads(part, base, [run(), run()])).outcome).toBe("same");
    // One process of the engine copy and one process of the installed engine do not agree, so there is no read.
    expect(stalenessAnswer(part, stalenessReads(part, base, [moved, base])).outcome).toBe("no read");
  });
});

describe("stalenessReads", () => {
  const base = run();
  const record = (extra: Partial<LayoutRecord>): LayoutRecord => ({ schema: "layout-record/1", stage: "joint", step: "joint", strategy: "rows+corners", options: {}, corpus: SET_V2, input: "x", measures: {}, hard: {}, ms: 1, ...extra }) as unknown as LayoutRecord;

  it("finds the records of the sample in a full run, by input and pair", () => {
    const [a] = small;
    const found = stalenessBase(part, [record({ input: a!.input, strategy: `${a!.row}+${a!.column}` }), record({ input: a!.input, strategy: "rows+other" }), record({})]);
    expect(found.map((r) => r.case)).toEqual([a!.case]);
    expect(stalenessKey(a!)).toBe(`${a!.input}\n${a!.row}+${a!.column}`);
  });

  it("marks a case over the limit, from its time or from its skip", () => {
    expect(stalenessResult("c", record({ ms: STALENESS_CASE_MS + 1 })).over).toBe(true);
    expect(stalenessResult("c", record({ skipped: BUDGET_SKIPS[0]! })).over).toBe(true);
    expect(stalenessResult("c", record({ ms: STALENESS_CASE_MS })).over).toBeUndefined();
    const over = stalenessReads(part, [{ ...base[0]!, over: true }, base[1]!], [base.slice(1), base.slice(1)]);
    expect(over.reads[0]).toEqual({ case: small[0]!.case, base: base[0]!.hash, over: true });
  });

  it("leaves the hashes out of a case with no second run, and the base out of a case with no record", () => {
    const { reads } = stalenessReads(part, base.slice(1), [base, base.slice(0, 1)]);
    expect(reads).toEqual([{ case: small[0]!.case, runs: [base[0]!.hash, base[0]!.hash] }, { case: small[1]!.case, base: base[1]!.hash }]);
  });

  it("counts a case with new measures of the same layout, and a case with two skips", () => {
    const next = [{ ...base[0]!, hash: "other" }, { ...base[1]!, skipped: "no" }];
    const read = stalenessReads(part, [base[0]!, { ...base[1]!, skipped: "no" }], [next, next]);
    expect([read.measuresOnly, read.skips]).toEqual([[small[0]!.case], [small[1]!.case]]);
  });
});

describe("stalenessDue", () => {
  it("names an engine with another minor version, and not a patch", () => {
    expect(stalenessDue({ packing: "0.20.0", highways: "0.20.0" }, { packing: "0.20.4", highways: "0.21.0" })).toEqual(["highways 0.20.0 to 0.21.0"]);
    expect(stalenessDue({ packing: "0.20.0" }, { packing: "0.20.1" })).toEqual([]);
    expect(stalenessDue({ packing: "0.20.0" }, { packing: "1.20.0" })).toHaveLength(1);
  });
});
