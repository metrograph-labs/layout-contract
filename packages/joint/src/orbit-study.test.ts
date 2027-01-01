import { edgeStep, type LayoutInput, stepRandom } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import { ORBIT_CUT, type OrbitTrial, orbitSummary, orbitTrial } from "./orbit-study.ts";
import { PACK_ENTRIES } from "./runner.ts";

const MAXRECTS = PACK_ENTRIES.find((e) => e.id === "maxrects-bl")!;

/** This function gives an input of 14 boxes with a margin of 10, so the median gap of its pack is 20. */
function sample(seed: number): LayoutInput {
  const random = stepRandom(seed, "orbit-study-test");
  const boxes = Array.from({ length: 14 }, (_, i) => ({ id: `b${i}`, w: 60 + Math.floor(random() * 80), h: 40 + Math.floor(random() * 50), margin: 10 }));
  return edgeStep({ schema: "layout-input/1", id: `o${seed}`, seed, container: { fixed: "none" }, boxes }, { edgeDensity: "sparse", edgeShape: "random" }, seed);
}

const inputs = [1, 2, 3, 4, 5].map(sample);
const trials = (options: Partial<Parameters<typeof orbitTrial>[1]>): OrbitTrial[] => inputs.flatMap((input) => orbitTrial(input, { pack: MAXRECTS, share: 0.5, margin: 4, ...options }) ?? []);

describe("orbitTrial", () => {
  it("clears the lines from an orbit of half the gap with less than 15% more area (claim O1)", () => {
    const result = orbitSummary(trials({}));
    expect(result.inputs).toBe(5);
    expect(result.area).toBeLessThan(0.15);
    expect(result.lines.inputs).toBeGreaterThanOrEqual(2);
    expect(result.lines.most).toBe(result.lines.inputs);
  });

  it("clears the boxes and the lines from an orbit of 2 gaps, and that costs area", () => {
    const result = orbitSummary(trials({ share: 2 }));
    expect(result.boxes.inputs).toBe(5);
    expect(result.boxes.cut!).toBeGreaterThanOrEqual(ORBIT_CUT);
    expect(result.lines.cut!).toBeGreaterThanOrEqual(ORBIT_CUT);
    expect(result.area).toBeGreaterThan(0);
  });

  it("leaves the boxes in the orbits with a packer that does not read the field", () => {
    const [rows] = trials({ share: 2, pack: { id: "rows", strategy: "rows", options: {} } });
    expect(rows!.ignored.boxes).toBeGreaterThan(0);
    expect(rows!.read.boxes).toBe(rows!.ignored.boxes);
    expect(rows!.read.area).toBe(rows!.ignored.area);
  });

  it("ignores the orbits of the input itself in the first drawing", () => {
    const own = { ...inputs[0]!, boxes: inputs[0]!.boxes.map((b) => ({ ...b, orbit: 40 })) };
    const trial = orbitTrial(own, { pack: MAXRECTS, share: 0.5, margin: 4 })!;
    expect(trial.ignored.area).toBe(trials({})[0]!.ignored.area);
    expect(trial.ignored.boxes).toBeGreaterThan(0);
    expect(trial.read.boxes).toBeLessThan(0.2 * trial.ignored.boxes);
  });

  it("has nothing to cut when the hard margin of the router is the orbit", () => {
    expect(orbitSummary(trials({ margin: 10 })).lines).toEqual({ inputs: 0, cut: undefined, least: undefined, most: 0 });
  });

  it("gives no trial for an input with no gap or no routes", () => {
    const options = { pack: MAXRECTS, share: 0.5, margin: 4 };
    expect(orbitTrial({ ...inputs[0]!, boxes: inputs[0]!.boxes.map((b) => ({ ...b, margin: 0 })) }, options)).toBeUndefined();
    expect(orbitTrial({ ...inputs[0]!, edges: [] }, options)).toBeUndefined();
  });
});

describe("orbitSummary", () => {
  it("gives the medians, and the cut only over the inputs with an intrusion", () => {
    const one = (area: number, before: number, after: number): OrbitTrial => ({ orbit: 1, ignored: { area: 100, boxes: 0, lines: before, ink: 10 }, read: { area, boxes: 0, lines: after, ink: 12 } });
    const result = orbitSummary([one(100, 0, 0), one(110, 0.5, 0.25), one(150, 0.5, 0)]);
    expect(result).toMatchObject({ inputs: 3, boxes: { inputs: 0, cut: undefined, most: 0 }, lines: { inputs: 2, cut: 0.75, least: 0.5, most: 1 } });
    expect(result.area).toBeCloseTo(0.1, 12);
    expect(result.ink).toBeCloseTo(0.2, 12);
    expect(() => orbitSummary([])).toThrow(RangeError);
  });
});
