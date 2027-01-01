import type { LayoutInput, PackOutput } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import { BASE_ARM, CO_ARMS, CO_BASES, CO_MEASURES, coMiss, coResults, type CoRow, coRows, placeForPorts } from "./co-arms.ts";
import { ALIGN_TERM, PORTS_TERM } from "./co-terms.ts";
import { OVERLAP_TERM } from "./energy.ts";
import { jointCorpus } from "./corpus.ts";
import { packEntry, packInputOf, runInput } from "./runner.ts";
import { energyOfPack } from "./turn-pass.ts";

/** The smallest inputs of the corpus that the read takes, one for each family. */
const INPUTS: readonly LayoutInput[] = jointCorpus("joint-v2", { seeds: [1] }).inputs.filter((i) => coMiss(i, 12) === undefined).slice(0, 4);

/** The arm `search` routes each try two times, which takes 5.3 s on a CI runner. The default limit of a test is 5 s. */
const SEARCH_LIMIT_MS = 20_000;

describe("the co-optimization arms", () => {
  it("give the base the values of the record of its pair", () => {
    expect(INPUTS.length).toBe(4);
    for (const input of INPUTS)
      for (const base of CO_BASES) {
        const [row] = coRows(input, base, [], 10);
        const record = runInput(input, undefined, { pairs: [base.id], corpus: "joint-v2" })[0]!;
        expect(row!.hash).toBe(record.outputHash);
        for (const m of CO_MEASURES) if (record.measures[m] !== undefined) expect(row!.measures[m], m).toBeCloseTo(record.measures[m], 9);
      }
  });

  it("give one row for each arm, in the order of the arms", () => {
    const rows = coRows(INPUTS[0]!, CO_BASES[0]!, CO_ARMS, 10);
    expect(rows.map((r) => r.arm)).toEqual([BASE_ARM, ...CO_ARMS.map((a) => a.id)]);
  }, SEARCH_LIMIT_MS);

  // One case for each arm: the two runs of all the arms in one case pass the time limit of a test on a slow runner.
  it.each(CO_ARMS.map((a) => [a.id, a] as const))("give the same rows two times for the arm %s", (id, arm) => {
    const run = (): CoRow[] => coRows(INPUTS[0]!, CO_BASES[0]!, [arm], 100);
    const rows = run();
    expect(rows.map((r) => r.arm)).toEqual([BASE_ARM, id]);
    expect(run()).toEqual(rows);
  }, SEARCH_LIMIT_MS);

  it("make the routes shorter on a layout with room for it", () => {
    const rows = INPUTS.flatMap((i) => coRows(i, CO_BASES[0]!, CO_ARMS.filter((a) => a.id === "wire"), 1000));
    const [result] = coResults(rows);
    expect(result!.ratios["joint.route.length"]!.ratio).toBeLessThan(1);
  });

  it("make the edges of a grid of chains straight, with no new overlap", () => {
    // Four chains of four boxes with different heights. The packer sorts the boxes by their size, so the chains are not in rows.
    const boxes = Array.from({ length: 16 }, (_, i) => ({ id: `b${i}`, w: 20 + 5 * (i % 3), h: 14 + 6 * (i % 4), margin: 6 }));
    const input: LayoutInput = { schema: "layout-input/1", id: "chains", seed: 1, container: { fixed: "size", w: 260, h: 260 }, boxes, edges: boxes.flatMap((_, i) => (i % 4 === 3 ? [] : [{ id: `e${i}`, source: `b${i}`, target: `b${i + 1}` }])) };
    const base = CO_BASES[0]!;
    const start = packEntry(base.pack, packInputOf(input), 1);
    const { output } = CO_ARMS.find((a) => a.id === "align")!.run({ input, start, pack: base.pack, router: base.router, steps: 4000, routed: undefined as never }) as { output: PackOutput };
    expect(energyOfPack(input, start, ALIGN_TERM)).toBeGreaterThan(0.1);
    expect(energyOfPack(input, output, ALIGN_TERM)).toBeLessThan(0.25 * energyOfPack(input, start, ALIGN_TERM));
    expect(energyOfPack(input, output, OVERLAP_TERM)).toBe(0);
  });

  it("turn a box to its edge when the box can turn", () => {
    const boxes = Array.from({ length: 6 }, (_, i) => ({ id: `b${i}`, w: 20, h: 20, margin: 2, ports: [{ id: "p", side: "left" as const, along: 0.5 }] }));
    const input: LayoutInput = { schema: "layout-input/1", id: "ports", seed: 1, container: { fixed: "none" }, boxes, edges: [1, 2, 3, 4, 5].map((i) => ({ id: `e${i}`, source: `b${i - 1}`, target: `b${i}`, sourcePort: "p", targetPort: "p" })) };
    const start = packEntry(CO_BASES[0]!.pack, packInputOf(input), 1);
    expect(placeForPorts(input, start, 500).placements.some((p) => p.turn === 90)).toBe(false);
    const free = CO_ARMS.find((a) => a.id === "ports-turn")!.inputOf!(input);
    const output = placeForPorts(free, start, 500);
    expect(output.placements.some((p) => p.turn === 90)).toBe(true);
    expect(energyOfPack(free, output, PORTS_TERM)).toBeLessThan(0.8 * energyOfPack(input, start, PORTS_TERM));
  });

  it("refuse an input with more than rectangles in a plain container", () => {
    const input = INPUTS[0]!;
    expect(coMiss({ ...input, edges: [] })).toMatch(/no edges/);
    expect(coMiss({ ...input, obstacles: [{ id: "o", region: { kind: "rect", x: 0, y: 0, w: 1, h: 1 } }] })).toMatch(/obstacles/);
    expect(coMiss(input, 1)).toMatch(/more than 1 boxes/);
  });
});

