import { describe, expect, it } from "vitest";
import { anchorPoint, checkInput, packHard, packOutputForm, turnBox, type BoxAnchor, type LayoutBox, type LayoutInput, type PackOutput } from "./index.ts";

// The side anchor of a box, the hard rule `anchor-kept`, and the reasons of an output.

/** An input with the boxes `boxes` in a container of the width 100. */
const input = (boxes: readonly LayoutBox[], inset = 0): LayoutInput => ({ schema: "layout-input/1", id: "t", container: { w: 100, fixed: "width", inset }, boxes });

/** An output of the size 100 by `h`. */
const out = (h: number, ...placements: PackOutput["placements"]): PackOutput => ({ placements, overflow: [], size: { w: 100, h }, moved: [] });

/** A box of 20 by 10 with an anchor. */
const box = (anchor: BoxAnchor, more: Partial<LayoutBox> = {}): LayoutBox => ({ id: "a", w: 20, h: 10, anchor, ...more });

describe("anchorPoint", () => {
  const size = { w: 100, h: 60 };
  it("puts the box on each side, at a share of the free length", () => {
    expect(anchorPoint(box({ side: "top", at: 0.5 }), { side: "top", at: 0.5 }, size)).toEqual({ x: 40, y: 0 });
    expect(anchorPoint(box({ side: "bottom", at: 1 }), { side: "bottom", at: 1 }, size)).toEqual({ x: 80, y: 50 });
    expect(anchorPoint(box({ side: "left", at: 0 }), { side: "left", at: 0 }, size)).toEqual({ x: 0, y: 0 });
    expect(anchorPoint(box({ side: "right", offset: 7 }), { side: "right", offset: 7 }, size)).toEqual({ x: 80, y: 7 });
  });

  it("keeps the margin and the inset free, and reads the bounding box of a shape", () => {
    const margin = { top: 1, right: 2, bottom: 3, left: 4 };
    expect(anchorPoint(box({ side: "bottom", offset: 0 }, { margin }), { side: "bottom", offset: 0 }, size, 5)).toEqual({ x: 9, y: 42 });
    expect(anchorPoint(box({ side: "right", at: 1 }, { margin }), { side: "right", at: 1 }, size, 5)).toEqual({ x: 73, y: 42 });
    const disc = box({ side: "top", at: 0 }, { shape: { kind: "circle", cx: 10, cy: 5, r: 4 } });
    expect(anchorPoint(disc, disc.anchor!, size)).toEqual({ x: -6, y: -1 });
  });
});

describe("the hard rule anchor-kept", () => {
  it("is only in the counts of an input with an anchor", () => {
    expect(packHard(input([{ id: "a", w: 20, h: 10 }]), out(50, { id: "a", x: 0, y: 0 }))).not.toHaveProperty("anchor-kept");
    expect(packHard(input([box({ side: "top", at: 0 })]), out(50, { id: "a", x: 0, y: 0 }))["anchor-kept"]).toBe(0);
  });

  it("reads the final size, so the bottom moves with a free height", () => {
    const i = input([box({ side: "bottom", at: 0.5 })]);
    expect(packHard(i, out(50, { id: "a", x: 40, y: 40 }))["anchor-kept"]).toBe(0);
    expect(packHard(i, out(51, { id: "a", x: 40, y: 40 }))["anchor-kept"]).toBe(1);
    expect(packHard(i, out(50, { id: "a", x: 40.0005, y: 40 }))["anchor-kept"]).toBe(0);
    expect(packHard(i, out(50, { id: "a", x: 40.01, y: 40 }))["anchor-kept"]).toBe(1);
  });

  it("counts a box with no placement one time, also in the overflow", () => {
    const i = input([box({ side: "top", at: 0 })]);
    expect(packHard(i, { ...out(50), overflow: ["a"] })).toMatchObject({ complete: 0, "anchor-kept": 1 });
    expect(packHard(i, out(50))).toMatchObject({ complete: 1, "anchor-kept": 1 });
    // A position in the input is not a placement
    expect(packHard(input([box({ side: "top", at: 0 }, { x: 0, y: 0 })]), out(50))["anchor-kept"]).toBe(1);
  });

  it("uses the size after a turn and after a resize", () => {
    const turned = box({ side: "right", offset: 0 }, { turnable: true });
    expect(packHard(input([turned]), out(50, { id: "a", x: 90, y: 0, turn: 90 }))["anchor-kept"]).toBe(0);
    expect(packHard(input([turned]), out(50, { id: "a", x: 80, y: 0, turn: 90 }))["anchor-kept"]).toBe(1);
    const wide = box({ side: "right", offset: 0 }, { resize: { maxW: 40 } });
    expect(packHard(input([wide]), out(50, { id: "a", x: 60, y: 0, w: 40 }))["anchor-kept"]).toBe(0);
  });

  it("counts a placement that is not a place, and does not throw for it", () => {
    const i = input([box({ side: "top", at: 0 })]);
    expect(packHard(i, out(50, { id: "a", x: Number.NaN, y: 0 }))).toMatchObject({ complete: 1, "anchor-kept": 1 });
    expect(packHard(i, { ...out(50), placements: [null] as unknown as PackOutput["placements"] })["anchor-kept"]).toBe(1);
  });

  it("reads a fixed side from the input, not from the size of the output", () => {
    const i = input([box({ side: "right", offset: 0 })]);
    expect(packHard(i, { ...out(50, { id: "a", x: 180, y: 0 }), size: { w: 200, h: 50 } })["anchor-kept"]).toBe(1);
    expect(packHard(i, { ...out(50, { id: "a", x: 80, y: 0 }), size: { w: 200, h: 50 } })["anchor-kept"]).toBe(0);
  });

  it("keeps the anchor in the axes of the container when the box turns", () => {
    expect(turnBox(box({ side: "right", offset: 3 })).anchor).toEqual({ side: "right", offset: 3 });
  });
});

