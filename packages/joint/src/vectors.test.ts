// The tests of the stored measure vectors: the file, the answer for each region, and the prediction for a new input.
import { measureEntry, type MeasureEntry, type Objective, OBJECTIVE_SCHEMA, rankByObjective } from "@mark1russell7/layout-contract";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { jointInput, jointSpecs, SET } from "./corpus.ts";
import { PACK_ENTRIES } from "./runner.ts";
import { ALL_INPUTS, answerObjective, candidatesOn, fitVectors, readVectorFile, VECTOR_MEASURES, type VectorFile, vectorFile, vectorRegions, vectorSkill, VECTORS_SCHEMA } from "./vectors.ts";

const REGISTRY: readonly MeasureEntry[] = ["cost", "flat"].map((id) => measureEntry({ id, unit: "u", direction: "lower", min: -Infinity, max: Infinity }, { source: "test" }));
const CHEAP: Objective = { schema: OBJECTIVE_SCHEMA, id: "cheap", tiers: [{ terms: [{ measure: "cost" }] }] };

/** This function gives a file with the costs by config and input. The feature `kind` is `a` for the first half of the inputs. */
function fileOf(costs: readonly (readonly (number | null)[])[], hard?: readonly (readonly (number | null)[])[]): VectorFile {
  const n = costs[0]!.length;
  return {
    schema: VECTORS_SCHEMA,
    corpus: "c",
    date: "2026-12-22",
    versions: { packing: "1.0.0" },
    measures: ["cost", "flat"],
    configs: costs.map((_, c) => `c${c}`),
    inputs: Array.from({ length: n }, (_, i) => ({ id: `i${i}`, features: { kind: i < n / 2 ? "a" : "b", same: "x", count: String(i === 0 ? 100 : 10) } })),
    hard: hard ?? costs.map((row) => row.map((v) => (v === null ? null : 0))),
    values: [costs, costs.map((row) => row.map((v) => (v === null ? null : 5)))],
  };
}
/** The config `c0` is the best on the kind `a`, and `c1` on the kind `b`. The config `c2` is second on each input, and the best mean. */
const SPLIT = fileOf([
  [1, 1, 1, 1, 9, 9, 9, 9],
  [9, 9, 9, 9, 1, 1, 1, 1],
  [2, 2, 2, 2, 2, 2, 2, 2],
]);

describe("the file of the vectors", () => {
  it("holds the measures of each pair on each input, and survives JSON", () => {
    const small = jointSpecs(SET).map((s) => jointInput(s, s.seeds[0]!, SET).input).filter((i) => i.boxes.length <= 10 && (i.edges?.length ?? 0) > 0);
    const rows = small.slice(0, 2).map((input) => ({ input, cell: {}, features: { board: "b" } }));
    const steps: number[] = [];
    const file = vectorFile(rows, { corpus: "c", date: "2026-12-22", versions: { packing: "1" }, packs: PACK_ENTRIES.slice(0, 2), routers: ["straight"] }, (n) => steps.push(n));
    expect(steps).toEqual([1, 2]);
    expect(file.configs).toEqual(PACK_ENTRIES.slice(0, 2).map((p) => `${p.id}+straight`));
    expect(file.measures).toEqual(VECTOR_MEASURES);
    expect(candidatesOn(file, 0)[0]!.measures["joint.fill"]).toBeGreaterThan(0);
    expect(readVectorFile(JSON.parse(JSON.stringify(file)))).toEqual(file);
  });

  it("refuses a damaged file, and names each fault", () => {
    expect(readVectorFile(3)).toEqual(["The file is not an object."]);
    expect(readVectorFile({ ...SPLIT, schema: "x" })).toEqual([`The schema is not ${VECTORS_SCHEMA}.`]);
    const faults = (change: object): string => (readVectorFile({ ...SPLIT, ...change }) as string[]).join("\n");
    expect(faults({ corpus: "", date: 3, versions: { a: 1 }, measures: [], configs: ["a", "a"], inputs: [{ id: "x" }] }).split("\n")).toHaveLength(6);
    expect(faults({ hard: SPLIT.hard.slice(1) })).toContain("hard is not a table of 3 configs and 8 inputs");
    expect(faults({ values: SPLIT.values.slice(1) })).toContain("values is not 2 tables");
    expect(faults({ values: [SPLIT.values[0], SPLIT.values[1]!.map((r) => r.map(() => "1"))] })).toContain("values is not 2 tables");
  });
});

