import { describe, expect, it } from "vitest";
import { checkInput, countPortsOffBorder, packHard, RECORD_EPS, type LayoutBox, type LayoutInput, type Port } from "./index.ts";

// One negative case for each field that `checkInput` reads. The case changes one field of a good file.

const BOX = { id: "a", w: 10, h: 10 };
const OTHER = { id: "b", w: 10, h: 10, ports: [{ id: "p", side: "left", x: 0, y: 5 }] };
const GOOD = {
  schema: "layout-input/1",
  id: "t",
  gap: 2,
  container: { w: 100, h: 100, fixed: "size", inset: 1, aspect: 1, aspectWeight: 0 },
  boxes: [
    { ...BOX, x: -5, y: 0, margin: { top: 0, right: 1, bottom: 2, left: 3 }, shape: { kind: "circle", cx: 5, cy: 5, r: 5 }, ports: [{ id: "q" }, { id: "r", side: "top", x: 4 }, { id: "s", side: "top", along: 1 }] },
    { ...OTHER, margin: 2, resize: { maxW: 20 } },
  ],
  edges: [{ id: "e", source: "a", target: "b", sourcePort: "q", targetPort: "p" }, { id: "free", source: "a", target: "a" }],
  obstacles: [{ id: "o", region: { kind: "rect", x: 50, y: 50, w: 5, h: 5 }, move: { cost: 0 } }, { id: "o2", region: { kind: "circle", cx: 5, cy: 5, r: 5 } }],
  pairGaps: [{ a: "a", b: "b", gap: 1 }],
};
const check = (file: unknown): readonly string[] => checkInput(file as LayoutInput);