describe("the input problems of an anchor", () => {
  it("accepts a good anchor", () => {
    for (const a of [{ side: "top", at: 0 }, { side: "left", at: 1 }, { side: "right", offset: 0 }] as const) expect(checkInput(input([box(a)]))).toEqual([]);
  });

  it("refuses a bad side, a bad place, two places and no place", () => {
    const bad = (a: unknown): readonly string[] => checkInput(input([box(a as BoxAnchor)]));
    expect(bad({ side: "up", at: 0 })).toEqual(["box a: the anchor side up is not top, right, bottom or left"]);
    expect(bad({ side: "top" })).toEqual(["box a: the anchor needs at or offset, and not both"]);
    expect(bad({ side: "top", at: 0, offset: 0 })).toEqual(["box a: the anchor needs at or offset, and not both"]);
    for (const at of [-0.1, 1.1, Number.NaN, "0"]) expect(bad({ side: "top", at })).toEqual([`box a: the anchor value at ${at} is not a number from 0 to 1`]);
    for (const offset of [-1, Infinity, Number.NaN]) expect(bad({ side: "top", offset })).toEqual([`box a: the anchor offset ${offset} is not a finite number of 0 or more`]);
    expect(bad(null)).toEqual(["box a: the anchor is not an object"]);
  });

  it("gives a problem, not a throw, for a box that is not a record", () => {
    expect(checkInput(input([null, box({ side: "top", at: 2 })] as unknown as readonly LayoutBox[]))).toEqual(["box 0: the entry has no string id", "box a: the anchor value at 2 is not a number from 0 to 1"]);
  });

  it("refuses a locked box and a container with a shape", () => {
    expect(checkInput(input([box({ side: "top", at: 0 }, { locked: true, x: 0, y: 0 })]))).toEqual(["box a: a locked box has an anchor"]);
    const round: LayoutInput = { ...input([box({ side: "top", at: 0 })]), container: { fixed: "size", w: 100, h: 100, shape: { kind: "circle", cx: 50, cy: 50, r: 50 } } };
    expect(checkInput(round)).toEqual(["box a: an anchor needs a container without a shape"]);
  });
});

describe("the reasons of an output", () => {
  const plain: PackOutput = { placements: [{ id: "a", x: 0, y: 0 }], overflow: ["b", "c"], size: { w: 10, h: 10 }, moved: [] };
  const told: PackOutput = {
    ...plain,
    fallback: { from: "force", to: "maxrects", reason: "cap" },
    overflowReasons: [{ id: "b", reason: "too-large" }, { id: "c", reason: "no-place" }],
  };

  it("does not change the form of an output, so a fingerprint stays", () => {
    expect(packOutputForm(told)).toEqual(packOutputForm(plain));
  });
});
