import { describe, expect, it } from "vitest";
import { countResizeBreaks, outputProblems, packHard, regionProblems, type LayoutBox, type LayoutInput, type PackOutput, type Placement } from "./index.ts";

// The check of an output, and the hard rules on an output with values that are not numbers.

const input = (boxes: LayoutBox[], extra: Partial<LayoutInput> = {}): LayoutInput => ({
  schema: "layout-input/1",
  id: "t",
  container: { w: 100, h: 100, fixed: "size" },
  boxes,
  ...extra,
});
const output = (placements: readonly Placement[], extra: Partial<PackOutput> = {}): PackOutput => ({ placements, overflow: [], size: { w: 100, h: 100 }, moved: [], ...extra });
const box = (id: string, extra: Partial<LayoutBox> = {}): LayoutBox => ({ id, w: 10, h: 10, ...extra });
/** A value of a wrong type, as a file from another program can have it. */
const wrong = <T>(value: unknown): T => value as T;

const CLEAN = { "no-overlap": 0, "in-container": 0, "locked-kept": 0, complete: 0 };

describe("packHard with a placement that is not a place", () => {
  it.each([
    ["x and y of NaN", { id: "a", x: Number.NaN, y: Number.NaN }],
    ["an infinite x", { id: "a", x: Number.POSITIVE_INFINITY, y: 0 }],
    ["no x and no y", wrong<Placement>({ id: "a" })],
    ["a text for x", wrong<Placement>({ id: "a", x: "5", y: 0 })],
  ])("counts %s in complete, also when the box is in overflow", (_name, placement) => {
    expect(packHard(input([box("a")]), output([placement]))).toEqual({ ...CLEAN, complete: 1 });
    expect(packHard(input([box("a")]), output([placement], { overflow: ["a"] }))).toEqual({ ...CLEAN, complete: 1 });
    // A good placement of the same box does not hide the bad one.
    expect(packHard(input([box("a")]), output([placement, { id: "a", x: 0, y: 0 }])).complete).toBe(1);
  });

  it("reads a null placement as no placement", () => {
    expect(packHard(input([box("a")]), output([wrong(null)]))).toEqual({ ...CLEAN, complete: 1 });
  });

  it("counts a size of NaN in complete and in size-kept", () => {
    expect(packHard(input([box("a", { resize: { maxW: 20 } })]), output([{ id: "a", x: 0, y: 0, w: Number.NaN }]))).toEqual({ ...CLEAN, complete: 1, "size-kept": 1 });
  });

  it("counts a shape of an unknown kind in complete and in size-kept, with no throw", () => {
    const boxes = [box("a", { resize: { maxW: 20, reshape: true } })];
    expect(packHard(input(boxes), output([{ id: "a", x: 0, y: 0, shape: wrong({ kind: "hexagon" }) }]))).toEqual({ ...CLEAN, complete: 1, "size-kept": 1 });
  });

  it("keeps the overlap of two other boxes in no-overlap", () => {
    const boxes = ["A", "B", "N", "C"].map((id) => box(id));
    const placements = [{ id: "A", x: 0, y: 0 }, { id: "B", x: 80, y: 0 }, { id: "N", x: Number.NaN, y: 0 }, { id: "C", x: 5, y: 0 }];
    expect(packHard(input(boxes), output(placements))).toEqual({ ...CLEAN, "no-overlap": 1, complete: 1 });
    // The circles have a sort of their own.
    const discs = boxes.map((b): LayoutBox => ({ ...b, shape: { kind: "circle", cx: 5, cy: 5, r: 5 } }));
    expect(packHard(input(discs), output(placements))).toEqual({ ...CLEAN, "no-overlap": 1, complete: 1 });
  });

  it("counts a locked box in locked-kept, and the box stays at its place for the other rules", () => {
    const pin = box("pin", { x: 95, y: 0, locked: true });
    const placements = [{ id: "pin", x: Number.NaN, y: 0 }, { id: "a", x: 88, y: 0 }];
    expect(packHard(input([pin, box("a")]), output(placements))).toEqual({ "no-overlap": 1, "in-container": 1, "locked-kept": 1, complete: 0 });
  });

  it("keeps an obstacle at its place when its move is not a place", () => {
    const wall = { id: "wall", region: { kind: "rect" as const, x: 0, y: 0, w: 50, h: 50 }, move: { cost: 1 } };
    expect(packHard(input([box("a")], { obstacles: [wall] }), output([{ id: "a", x: 0, y: 0 }], { moved: [{ id: "wall", x: Number.NaN, y: 0 }] }))["no-overlap"]).toBe(1);
  });

  it("counts a size of the container that is not finite as one break of in-container", () => {
    const free = input([box("a")], { container: { fixed: "none" } });
    expect(packHard(free, output([{ id: "a", x: 0, y: 0 }], { size: { w: Number.NaN, h: 10 } }))).toEqual({ ...CLEAN, "in-container": 1 });
    expect(packHard(free, output([{ id: "a", x: 0, y: 0 }]))).toEqual(CLEAN);
  });
});