describe("checkInput on the whole format", () => {
  it("gives no problem for a good file", () => {
    expect(check(GOOD)).toEqual([]);
    expect(check({ boxes: [] })).toEqual([]);
    expect(check({ boxes: [], container: { fixed: "size", shape: { kind: "circle", cx: 5, cy: 5, r: 5 } } })).toEqual([]);
    expect(check({ boxes: [], container: { fixed: "width", w: 5 } })).toEqual([]);
  });

  it.each<[string, unknown, readonly string[]]>([
    ["a file of null", null, ["the input is not an object"]],
    ["a file without boxes", { schema: "layout-input/1", id: "t" }, ["boxes: the value is not a list"]],
    ["a null box", { boxes: [null, BOX] }, ["box 0: the entry has no string id"]],
    ["a box with a number as its id", { boxes: [{ ...BOX, id: 7 }] }, ["box 0: the entry has no string id"]],
    ["a gap of NaN", { ...GOOD, gap: Number.NaN }, ["the input: the gap value NaN is not a finite number of 0 or more"]],
  ])("finds %s", (_name, file, problems) => {
    expect(check(file)).toEqual(problems);
  });

  it.each<[string, object, readonly string[]]>([
    ["a text as the width", { w: "10" }, ["box a: the size is not positive and finite"]],
    ["an x of NaN", { x: Number.NaN, y: 0 }, ["box a: the x value NaN is not a finite number"]],
    ["a text as y", { x: 0, y: "12" }, ["box a: the y value 12 is not a finite number"]],
    ["a locked box at NaN", { x: 0, y: Number.NaN, locked: true }, ["box a: the y value NaN is not a finite number"]],
    ["a margin of NaN", { margin: Number.NaN }, ["box a: the margin value NaN is not a finite number of 0 or more"]],
    ["a margin below 0", { margin: -1 }, ["box a: the margin value -1 is not a finite number of 0 or more"]],
    ["a margin of null", { margin: null }, ["box a: the margin value null is not a finite number of 0 or more"]],
    ["a margin without three sides", { margin: { top: 2 } }, ["right", "bottom", "left"].map((s) => `box a margin: the ${s} value undefined is not a finite number of 0 or more`)],
    ["a shape of an unknown kind", { shape: { kind: "hexagon" } }, ["box a: the region kind hexagon is not rect, polygon, circle or ellipse"]],
    ["a polygon without points", { shape: { kind: "polygon" }, shapeKind: "polygon" }, ["box a: the points are not a ring of 3 or more points with finite numbers"]],
    ["a shape of null", { shape: null, resize: { maxW: 20 } }, ["box a: the region is not an object"]],
    ["ports that are not a list", { ports: {} }, ["box a ports: the value is not a list"]],
    ["a port of null", { ports: [null] }, ["box a port 0: the entry has no string id"]],
    ["a port on an unknown side", { ports: [{ id: "p", side: "middle", x: 0, y: 5 }] }, ["box a port p: the side middle is not top, right, bottom or left"]],
    ["a port at NaN", { ports: [{ id: "p", side: "top", x: Number.NaN, y: 0 }] }, ["box a port p: the x value NaN is not a finite number"]],
  ])("finds a box with %s", (_name, change, problems) => {
    expect(check({ boxes: [{ ...BOX, ...change }] })).toEqual(problems);
  });

  it.each<[string, unknown, readonly string[]]>([
    ["null", null, ["the container: the value is not an object"]],
    ["no fixed value", { w: 100, h: 100 }, ["the container: the fixed value undefined is not size, width, height or none"]],
    ["an unknown fixed value", { w: 100, h: 100, fixed: "both" }, ["the container: the fixed value both is not size, width, height or none"]],
    ["a width of NaN", { w: Number.NaN, h: 100, fixed: "size" }, ["the container: the w value NaN is not a finite number over 0"]],
    ["a fixed size without values", { fixed: "size" }, ["the container: the fixed width has no value", "the container: the fixed height has no value"]],
    ["an inset below 0", { w: 100, h: 100, fixed: "size", inset: -1 }, ["the container: the inset value -1 is not a finite number of 0 or more"]],
    ["an aspect of 0", { fixed: "none", aspect: 0 }, ["the container: the aspect value 0 is not a finite number over 0"]],
    ["a weight below 0", { fixed: "none", aspectWeight: -1 }, ["the container: the aspectWeight value -1 is not a finite number of 0 or more"]],
    ["a bad shape", { fixed: "size", shape: { kind: "circle", cx: 0, cy: 0 } }, ["the container: the r value undefined is not a finite number over 0"]],
  ])("finds a container with %s", (_name, container, problems) => {
    expect(check({ boxes: [BOX], container })).toEqual(problems);
  });

  it.each<[string, object, readonly string[]]>([
    ["edges that are not a list", { edges: "e" }, ["edges: the value is not a list"]],
    ["an edge of null", { edges: [null] }, ["edge 0: the entry has no string id"]],
    ["an edge to an unknown box", { edges: [{ id: "e", source: "a", target: "z" }] }, ["edge e: a box of the edge is not in the input"]],
    ["an edge from an unknown port", { edges: [{ id: "e", source: "a", target: "b", sourcePort: "p" }] }, ["edge e: the port p is not on the box a"]],
    ["an edge to an unknown port", { edges: [{ id: "e", source: "a", target: "b", targetPort: "z" }] }, ["edge e: the port z is not on the box b"]],
    ["obstacles that are not a list", { obstacles: {} }, ["obstacles: the value is not a list"]],
    ["an obstacle without a region", { obstacles: [{ id: "o" }] }, ["obstacle o: the region is not an object"]],
    ["two obstacles with one id", { obstacles: [GOOD.obstacles[1], GOOD.obstacles[1]] }, ["obstacle o2: the id is not unique"]],
    ["a move without a cost", { obstacles: [{ ...GOOD.obstacles[0], move: {} }] }, ["obstacle o move: the cost value undefined is not a finite number of 0 or more"]],
    ["a move that is not an object", { obstacles: [{ ...GOOD.obstacles[0], move: true }] }, ["obstacle o: the move is not an object"]],
  ])("finds %s", (_name, change, problems) => {
    expect(check({ boxes: [BOX, OTHER], ...change })).toEqual(problems);
  });

  it("refuses the file whose margin and container hide the overlap of two boxes", () => {
    const file = { schema: "layout-input/1", id: "t", container: { w: 100, h: 100 }, boxes: [{ ...BOX, margin: { top: 2 } }, { ...BOX, id: "b" }] } as unknown as LayoutInput;
    // The hard rules cannot count this file, so the check of the input stops it.
    expect(packHard(file, { placements: [{ id: "a", x: 0, y: 0 }, { id: "b", x: 5, y: 0 }], overflow: [], size: { w: 100, h: 100 }, moved: [] })["no-overlap"]).toBe(0);
    expect(checkInput(file)).toHaveLength(4);
  });
});

