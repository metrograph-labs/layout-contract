import type { LayoutRecord } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import type { AnalysisInput } from "./analysis.ts";
import { pairId } from "./runner.ts";
import { readSkeletons, skeletonMarkdown, type SkeletonRead } from "./skeleton-read.ts";
import { skeletonEntries } from "./skeleton.ts";

const ENTRIES = skeletonEntries().map((e) => ({ pair: pairId(e.id, e.router), base: pairId(e.pack, e.router) }));
const LANES = ["lanes-sides.maxrects-cp.corners+corners", "lanes-sides.rows.corners+corners"];
const SKELETON = "lanes-skeleton.maxrects-cp.corners+corners";
/** The 14 pairs of the document. */
const PAIRS = [...ENTRIES.flatMap((e) => [e.pair, e.base]), ...LANES];

/** The inputs of `joint-v2` by count: 222 of the headline cell and 81 of the stress cell, with 3 seeds of each spec. */
const INPUTS: readonly AnalysisInput[] = Array.from({ length: 303 }, (_, i) => ({ id: `i${i}`, seed: (i % 3) + 1, spec: `s${Math.floor(i / 3)}`, kind: "rect-grid", cell: {}, ...(i < 222 ? {} : { stress: true }) }));

interface Values {
  readonly fill?: number;
  readonly excess?: number;
  readonly breaks?: number;
  readonly use?: number;
  readonly ms?: number;
  readonly skipped?: boolean;
}

/** This function gives one made-up record for each pair and input. A pair without values gets the plain values. */
function records(of: (pair: string, input: AnalysisInput) => Values, pairs: readonly string[] = PAIRS, inputs: readonly AnalysisInput[] = INPUTS): LayoutRecord[] {
  return inputs.flatMap((input) =>
    pairs.map((strategy): LayoutRecord => {
      const { fill = 0.6, excess = 0, breaks = 0, use = 0.3, ms = 10, skipped = false } = of(strategy, input);
      return {
        schema: "layout-record/1",
        stage: "joint",
        step: "joint",
        strategy,
        options: {},
        corpus: "test",
        input: input.id,
        inputHash: "",
        set: "test",
        seed: input.seed,
        nodes: 3,
        edges: 2,
        measures: { "pack.overflow": excess > 0 ? 1 : 0, "pack.overflow.excessArea": excess, "pack.fill": fill, "joint.fill": fill, "joint.ms": ms, "route.mixed": 0, "route.cap.1.25": 0, "skeleton.use": use, "skeleton.corridors": 2 },
        hard: { "pack.no-overlap": 0, "route.violations": 0, "route.no-pass-through": breaks },
        deterministic: skipped ? null : true,
        ms: 1,
        ...(skipped ? { skipped: "no room" } : { outputHash: `${strategy}:${input.id}` }),
      } as LayoutRecord;
    }),
  );
}

const skeleton = (pair: string): boolean => pair.startsWith("lanes-skeleton.");
/** The run that the document expects: a skeleton pair loses fill, and it has fewer breaks in the stress cell. */
const expected = (pair: string, input: AnalysisInput): Values =>
  input.stress === true ? { breaks: skeleton(pair) ? 2 : 3 } : skeleton(pair) ? { fill: 0.5, ms: 20, excess: pair === SKELETON && input.seed === 1 ? 5 : 0 } : { excess: pair === "maxrects-cp+corners" ? 5 : 0 };

const held = (read: SkeletonRead): Record<string, boolean | "no read"> => Object.fromEntries(read.claims.map((c) => [c.id, c.noRead === true ? "no read" : c.held]));

describe("readSkeletons", () => {
  it("reads each claim of the document, and keeps the pairs out when no pair has a gain", () => {
    const read = readSkeletons(records((pair, input) => (pair === "maxrects-cp+corners" ? { ...expected(pair, input), excess: 0, fill: 0.6 } : expected(pair, input))), INPUTS)!;
    expect(read.inputs).toEqual({ headline: 222, stress: 81 });
    expect(held(read)).toEqual({ K1: true, K2: true, K3: false, K4: true, K5: true, K6: true, K7: false, K8: true, K9: true });
    expect(read.decision).toBe("out");
    expect(read.sketchFirst).toBe(false);
    // The pair has the fill 0.5 on two seeds and misses the floor on one, and the base pair has 0.6.
    const gain = read.gains.find((g) => g.pair === SKELETON)!.gain;
    expect(gain.mean).toBeCloseTo((2 * 0.5) / 3 - 0.6, 9);
    expect(gain.hi).toBeLessThan(0);
  });

  it("makes the skeleton an option only when K7 holds and K4 does not hold", () => {
    // The base pair misses the floor on each headline input, so the skeleton pair has a gain.
    const lanesWin = readSkeletons(records(expected), INPUTS)!;
    expect(held(lanesWin)).toMatchObject({ K3: true, K4: true, K7: true });
    expect(lanesWin.decision).toBe("out");
    const lanesLose = readSkeletons(records((pair, input) => (LANES.includes(pair) && input.stress !== true ? { excess: 5 } : expected(pair, input))), INPUTS)!;
    expect(held(lanesLose)).toMatchObject({ K4: false, K7: true });
    expect(lanesLose.decision).toBe("option");
  });

  it("does not hold a claim at the wrong side of its limit", () => {
    const read = readSkeletons(
      records((pair, input) => {
        const v = expected(pair, input);
        if (!skeleton(pair)) return v;
        // The breaks are on 64 stress inputs, and the mean use is 0.19. One pair is slow, and one record is skipped.
        return { ...v, use: 0.19, ...(input.stress === true ? { breaks: Number(input.id.slice(1)) < 222 + 64 ? 9 : 0 } : { ms: pair === SKELETON ? 25 : 20, skipped: pair === SKELETON && input.id === "i0" }) };
      }),
      INPUTS,
    )!;
    expect(held(read)).toMatchObject({ K1: false, K5: false, K6: false, K8: false, K9: false });
    expect(read.sketchFirst).toBe(true);
    expect(skeletonMarkdown(read)).toContain("so a better sketch comes before a better pack");
  });

  it("gives no read for a claim without its pairs, and no decision for a part of the corpus", () => {
    const only = readSkeletons(records(expected, [SKELETON, "maxrects-cp+corners"]), INPUTS)!;
    expect(held(only)).toEqual({ K1: "no read", K2: "no read", K3: true, K4: "no read", K5: "no read", K6: "no read", K7: true, K8: "no read", K9: "no read" });
    expect(only.decision).toBe("no read");
    expect(only).not.toHaveProperty("sketchFirst");
    const part = INPUTS.filter((i) => i.seed === 1);
    const small = readSkeletons(records(expected, PAIRS, part), part)!;
    expect(held(small)["K5"]).toBe("no read");
    expect(small.decision).toBe("no read");
    expect(skeletonMarkdown(small)).toContain("| K5 | no read |");
  });

  it("gives nothing for a run without a skeleton pair", () => {
    expect(readSkeletons(records(expected, ["rows+corners", ...LANES]), INPUTS)).toBeUndefined();
  });
});