describe("packHard with an output that claims a change that the input does not permit", () => {
  const place = { id: "a", x: 500, y: 0 };

  it("reads a fixed side of the container from the input", () => {
    const wide = { w: 1000, h: 1000 };
    const outside = (container: LayoutInput["container"], placement: Placement, size = wide): number =>
      packHard(input([box("a")], { container: container! }), output([placement], { size }))["in-container"];
    expect(outside({ fixed: "size", w: 100, h: 100 }, place)).toBe(1);
    expect(outside({ fixed: "size", w: 100, h: 100 }, { id: "a", x: 0, y: 500 })).toBe(1);
    expect(outside({ fixed: "width", w: 100 }, place)).toBe(1);
    expect(outside({ fixed: "height", h: 100 }, { id: "a", x: 0, y: 500 })).toBe(1);
    // A free side comes from the output, and it does not count.
    expect(outside({ fixed: "width", w: 100 }, { id: "a", x: 0, y: 500 })).toBe(0);
    expect(outside({ fixed: "height", h: 100 }, place)).toBe(0);
    expect(outside({ fixed: "none" }, place)).toBe(0);
    // An output cannot make a fixed container smaller. The box is inside the container of the input.
    expect(outside({ fixed: "size", w: 100, h: 100 }, { id: "a", x: 90, y: 90 }, { w: 50, h: 50 })).toBe(0);
  });

  it("reads the fixed width of a circle container from the input", () => {
    const disc = box("a", { shape: { kind: "circle", cx: 5, cy: 5, r: 5 } });
    const container = { fixed: "width" as const, w: 100, shape: { kind: "circle" as const, cx: 50, cy: 50, r: 50 } };
    expect(packHard(input([disc], { container }), output([{ id: "a", x: 45, y: 300 }], { size: { w: 1000, h: 1000 } }))["in-container"]).toBe(1);
  });

  it("keeps an obstacle without move at its place", () => {
    const wall = { id: "wall", region: { kind: "rect" as const, x: 0, y: 0, w: 50, h: 50 } };
    const moved = [{ id: "wall", x: 10_000, y: 0 }];
    expect(packHard(input([box("a")], { obstacles: [wall] }), output([{ id: "a", x: 10, y: 10 }], { moved }))["no-overlap"]).toBe(1);
    expect(packHard(input([box("a")], { obstacles: [{ ...wall, move: { cost: 1 } }] }), output([{ id: "a", x: 10, y: 10 }], { moved }))["no-overlap"]).toBe(0);
  });

  it("counts a turn of a box without turnable in size-kept", () => {
    const long = box("a", { w: 100 });
    const turned = output([{ id: "a", x: 0, y: 0, turn: 90 }]);
    expect(packHard(input([long]), turned)).toEqual({ ...CLEAN, "size-kept": 1 });
    expect(packHard(input([{ ...long, turnable: false }]), turned)["size-kept"]).toBe(1);
    // A permitted turn does not add the rule, so the counts of a good output stay the same.
    expect(packHard(input([{ ...long, turnable: true }]), turned)).toEqual(CLEAN);
    expect(packHard(input([long]), output([{ id: "a", x: 0, y: 0, turn: 0 }]))).toEqual(CLEAN);
    // A placement counts one time, also with a bad size.
    expect(countResizeBreaks(input([long]), output([{ id: "a", x: 0, y: 0, turn: 90, w: 7 }]))).toBe(1);
  });
});