describe("the regions", () => {
  it("start with all inputs, and leave out a feature with one value and a small region", () => {
    expect(vectorRegions(SPLIT).map((r) => [r.feature, r.value, r.inputs.length])).toEqual([[ALL_INPUTS, ALL_INPUTS, 8], ["kind", "a", 4], ["kind", "b", 4], ["count", "10", 7]]);
    expect(vectorRegions(SPLIT, 1).filter((r) => r.feature === "count").map((r) => r.value)).toEqual(["10", "100"]);
  });
});

describe("the answer of an objective", () => {
  it("gives another leader for a region than for all inputs", () => {
    const [all, a, b] = answerObjective(SPLIT, CHEAP, REGISTRY);
    expect(all).toMatchObject({ config: "c2", firsts: 0, equal: [] });
    expect(a).toMatchObject({ config: "c0", next: "c2", firsts: 4 });
    expect(b).toMatchObject({ config: "c1", next: "c2", firsts: 4 });
  });

  it("names the equal configs, and gives no rank to a config that failed on an input of the region", () => {
    const file = fileOf([[1, 1, 1, null, 1, 1, 1, 1], [2, 2, 2, 2, 2, 2, 2, 2], [2, 2, 2, 2, 2, 2, 2, 2]]);
    const [all, a, b] = answerObjective(file, CHEAP, REGISTRY);
    expect(all).toMatchObject({ config: "c1", equal: ["c2"], next: undefined });
    expect(a!.config).toBe("c1");
    expect(b!.config).toBe("c0");
    const none = answerObjective(fileOf([[null, null, null, null]]), CHEAP, REGISTRY);
    expect(none[0]).toMatchObject({ config: undefined, firsts: 0, next: undefined });
  });

  it("refuses an objective with a measure that the file does not hold", () => {
    expect(() => answerObjective({ ...SPLIT, measures: ["flat", "other"] }, CHEAP, REGISTRY)).toThrow(/no values of cost/);
  });

  it("agrees with the order of the contract on one input", async () => {
    await fc.assert(
      fc.property(fc.array(fc.array(fc.integer({ min: 0, max: 5 }), { minLength: 3, maxLength: 3 }), { minLength: 2, maxLength: 6 }), (costs) => {
        const file = fileOf(costs);
        for (const i of [0, 1, 2]) {
          const one: VectorFile = { ...file, inputs: [file.inputs[i]!], hard: file.hard.map((r) => [r[i]!]), values: file.values.map((t) => t.map((r) => [r[i]!])) };
          const first = rankByObjective(candidatesOn(file, i), CHEAP, REGISTRY).filter((r) => r.rank === 1).map((r) => file.configs[r.index]);
          const [answer] = answerObjective(one, CHEAP, REGISTRY);
          expect([answer!.config, ...answer!.equal]).toEqual(first);
        }
      }),
      { seed: 67 },
    );
  });
});