describe("the ids and the sizes of checkInput", () => {
  it("finds a repeated id", () => {
    expect(check({ boxes: [BOX, { ...BOX, w: 5 }, { ...BOX, id: "b" }] })).toEqual(["box a: the id is not unique"]);
  });

  it.each(["w", "h"].flatMap((axis) => [0, -1, Number.NaN, Infinity].map((value) => [axis, value] as const)))("finds a size with %s = %s", (axis, value) => {
    expect(check({ boxes: [{ ...BOX, [axis]: value }] })).toEqual(["box a: the size is not positive and finite"]);
  });
});

describe("countPortsOffBorder", () => {
  const W = 40;
  const H = 10;
  const count = (...ports: Omit<Port, "id">[]): number => countPortsOffBorder([{ id: "a", w: W, h: H, ports: ports.map((p, i) => ({ id: `p${i}`, ...p })) } satisfies LayoutBox]);
  /** A fixed port of each side: `off` is the distance out of the box, and `along` is the place on the side. */
  const SIDE: Record<"top" | "right" | "bottom" | "left", { readonly length: number; readonly at: (off: number, along: number) => { x: number; y: number } }> = {
    top: { length: W, at: (off, along) => ({ x: along, y: -off }) },
    right: { length: H, at: (off, along) => ({ x: W + off, y: along }) },
    bottom: { length: W, at: (off, along) => ({ x: along, y: H + off }) },
    left: { length: H, at: (off, along) => ({ x: -off, y: along }) },
  };

  it.each(["top", "right", "bottom", "left"] as const)("counts a port off the side %s, and past each end of it", (side) => {
    const { length, at } = SIDE[side];
    const one = (off: number, along: number): number => count({ side, ...at(off, along) });
    expect([one(0, 0), one(0, length / 2), one(0, length)]).toEqual([0, 0, 0]);
    expect([one(3, length / 2), one(-3, length / 2)]).toEqual([1, 1]);
    expect([one(0, -3), one(0, length + 3)]).toEqual([1, 1]);
    // The two sides of the tolerance, for each of the four tests.
    const near = RECORD_EPS / 2;
    const far = RECORD_EPS * 2;
    expect([one(near, 5), one(-near, 5), one(0, -near), one(0, length + near)]).toEqual([0, 0, 0, 0]);
    expect([one(far, 5), one(-far, 5), one(0, -far), one(0, length + far)]).toEqual([1, 1, 1, 1]);
  });

  it("counts each port, and skips a port without a side or with one value", () => {
    expect(count({ side: "top", x: 5, y: 5 }, { side: "top", x: 500, y: 0 }, { side: "top", x: 5, y: 0 })).toBe(2);
    expect(count({ x: 5, y: 5 }, { side: "top", x: 500 }, { side: "left", y: 500 }, { side: "top" })).toBe(0);
  });

  it("gives checkInput its problem", () => {
    const box = (x: number, y: number): unknown => ({ boxes: [{ ...BOX, ports: [{ id: "p", side: "top", x, y }] }] });
    expect(check(box(5, 5))).toEqual(["a fixed port is not on the border of its box"]);
    expect(check(box(500, 0))).toEqual(["a fixed port is not on the border of its box"]);
    expect(check(box(5, 0))).toEqual([]);
  });
});