describe("outputProblems", () => {
  const boxes = [box("a", { turnable: true }), box("b")];
  const wall = { id: "wall", region: { kind: "rect" as const, x: 50, y: 50, w: 10, h: 10 }, move: { cost: 1 } };
  const rock = { id: "rock", region: { kind: "circle" as const, cx: 5, cy: 5, r: 5 } };
  const good = output([{ id: "a", x: 0, y: 0, turn: 90 }], { overflow: ["b"], moved: [{ id: "wall", x: 60, y: 60 }] });

  it("gives no problem for a good output", () => {
    expect(outputProblems(input(boxes, { obstacles: [wall] }), good)).toEqual([]);
  });

  it.each<[string, Partial<PackOutput>, string]>([
    ["an x of NaN", { placements: [{ id: "a", x: Number.NaN, y: 0 }] }, "placement a: the x value NaN is not a finite number"],
    ["no y", { placements: [wrong({ id: "a", x: 0 })] }, "placement a: the y value undefined is not a finite number"],
    ["a width of 0", { placements: [{ id: "a", x: 0, y: 0, w: 0 }] }, "placement a: the w value 0 is not a finite number over 0"],
    ["a height of Infinity", { placements: [{ id: "a", x: 0, y: 0, h: Number.POSITIVE_INFINITY }] }, "placement a: the h value Infinity is not a finite number over 0"],
    ["a turn of 45", { placements: [{ id: "a", x: 0, y: 0, turn: wrong(45) }] }, "placement a: the turn 45 is not 0 or 90"],
    ["a bad shape", { placements: [{ id: "a", x: 0, y: 0, shape: wrong({ kind: "hexagon" }) }] }, "placement a: the region kind hexagon is not rect, polygon, circle or ellipse"],
    ["an unknown box", { placements: [{ id: "z", x: 0, y: 0 }] }, "placement z: the box is not in the input"],
    ["two placements of a box", { placements: [{ id: "a", x: 0, y: 0 }, { id: "a", x: 9, y: 0 }] }, "placement a: the box has more than one placement"],
    ["a null placement", { placements: [wrong(null)] }, "placement 0: the entry has no string id"],
    ["no list of placements", { placements: wrong({}) }, "placements: the value is not a list"],
    ["no list of moves", { moved: wrong(undefined) }, "moved: the value is not a list"],
    ["a move to NaN", { moved: [{ id: "wall", x: 0, y: Number.NaN }] }, "moved wall: the y value NaN is not a finite number"],
    ["a move of an unknown obstacle", { moved: [{ id: "tree", x: 0, y: 0 }] }, "moved tree: the obstacle is not in the input"],
    ["a size of NaN", { size: { w: 100, h: Number.NaN } }, "size: the h value NaN is not a finite number of 0 or more"],
    ["no size", { size: wrong(null) }, "size: the value is not an object"],
    ["an overflow of an unknown box", { overflow: ["z"] }, "overflow z: the box is not in the input"],
    ["a turn of a box without turnable", { placements: [{ id: "b", x: 0, y: 0, turn: 90 }] }, "placement b: the box is not turnable"],
    ["a move of an obstacle without move", { moved: [{ id: "rock", x: 0, y: 0 }] }, "moved rock: the obstacle has no move"],
    ["another size of a fixed container", { size: { w: 1000, h: 100 } }, "size: the w value 1000 is not the fixed width 100"],
    ["another height of a fixed container", { size: { w: 100, h: 90 } }, "size: the h value 90 is not the fixed height 100"],
    ["no list of overflow", { overflow: wrong("b") }, "overflow: the value is not a list"],
  ])("finds %s", (_name, change, problem) => {
    expect(outputProblems(input(boxes, { obstacles: [wall, rock] }), { ...good, ...change })).toEqual([problem]);
  });

  it("permits each size on a free side and on a container with a shape", () => {
    const size = { w: 70, h: 80 };
    expect(outputProblems(input(boxes, { container: { fixed: "none" } }), output([], { size }))).toEqual([]);
    expect(outputProblems(input(boxes, { container: { fixed: "width", w: 70 } }), output([], { size }))).toEqual([]);
    expect(outputProblems(input(boxes, { container: { fixed: "size", shape: { kind: "circle", cx: 9, cy: 9, r: 9 } } }), output([], { size }))).toEqual([]);
    expect(outputProblems({ schema: "layout-input/1", id: "i", boxes }, output([], { size }))).toEqual([]);
  });

  it("does not throw for an output that is not an object", () => {
    expect(outputProblems(input(boxes), wrong(null))).toEqual(["the output is not an object"]);
  });
});