describe("the prediction for a new input", () => {
  const fit = fitVectors(SPLIT);

  it("follows the features, and chooses the best config of each kind", () => {
    const pick = (kind: string): string => SPLIT.configs[rankByObjective(fit.predict({ kind, count: "10" }), CHEAP, REGISTRY)[0]!.index]!;
    expect([pick("a"), pick("b")]).toEqual(["c0", "c1"]);
    expect(fit.lambda).toBe(0.3);
    expect(fit.r2["cost"]).toBeGreaterThan(0.9);
    expect(fit.r2["flat"]).toBeUndefined();
  });

  it("uses weights with the sum 1, and stays between the measured values", async () => {
    await fc.assert(
      fc.property(fc.array(fc.double({ min: -50, max: 50, noNaN: true }), { minLength: 8, maxLength: 8 }), fc.constantFrom("a", "b", "new"), (row, kind) => {
        const f = fitVectors(fileOf([row]), [1]);
        const w = f.weights({ kind });
        expect(w.reduce((s, x) => s + x, 0)).toBeCloseTo(1, 9);
        const v = f.predict({ kind })[0]!.measures["cost"]!;
        expect(v).toBeGreaterThanOrEqual(Math.min(...row));
        expect(v).toBeLessThanOrEqual(Math.max(...row));
      }),
      { seed: 67 },
    );
  });

  it("does not read the input that it holds out", () => {
    const changed = { ...SPLIT, values: SPLIT.values.map((t) => t.map((r) => r.map((v, i) => (i === 2 ? 1000 : v)))) };
    expect(fitVectors(changed, [1]).heldOut(2)).toEqual(fitVectors(SPLIT, [1]).heldOut(2));
    expect(fitVectors(changed, [1]).heldOut(3)).not.toEqual(fitVectors(SPLIT, [1]).heldOut(3));
  });

  it("holds out an input as a file without that input does", () => {
    const rest = { ...SPLIT, inputs: SPLIT.inputs.filter((_, i) => i !== 2), hard: SPLIT.hard.map((r) => r.filter((_, i) => i !== 2)), values: SPLIT.values.map((t) => t.map((r) => r.filter((_, i) => i !== 2))) };
    const [held, without] = [fitVectors(SPLIT, [1]).heldOut(2), fitVectors(rest, [1]).predict(SPLIT.inputs[2]!.features)];
    held.forEach((c, i) => expect(c.measures["cost"]).toBeCloseTo(without[i]!.measures["cost"]!, 9));
  });

  it("leaves out an input where a measure has no value", () => {
    const file = fileOf([[1, 3, null, null]], [[0, 0, 0, 0]]);
    expect(fitVectors(file, [1e6]).predict({})[0]!.measures["cost"]).toBeCloseTo(2, 3);
  });

  it("gives no prediction for a config that failed on an input", () => {
    const file = fileOf([[1, 1, 1, null], [2, 2, 2, 2]]);
    expect(fitVectors(file).predict({ kind: "a" }).map((c) => c.skipped === undefined)).toEqual([false, true]);
  });

  it("measures its choice against one config for all inputs", () => {
    expect(vectorSkill(SPLIT, fit, CHEAP, REGISTRY)).toEqual({ model: 1, single: 0.5, inputs: 8 });
    const equal = fileOf([[1, 1, 1, 1], [1, 1, 1, 1]]);
    expect(vectorSkill(equal, fitVectors(equal), CHEAP, REGISTRY)).toEqual({ model: 1, single: 1, inputs: 4 });
  });

  it("calculates the held-out candidates of an input one time, for all objectives", () => {
    const own = fitVectors(SPLIT);
    const [predicted, means] = [own.heldOut(2), own.heldOutMean(2)];
    vectorSkill(SPLIT, own, CHEAP, REGISTRY);
    expect(own.heldOut(2)).toBe(predicted);
    expect(own.heldOutMean(2)).toBe(means);
    // The mean does not read its own input, and each input has its own answer.
    const changed = fileOf([[1, 1, 100, 1], [2, 2, 2, 2]]);
    expect(fitVectors(changed).heldOutMean(2)[0]!.measures["cost"]).toBe(1);
    expect(fitVectors(changed).heldOutMean(0)[0]!.measures["cost"]).toBe(34);
  });
});
