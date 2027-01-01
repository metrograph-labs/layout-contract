import type { LayoutInput } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import { jointCorpus, SET_V2 } from "./corpus.ts";
import { configRun, JOINT_SPACE } from "./space.ts";
import { changePair, jointStability, stabilityOfInput, type JointLayout } from "./stability.ts";
import { INCUMBENT, sampleConfigs } from "./sweep.ts";
import { sweepSpace } from "./sweep-space.ts";

const box = (id: string, x: number, y: number) => ({ id, w: 10, h: 10, x, y });
const input = (boxes: LayoutInput["boxes"], container: LayoutInput["container"] = { w: 100, fixed: "width" }): LayoutInput => ({ schema: "layout-input/1", id: "t/a", container, boxes, edges: [{ id: "e", source: "a", target: "b" }] });
const layout = (boxes: LayoutInput["boxes"], points: { x: number; y: number }[], container?: LayoutInput["container"]): JointLayout => ({ input: input(boxes, container), routes: [{ edge: "e", points }] });

describe("the joint stability measures", () => {
  const line = [{ x: 10, y: 5 }, { x: 50, y: 5 }];
  const base = layout([box("a", 0, 0), box("b", 50, 0)], line);

  it("gives 0 for the same layout, and does not count a box that only the variant has", () => {
    expect(jointStability(base, { ...base, input: input([...base.input.boxes, box("c", 0, 50)]) })).toEqual({ mean: 0, moved: 0, stays: 3 });
  });

  it("gives the mean move of the boxes and the routes in container widths", () => {
    // The box b moves 30 and the end of the route moves 30. The box a stays. The width is 100.
    const variant = layout([box("a", 0, 0), box("b", 50, 30)], [{ x: 10, y: 5 }, { x: 50, y: 35 }]);
    const read = jointStability(base, variant)!;
    expect(read.mean).toBeCloseTo((0 + 0.3 + 0.3) / 3, 12);
    expect(read.moved).toBeCloseTo(2 / 3, 12);
    // With no fixed width, the unit is the hull of the boxes of the base: 60.
    expect(jointStability(layout(base.input.boxes, line, { h: 100, fixed: "height" }), variant)!.mean).toBeCloseTo((0.5 + 0.5) / 3, 12);
  });

  it("sees a route that reverses as a move, and gives nothing when nothing stays", () => {
    const back = layout(base.input.boxes, [...line].reverse());
    expect(jointStability(base, back)!.mean).toBeCloseTo(0.4 / 3, 12);
    expect(jointStability(base, { input: input([box("z", 0, 0)]), routes: [] })).toBeUndefined();
  });
});

describe("a change pair", () => {
  const { inputs } = jointCorpus(SET_V2, { seeds: [1] });
  const small = inputs.filter((i) => i.boxes.length <= 20 && (i.edges?.length ?? 0) > 0)[0]!;

  it("removes one box with no children, with its edges, by a seeded draw", () => {
    const pair = changePair(small)!;
    expect(pair).toEqual(changePair(small));
    expect(pair.base.boxes).toEqual(small.boxes.filter((b) => b.id !== pair.box));
    expect(small.boxes.some((b) => b.parent === pair.box)).toBe(false);
    expect(pair.base.edges).toEqual(small.edges!.filter((e) => e.source !== pair.box && e.target !== pair.box));
    expect(pair.variant).toMatchObject({ base: pair.base.id, change: "add", id: small.id });
    expect(pair.base.hash).not.toBe(small.hash);
    expect(changePair({ ...small, boxes: small.boxes.slice(0, 1) })).toBeUndefined();
  });

  it("gives the stability of a config of the space, and the same values again", () => {
    const configs = [JOINT_SPACE.named![INCUMBENT]!];
    const [read] = stabilityOfInput(small, configs, { corpus: SET_V2 });
    expect(read!.stays).toBeGreaterThan(small.boxes.length - 2);
    expect(read!.mean).toBeGreaterThanOrEqual(0);
    expect(read!.moved).toBeLessThanOrEqual(1);
    expect(stabilityOfInput(small, configs, { corpus: SET_V2 })).toEqual([read]);
  });

  it("runs the configs of the engine spaces: a named config has the values of the bench, and drawn configs have values", () => {
    const space = sweepSpace("engines");
    const bench = stabilityOfInput(small, [JOINT_SPACE.named![INCUMBENT]!], { corpus: SET_V2 });
    expect(stabilityOfInput(small, [space.named![INCUMBENT]!], { corpus: SET_V2, space })).toEqual(bench);
    const drawn = sampleConfigs({ n: 24, seed: 3, known: new Set() }, space).filter((c) => configRun(c, space).packEntry !== undefined);
    // Most packers of the engine space refuse a shaped container, so the drawn configs run on a plain one.
    const plain = input([box("a", 0, 0), box("b", 0, 0), box("c", 0, 0), box("d", 0, 0)]);
    expect(stabilityOfInput(plain, drawn, { corpus: SET_V2, space }).filter((read) => read !== undefined).length).toBeGreaterThan(drawn.length / 2);
  });
});