describe("regionProblems", () => {
  it("gives no problem for a good region of each kind", () => {
    const ring = [[0, 0], [9, 0], [0, 9]] as const;
    for (const region of [
      { kind: "rect", x: 0, y: -4, w: 5, h: 5 },
      { kind: "circle", cx: 1, cy: 1, r: 1 },
      { kind: "ellipse", cx: 1, cy: 1, rx: 1, ry: 2 },
      { kind: "polygon", points: ring },
      { kind: "polygon", points: ring, holes: [ring] },
    ]) {
      expect(regionProblems(region, "it")).toEqual([]);
    }
  });

  it.each<[unknown, string]>([
    [null, "it: the region is not an object"],
    [{}, "it: the region kind undefined is not rect, polygon, circle or ellipse"],
    [{ kind: "rect", x: Number.NaN, y: 0, w: 1, h: 1 }, "it: the x value NaN is not a finite number"],
    [{ kind: "rect", x: 0, y: 0, w: -1, h: 1 }, "it: the w value -1 is not a finite number of 0 or more"],
    [{ kind: "circle", cx: 0, cy: "1", r: 1 }, "it: the cy value 1 is not a finite number"],
    [{ kind: "circle", cx: 0, cy: 0, r: 0 }, "it: the r value 0 is not a finite number over 0"],
    [{ kind: "ellipse", cx: 0, cy: 0, rx: 1, ry: Number.POSITIVE_INFINITY }, "it: the ry value Infinity is not a finite number over 0"],
    [{ kind: "polygon" }, "it: the points are not a ring of 3 or more points with finite numbers"],
    [{ kind: "polygon", points: [[0, 0], [1, 0]] }, "it: the points are not a ring of 3 or more points with finite numbers"],
    [{ kind: "polygon", points: [[0, 0], [1, 0], [0, Number.NaN]] }, "it: the points are not a ring of 3 or more points with finite numbers"],
    [{ kind: "polygon", points: [[0, 0], [1, 0], null] }, "it: the points are not a ring of 3 or more points with finite numbers"],
    [{ kind: "polygon", points: [[0, 0], [1, 0], [0, 1]], holes: {} }, "it: the holes are not a list"],
    [{ kind: "polygon", points: [[0, 0], [1, 0], [0, 1]], holes: [[[0, 0]]] }, "it: hole 0 is not a ring of 3 or more points with finite numbers"],
  ])("finds the problem of %j", (region, problem) => {
    expect(regionProblems(region, "it")).toEqual([problem]);
  });
});
