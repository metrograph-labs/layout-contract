import { describe, expect, it } from "vitest";
import { checkDataFile } from "./data.ts";
import { checkExactReference, exactReferenceHtml, type ExactReferenceData } from "./exact-reference.ts";

const data = Object.values(import.meta.glob<ExactReferenceData>("../data/joint-exact.json", { eager: true, import: "default" }))[0]!;

describe("the exact reference", () => {
  it("has a good data file, and the build refuses a bad one", () => {
    expect(checkExactReference(data)).toEqual([]);
    const lost = { ...data, pairs: [{ ...data.pairs[0]!, misses: 1 }, ...data.pairs.slice(1)] };
    expect(checkDataFile("joint-exact.json", JSON.stringify(lost))).toEqual(["pairs[0] does not count each input one time"]);
    expect(checkDataFile("joint-exact.json", JSON.stringify({ ...data, schema: "joint-exact/2" }))).toHaveLength(1);
    expect(checkExactReference({ ...data, best: { median: 1 } })).toEqual(["best is not a median with its range"]);
    expect(checkExactReference([])).toHaveLength(1);
    expect(checkExactReference({ ...data, inputs: [] })).toHaveLength(1);
    expect(checkExactReference({ ...data, inputs: [{ ...data.inputs[0]!, cost: "low" }, ...data.inputs.slice(1)] })).toHaveLength(1);
  });

  it("shows only the pairs with a layout on each input, and names the routers of the others", () => {
    const html = exactReferenceHtml(data);
    expect(html).toContain(`All ${data.pairs.filter((p) => p.misses === 0).length} pairs`);
    expect(html).toContain("Their routers are <code>plugs</code>, <code>straight</code>.");
    for (const p of data.pairs.filter((q) => q.misses > 0)) expect(html).not.toContain(`<code>${p.pair}</code>`);
  });

  it("states that the grid is a reference and not a limit", () => {
    const html = exactReferenceHtml(data);
    expect(html).toContain("a reference and not a limit");
    expect(html).toContain("no pair has one here");
    expect(exactReferenceHtml({ ...data, pairs: [{ ...data.pairs[0]!, below: 2 }, ...data.pairs.slice(1)] })).toContain("1 of the pairs has one here");
  });

  it("escapes the names of its data", () => {
    expect(exactReferenceHtml({ ...data, pairs: [{ ...data.pairs[0]!, pair: "<b>+x" }] })).not.toContain("<b>");
  });
});
