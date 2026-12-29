// The tests of the sets of vectors, of the parts of a run and of their merge.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { jointInput, jointSpecs, SET } from "./corpus.ts";
import { PACK_ENTRIES, ROUTERS } from "./runner.ts";
import { mergeVectorFiles, partOf, readPart, VECTOR_SETS } from "./vector-sets.ts";
import { type VectorFile, vectorFile } from "./vectors.ts";

describe("the sets of vectors", () => {
  it("name packers and routers of the joint runner, each only once", () => {
    const packs = PACK_ENTRIES.map((p) => p.id);
    for (const [name, set] of Object.entries(VECTOR_SETS)) {
      for (const id of set.packs) expect(packs, name).toContain(id);
      for (const id of set.routers) expect(ROUTERS, name).toContain(id);
      expect([new Set(set.packs).size, new Set(set.routers).size], name).toEqual([set.packs.length, set.routers.length]);
    }
  });

  it("give more pairs and larger inputs in the large set than in the first set", () => {
    const { first, large } = VECTOR_SETS;
    expect(large.packs).toEqual(expect.arrayContaining([...first.packs]));
    expect(large.routers).toEqual(expect.arrayContaining([...first.routers]));
    expect(large.packs.length * large.routers.length).toBeGreaterThan(2 * first.packs.length * first.routers.length);
    expect(large.maxBoxes).toBeGreaterThan(first.maxBoxes);
  });
});

describe("the parts of a run", () => {
  it("read their text", () => {
    expect(readPart("3/8")).toEqual({ index: 3, count: 8 });
    for (const bad of ["", "3", "0/8", "9/8", "1/0", "a/b", "1/2/3"]) expect(() => readPart(bad), bad).toThrow(/A part is a text/);
  });

  it("hold each input one time, and share the large inputs", async () => {
    await fc.assert(
      fc.property(fc.array(fc.constantFrom(10, 100, 1000), { maxLength: 40 }), fc.integer({ min: 1, max: 9 }), (boxes, count) => {
        const rows = boxes.map((n, i) => ({ n, i }));
        const parts = Array.from({ length: count }, (_, p) => partOf(rows, (r) => r.n, { index: p + 1, count }));
        expect(parts.flat().map((r) => r.i).sort((a, b) => a - b)).toEqual(rows.map((r) => r.i));
        const large = parts.map((p) => p.filter((r) => r.n === 1000).length);
        expect(Math.max(...large) - Math.min(...large)).toBeLessThanOrEqual(1);
      }),
      { seed: 67 },
    );
  });
});

describe("the merge of the parts", () => {
  const rows = jointSpecs(SET)
    .map((s) => jointInput(s, s.seeds[0]!, SET).input)
    .filter((i) => i.boxes.length <= 12 && (i.edges?.length ?? 0) > 0)
    .slice(0, 5)
    .map((input) => ({ input, cell: {}, features: { board: "b" } }));
  const run = (part: typeof rows): VectorFile => vectorFile(part, { corpus: "c", date: "2026-12-24", versions: { packing: "1" }, packs: PACK_ENTRIES.slice(0, 2), routers: ["straight"] });
  const parts = [1, 2].map((index) => run(partOf(rows, (r) => r.input.boxes.length, { index, count: 2 })));
  const ids = rows.map((r) => r.input.id!);

  it("gives the file of a run with no parts", () => {
    expect(JSON.stringify(mergeVectorFiles(parts, ids))).toBe(JSON.stringify(run(rows)));
    expect(JSON.stringify(mergeVectorFiles([...parts].reverse(), ids))).toBe(JSON.stringify(run(rows)));
  });

  it("refuses parts that do not make one run", () => {
    const [a, b] = parts as [VectorFile, VectorFile];
    expect(() => mergeVectorFiles([], ids)).toThrow("There are no parts.");
    expect(() => mergeVectorFiles([a, {}], ids)).toThrow(/The part 2 is not valid/);
    expect(() => mergeVectorFiles([a, { ...b, versions: { packing: "2" } }], ids)).toThrow(/The part 2 is from another run/);
    expect(() => mergeVectorFiles([a], ids)).toThrow(/2 inputs have no part/);
    expect(() => mergeVectorFiles([a, a, b], ids)).toThrow(/is in two parts/);
    expect(() => mergeVectorFiles(parts, ids.slice(1))).toThrow("The parts have 5 inputs, and the run has 4.");
  });
});