describe("coResults", () => {
  const row = (family: string, seed: number, arm: string, length: number, verdict?: CoRow["verdict"]): CoRow => ({ input: `${family}/${seed}`, family, base: "p+r", arm, hard: 1, measures: { "joint.route.length": length }, hash: "", ...(verdict === undefined ? {} : { verdict }) });

  it("counts a family one time and gives the geometric mean ratio", () => {
    const rows = ["f", "g"].flatMap((f) => [1, 2].flatMap((s) => [row(f, s, BASE_ARM, 100), row(f, s, "arm", f === "f" ? 50 : 200, f === "f" ? "better" : s === 1 ? "worse" : "tie")]));
    const [r] = coResults(rows);
    expect(r).toMatchObject({ base: "p+r", arm: "arm", inputs: 4, better: 2, worse: 1, tie: 1, wins: 1, losses: 1, p: 1, pHolm: 1, hard: [4, 4] });
    expect(r!.ratios["joint.route.length"]).toMatchObject({ families: 2 });
    expect(r!.ratios["joint.route.length"]!.ratio).toBeCloseTo(1, 12);
  });

  it("count the inputs with more even gaps, and give no ratio for the gaps", () => {
    const row = (input: string, arm: string, gapCv: number): CoRow => ({ base: "p+r", arm, input, family: input, hard: 0, verdict: arm === BASE_ARM ? "base" : "tie", measures: { "pack.balance.gapCv": gapCv } }) as unknown as CoRow;
    // The input "even" has a base of 0 with a rounding error. A ratio of it has no meaning.
    const rows = [row("even", BASE_ARM, 1e-16), row("even", "arm", 0.2), row("same", BASE_ARM, 0), row("same", "arm", 1e-15), row("odd", BASE_ARM, 0.5), row("odd", "arm", 0.1)];
    const [r] = coResults(rows);
    expect(r!.gaps).toEqual([1, 1]);
    expect(r!.ratios["pack.balance.gapCv"]).toBeUndefined();
  });
});
