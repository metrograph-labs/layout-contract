import { readFileSync } from "node:fs";
import { checkInput } from "@mark1russell7/layout-contract";
import { tupleCoverage } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { checkCorpus } from "./check.ts";
import { arrayDimensions, hashOf, jointCorpus, manifestJson, MAX_BOXES, MIN_PER_KIND, SET_V3, SET_V4, shapeSpecs } from "./corpus.ts";
import { OPEN_SIZE_NAMES, RECORDED_SIZE_NAMES } from "./open-sizes.ts";

const { manifest, inputs } = jointCorpus(SET_V4);
const committedText = readFileSync(new URL("../corpus/joint-v4/corpus.json", import.meta.url), "utf8");
const byId = new Map(inputs.map((f) => [f.id, f]));

describe("jointCorpus of joint-v4", () => {
  it("equals the committed manifest corpus/joint-v4/corpus.json", () => {
    expect(manifestJson(manifest)).toBe(committedText.replace(/\r\n/g, "\n"));
  });

  it("gives unique ids, 0 problems of checkInput and the hash of each file", () => {
    expect(new Set(inputs.map((f) => f.id)).size).toBe(inputs.length);
    for (const f of inputs) {
      expect(f.id.startsWith(`${SET_V4}/`)).toBe(true);
      expect(checkInput(f)).toEqual([]);
      expect(f.hash).toBe(hashOf(f));
      expect(f.boxes.length).toBeLessThanOrEqual(MAX_BOXES);
    }
  });

  it("adds only the recorded names to the dimensions of joint-v3 without edgeKey, and keeps its array shapes", () => {
    const v3 = arrayDimensions(SET_V3);
    const v4 = arrayDimensions(SET_V4);
    expect(v4.grid["sizes"]).toEqual([...v3.grid["sizes"]!, ...RECORDED_SIZE_NAMES]);
    const { edgeKey: gridKey, ...grid } = v3.grid;
    const { edgeKey: uiKey, ...ui } = v3.ui;
    expect(gridKey).toEqual(uiKey);
    expect({ ...v4.grid, sizes: [] }).toEqual({ ...grid, sizes: [] });
    expect(v4.ui).toEqual(ui);
    expect(manifest.specs.filter((s) => s.array === "shapes")).toEqual(shapeSpecs(SET_V4));
  });

  it("covers each pair of the array, and passes each claim", () => {
    const grid = manifest.inputs.filter((e) => e.id.includes("/rect-grid"));
    expect(tupleCoverage(grid.map((e) => e.cell), arrayDimensions(SET_V4).grid).share).toBe(1);
    expect(checkCorpus(manifest, inputs)).toEqual([]);
  });

  it("has enough inputs of each recorded table, with the name in the cell, in the family and in the stamp", () => {
    for (const name of RECORDED_SIZE_NAMES) {
      const entries = manifest.inputs.filter((e) => e.cell.sizes === name);
      expect(entries.length, name).toBeGreaterThanOrEqual(MIN_PER_KIND);
      for (const entry of entries) {
        const input = byId.get(entry.id)!;
        expect(input.family).toContain(`sz-${name}`);
        expect(input.steps?.map((s) => s.name)).toEqual(["open-sizes", "edges", "spacing"]);
        expect(input.steps?.[0]?.params).toEqual({ point: name });
      }
    }
  });

  it("gives other areas for each open point and each recorded table", () => {
    const areas = [...OPEN_SIZE_NAMES, ...RECORDED_SIZE_NAMES].map((name) => {
      const entry = manifest.inputs.find((e) => e.cell.sizes === name && (byId.get(e.id)?.boxes.length ?? 0) >= 100)!;
      return byId
        .get(entry.id)!
        .boxes.map((b) => b.w * b.h)
        .join(",");
    });
    expect(new Set(areas).size).toBe(areas.length);
  });
});
