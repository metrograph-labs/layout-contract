import { describe, expect, it } from "vitest";
import {
  applyPack,
  checkInput,
  countObstacleHits,
  countOutside,
  countOverlaps,
  countPortsOffBorder,
  documentHash,
  grow,
  JOINT_MEASURES,
  packHard,
  portPoint,
  regionHitsRect,
  toLayoutRecord,
  packLinks,
  toPackInput,
  turnBox,
  turnMargin,
  turnPoint,
  turnPort,
  turnRegion,
  type LayoutBox,
  type LayoutInput,
  type PackOutput,
  type Port,
  type Region,
} from "./index.ts";

const input = (boxes: LayoutBox[], extra: Partial<LayoutInput> = {}): LayoutInput => ({
  schema: "layout-input/1",
  id: "t",
  container: { w: 100, h: 100, fixed: "size" },
  boxes,
  ...extra,
});

describe("turn", () => {
  it("swaps the size and moves the top-left corner of the box to its top-right corner", () => {
    const b = turnBox({ id: "a", w: 40, h: 10, ports: [{ id: "p", side: "top", x: 0, y: 0 }] });
    expect([b.w, b.h]).toEqual([10, 40]);
    expect(b.ports).toEqual([{ id: "p", side: "right", x: 10, y: 0 }]);
  });

  it("turns each side one step clockwise and keeps a fixed port on the border", () => {
    let b: LayoutBox = {
      id: "a",
      w: 40,
      h: 10,
      ports: [
        { id: "t", side: "top", x: 5, y: 0 },
        { id: "r", side: "right", x: 40, y: 3 },
        { id: "b", side: "bottom", x: 7, y: 10 },
        { id: "l", side: "left", x: 0, y: 9 },
        { id: "free", side: "left" },
      ],
    };
    for (let i = 0; i < 4; i++) {
      b = turnBox(b);
      expect(countPortsOffBorder([b])).toBe(0);
    }
    expect(b.ports?.map((p) => p.side)).toEqual(["top", "right", "bottom", "left", "left"]);
    expect(b.ports?.[1]).toEqual({ id: "r", side: "right", x: 40, y: 3 });
  });

  it("moves each margin value one side clockwise", () => {
    expect(turnMargin({ top: 1, right: 2, bottom: 3, left: 4 })).toEqual({ top: 4, right: 1, bottom: 2, left: 3 });
    expect(turnMargin(5)).toBe(5);
  });

  it("turns a port with only one value, and keeps a port without a side", () => {
    expect(turnPort({ id: "p", side: "top", x: 5 }, 10)).toEqual({ id: "p", side: "right", y: 5 });
    expect(turnPort({ id: "p", side: "left", y: 3 }, 10)).toEqual({ id: "p", side: "top", x: 7 });
    expect(turnPort({ id: "p" }, 10)).toEqual({ id: "p" });
  });

  it("turns a rectangle shape inside the turned box", () => {
    expect(turnRegion({ kind: "rect", x: 0, y: 0, w: 40, h: 4 }, 10)).toEqual({ kind: "rect", x: 6, y: 0, w: 4, h: 40 });
  });

  it("moves a point (px, py) of a box of height h to (h - py, px)", () => {
    expect(turnPoint(3, 1, 10)).toEqual([9, 3]);
    // The corners of a box of 40 by 10: top-left to top-right, and so on, clockwise.
    expect([turnPoint(0, 0, 10), turnPoint(40, 0, 10), turnPoint(40, 10, 10), turnPoint(0, 10, 10)]).toEqual([[10, 0], [10, 40], [0, 40], [0, 0]]);
  });

  // Each region is in a box of 40 by 10 and has no symmetry, so a wrong value of one field gives another result.
  it.each<[string, Region, Region]>([
    ["a rect", { kind: "rect", x: 30, y: 1, w: 8, h: 4 }, { kind: "rect", x: 5, y: 30, w: 4, h: 8 }],
    ["a circle", { kind: "circle", cx: 30, cy: 4, r: 3 }, { kind: "circle", cx: 6, cy: 30, r: 3 }],
    ["an ellipse", { kind: "ellipse", cx: 15, cy: 4, rx: 12, ry: 3 }, { kind: "ellipse", cx: 6, cy: 15, rx: 3, ry: 12 }],
    [
      "a polygon with a hole",
      { kind: "polygon", points: [[0, 0], [40, 0], [0, 10]], holes: [[[2, 1], [6, 1], [2, 3]]] },
      { kind: "polygon", points: [[10, 0], [10, 40], [0, 0]], holes: [[[9, 2], [9, 6], [7, 2]]] },
    ],
  ])("turns %s inside the turned box", (_name, region, turned) => {
    expect(turnRegion(region, 10)).toEqual(turned);
  });

  it("gives the hard rules the turned shape of a box", () => {
    const shape: Region = { kind: "polygon", points: [[0, 0], [40, 0], [0, 10]] };
    const file = input([{ id: "a", w: 40, h: 10, turnable: true, shape }, { id: "b", w: 4, h: 8 }], { container: { w: 10, h: 40, fixed: "size" } });
    const output = (x: number, y: number): PackOutput => ({ placements: [{ id: "a", x: 0, y: 0, turn: 90 }, { id: "b", x, y }], overflow: [], size: { w: 10, h: 40 }, moved: [] });
    expect(applyPack(file, output(0, 32)).boxes[0]).toMatchObject({ w: 10, h: 40, shape: { kind: "polygon", points: [[10, 0], [10, 40], [0, 0]] } });
    // The turned triangle leaves the bottom left corner free. A mirror image fills that corner and leaves the bottom right corner free.
    expect(packHard(file, output(0, 32))).toMatchObject({ "no-overlap": 0, "in-container": 0 });
    expect(packHard(file, output(6, 32))).toMatchObject({ "no-overlap": 1, "in-container": 0 });
  });
});

describe("rules", () => {
  it("does not count a common edge as an overlap", () => {
    expect(countOverlaps([{ id: "a", w: 10, h: 10, x: 0, y: 0 }, { id: "b", w: 10, h: 10, x: 10, y: 0 }])).toBe(0);
  });

  it("counts the margins in the overlap", () => {
    const boxes: LayoutBox[] = [
      { id: "a", w: 10, h: 10, x: 0, y: 0, margin: 2 },
      { id: "b", w: 10, h: 10, x: 13, y: 0, margin: 2 },
    ];
    expect(countOverlaps(boxes)).toBe(1);
    expect(countOverlaps(boxes.map((b) => ({ ...b, margin: 1.5 })))).toBe(0);
  });

  it("finds an overlap of 0.4 at the default tolerance, but not at 0.5", () => {
    const boxes: LayoutBox[] = [{ id: "a", w: 10, h: 10, x: 0, y: 0 }, { id: "b", w: 10, h: 10, x: 9.6, y: 0 }];
    expect(countOverlaps(boxes)).toBe(1);
    expect(countOverlaps(boxes, 0.5)).toBe(0);
  });

  it("counts only the fixed sides of the container, with the inset", () => {
    const boxes: LayoutBox[] = [{ id: "a", w: 10, h: 10, x: 0, y: 95 }];
    expect(countOutside(input(boxes))).toBe(1);
    expect(countOutside(input(boxes, { container: { w: 100, fixed: "width" } }))).toBe(0);
    expect(countOutside(input([{ id: "a", w: 10, h: 10, x: 0, y: 0 }], { container: { w: 100, h: 100, fixed: "size", inset: 1 } }))).toBe(1);
  });

  it("gives 0 outside without a container", () => {
    const i: LayoutInput = { schema: "layout-input/1", id: "r", boxes: [{ id: "a", w: 10, h: 10, x: -50, y: 0 }] };
    expect(countOutside(i)).toBe(0);
    expect(toPackInput(i).container).toEqual({ fixed: "none" });
  });

  it("finds a box over each kind of obstacle", () => {
    const r = { x: 0, y: 0, w: 10, h: 10 };
    expect(regionHitsRect({ kind: "rect", x: 10, y: 0, w: 5, h: 5 }, r)).toBe(false);
    expect(regionHitsRect({ kind: "rect", x: 9, y: 0, w: 5, h: 5 }, r)).toBe(true);
    expect(regionHitsRect({ kind: "circle", cx: 15, cy: 5, r: 5 }, r)).toBe(false);
    expect(regionHitsRect({ kind: "circle", cx: 14, cy: 5, r: 5 }, r)).toBe(true);
    expect(regionHitsRect({ kind: "circle", cx: 14, cy: 14, r: 5 }, r)).toBe(false);
    expect(regionHitsRect({ kind: "ellipse", cx: 5, cy: 20, rx: 2, ry: 11 }, r)).toBe(true);
    expect(regionHitsRect({ kind: "ellipse", cx: 5, cy: 20, rx: 2, ry: 9 }, r)).toBe(false);
    const tri = { kind: "polygon" as const, points: [[10, 0], [20, 0], [10, 10]] as [number, number][] };
    expect(regionHitsRect(tri, r)).toBe(false);
    expect(regionHitsRect({ ...tri, points: [[5, -5], [15, -5], [5, 5]] }, r)).toBe(true);
    expect(regionHitsRect({ ...tri, points: [[-5, 4], [15, 4], [5, -20]] }, r)).toBe(true);
    expect(regionHitsRect({ ...tri, points: [[5, -5], [15, -5], [15, 5]] }, r)).toBe(false);
    const ring = { kind: "polygon" as const, points: [[-10, -10], [20, -10], [20, 20], [-10, 20]] as [number, number][] };
    expect(regionHitsRect(ring, r)).toBe(true);
    expect(regionHitsRect({ ...ring, holes: [[[-1, -1], [11, -1], [11, 11], [-1, 11]]] }, r)).toBe(false);
    expect(countObstacleHits([{ id: "a", w: 10, h: 10, x: 0, y: 0 }], [{ id: "o", region: { kind: "rect", x: 9.9995, y: 0, w: 5, h: 5 } }])).toBe(0);
  });

  it("counts the margin of a box beside an obstacle", () => {
    const obstacle = { id: "o", region: { kind: "rect" as const, x: 12, y: 0, w: 5, h: 10 } };
    const at = (margin: number | undefined) => [{ id: "a", w: 10, h: 10, x: 0, y: 0, ...(margin === undefined ? {} : { margin }) }];
    // The box ends at x = 10 and the obstacle starts at x = 12: they do not meet without a margin.
    expect(countObstacleHits(at(undefined), [obstacle])).toBe(0);
    expect(countObstacleHits(at(1), [obstacle])).toBe(0);
    // A margin of 2 touches the obstacle, and a margin of 5 reaches into it.
    expect(countObstacleHits(at(2), [obstacle])).toBe(0);
    expect(countObstacleHits(at(5), [obstacle])).toBe(1);
    expect(countObstacleHits([{ id: "a", w: 10, h: 10, x: 0, y: 0, margin: { top: 0, right: 5, bottom: 0, left: 0 } }], [obstacle])).toBe(1);
    // A margin on the side that the obstacle does not face has no effect.
    expect(countObstacleHits([{ id: "a", w: 10, h: 10, x: 0, y: 0, margin: { top: 5, right: 0, bottom: 5, left: 5 } }], [obstacle])).toBe(0);
    // The rule `no-overlap` counts the hit of the margin.
    const packed = input(at(5), { obstacles: [obstacle] });
    expect(packHard(packed, { placements: [{ id: "a", x: 0, y: 0 }], overflow: [], size: { w: 100, h: 100 }, moved: [] })["no-overlap"]).toBe(1);
  });

  it("gives grow a rectangle with each side of the margin", () => {
    expect(grow({ x: 10, y: 10, w: 5, h: 5 }, { top: 1, right: 2, bottom: 3, left: 4 })).toEqual({ x: 6, y: 9, w: 11, h: 9 });
  });
});

describe("locked boxes and bad inputs", () => {
  const out = { overflow: [], size: { w: 100, h: 100 }, moved: [] };

  it("uses RECORD_EPS for the move of a locked box, not the overlap tolerance, on each axis", () => {
    // The x and the y of the box differ, so a read of the wrong axis finds no move.
    const i = input([{ id: "pin", w: 10, h: 10, x: 30, y: 60, locked: true }]);
    const kept = (x: number, y: number): number => packHard(i, { ...out, placements: [{ id: "pin", x, y }] }, 0.1)["locked-kept"];
    expect(kept(30.01, 60)).toBe(1);
    expect(kept(30, 60.01)).toBe(1);
    expect(kept(30.0005, 60)).toBe(0);
    expect(kept(30, 60.0005)).toBe(0);
    expect(kept(30, 60)).toBe(0);
    // The place with the x and the y swapped is a move on both axes.
    expect(kept(60, 30)).toBe(1);
  });

  it("gives one break for a locked box without a placement", () => {
    const i = input([{ id: "pin", w: 10, h: 10, x: 50, y: 50, locked: true }]);
    expect(packHard(i, { ...out, placements: [] })).toEqual({ "no-overlap": 0, "in-container": 0, "locked-kept": 1, complete: 0 });
  });

  it("finds a locked box without a position as a bad input, not as a break", () => {
    const i = input([{ id: "pin", w: 10, h: 10, locked: true }]);
    expect(packHard(i, { ...out, placements: [] })["locked-kept"]).toBe(0);
    expect(checkInput(i)).toEqual(["box pin: a locked box has no position"]);
    expect(checkInput(input([{ id: "a", w: 1, h: 1 }], { edges: [{ id: "e", source: "a", target: "b" }] }))).toEqual([
      "edge e: a box of the edge is not in the input",
    ]);
  });
});

describe("measures and records", () => {
  it("has one joint spec for each id", () => {
    expect(new Set(JOINT_MEASURES.map((m) => m.id)).size).toBe(JOINT_MEASURES.length);
  });

  it("fills the record from the input", () => {
    const r = toLayoutRecord(input([{ id: "a", w: 1, h: 1 }], { set: "s", hash: "h" }), {
      stage: "joint",
      step: "joint",
      strategy: "x",
      options: {},
      corpus: "c",
      seed: 1,
      measures: {},
      hard: {},
      deterministic: true,
      ms: 2,
    });
    expect(r).toMatchObject({ schema: "layout-record/1", input: "t", inputHash: "h", set: "s", nodes: 1, edges: 0, ms: 2 });
  });
});

describe("applyPack", () => {
  it("places, turns, moves obstacles and keeps the input unchanged", () => {
    const before = input(
      [
        { id: "a", w: 40, h: 10, turnable: true },
        { id: "pin", w: 10, h: 10, x: 50, y: 50, locked: true },
        { id: "c", w: 5, h: 5 },
      ],
      { obstacles: [{ id: "o", region: { kind: "circle", cx: 5, cy: 5, r: 5 }, move: { cost: 1 } }] },
    );
    const output = {
      placements: [{ id: "a", x: 0, y: 0, turn: 90 as const }, { id: "pin", x: 50, y: 50 }],
      overflow: [],
      size: { w: 100, h: 100 },
      moved: [{ id: "o", x: 20, y: 0 }],
    };
    const after = applyPack(before, output);
    expect(after.boxes[0]).toMatchObject({ w: 10, h: 40, x: 0, y: 0 });
    expect(after.obstacles?.[0]?.region).toEqual({ kind: "circle", cx: 25, cy: 5, r: 5 });
    expect(before.boxes[0]).toEqual({ id: "a", w: 40, h: 10, turnable: true });
    expect(packHard(before, output)).toEqual({ "no-overlap": 0, "in-container": 0, "locked-kept": 0, complete: 1 });
    expect(packHard(before, { ...output, overflow: ["c"] }).complete).toBe(0);
    expect(packHard(before, { ...output, placements: [{ id: "a", x: 0, y: 0, turn: 90 }] })["locked-kept"]).toBe(1);
    expect(packHard(before, { ...output, moved: [] })["no-overlap"]).toBe(1);
  });

  it("gives the packer input without the edges", () => {
    const i = toPackInput(input([{ id: "a", w: 1, h: 1 }], { gap: 4, edges: [{ id: "e", source: "a", target: "a" }] }));
    expect(i).toEqual({ container: { w: 100, h: 100, fixed: "size" }, items: [{ id: "a", w: 1, h: 1 }], gap: 4 });
    expect("links" in i).toBe(false);
  });

  it("gives the links of the edges, with indexes into the boxes", () => {
    const boxes = ["a", "b", "c", "d"].map((id) => ({ id, w: 1, h: 1 }));
    const edges = [
      { id: "e1", source: "c", target: "a" },
      { id: "e2", source: "a", target: "c" },
      { id: "e3", source: "b", target: "d" },
      { id: "e4", source: "a", target: "b" },
      { id: "self", source: "b", target: "b" },
      { id: "out", source: "a", target: "x" },
    ];
    const file = input(boxes, { edges });
    const links = [{ a: 0, b: 1 }, { a: 0, b: 2, weight: 2 }, { a: 1, b: 3 }];
    expect(packLinks(file)).toEqual(links);
    expect(toPackInput(file, { links: true }).links).toEqual(links);
    expect("links" in toPackInput(file, { links: false })).toBe(false);
    expect(packLinks(input(boxes))).toEqual([]);
    expect(toPackInput(input(boxes), { links: true }).links).toEqual([]);
  });
});

/** An input with ports and no `along`. Its hashes are pinned from version 0.2.14, before `along`. */
const PORTS_INPUT: LayoutInput = {
  schema: "layout-input/1",
  id: "pin/ports",
  container: { w: 200, h: 100, fixed: "size" },
  boxes: [
    { id: "a", w: 40, h: 10, turnable: true, ports: [{ id: "t", side: "top", x: 5, y: 0 }, { id: "r", side: "right" }, { id: "f" }] },
    { id: "b", w: 20, h: 30, ports: [{ id: "l", side: "left", x: 0, y: 9 }] },
  ],
  edges: [{ id: "e", source: "a", target: "b", sourcePort: "r", targetPort: "l" }],
};

describe("Port.along", () => {
  it("keeps the hash of an input without along, before and after a pack with a turn", () => {
    expect(documentHash(PORTS_INPUT)).toBe("77b88b33d2f4093e");
    const packed = applyPack(PORTS_INPUT, { placements: [{ id: "a", x: 0, y: 0, turn: 90 }, { id: "b", x: 50, y: 0 }], overflow: [], size: { w: 200, h: 100 }, moved: [] });
    expect(documentHash(packed)).toBe("1ef5bd4d7937360b");
    expect(checkInput(PORTS_INPUT)).toEqual([]);
  });

  it("gives the point of a port: x and y, or side and along from the top end or the left end", () => {
    const box = { w: 40, h: 10 };
    expect(portPoint(box, { id: "p", side: "top", along: 0.25 })).toEqual({ x: 10, y: 0 });
    expect(portPoint(box, { id: "p", side: "bottom", along: 0.25 })).toEqual({ x: 10, y: 10 });
    expect(portPoint(box, { id: "p", side: "left", along: 0.2 })).toEqual({ x: 0, y: 2 });
    expect(portPoint(box, { id: "p", side: "right", along: 1 })).toEqual({ x: 40, y: 10 });
    expect(portPoint(box, { id: "p", side: "top", x: 5, y: 0 })).toEqual({ x: 5, y: 0 });
    expect(portPoint(box, { id: "p", side: "top" })).toBeUndefined();
    expect(portPoint(box, { id: "p" })).toBeUndefined();
    expect(portPoint(box, { id: "p", x: 5 })).toBeUndefined();
  });

  it("refuses along without a side, outside [0, 1], not finite, or with x or y", () => {
    const one = (port: Port): readonly string[] => checkInput(input([{ id: "a", w: 10, h: 10, ports: [port] }]));
    expect(one({ id: "p", side: "top", along: 0 })).toEqual([]);
    expect(one({ id: "p", side: "left", along: 1 })).toEqual([]);
    expect(one({ id: "p", along: 0.5 })).toEqual(["box a port p: a port with along has no side"]);
    expect(one({ id: "p", side: "top", along: 1.5 })).toEqual(["box a port p: the along value 1.5 is not a finite number from 0 to 1"]);
    expect(one({ id: "p", side: "top", along: -0.1 })).toEqual(["box a port p: the along value -0.1 is not a finite number from 0 to 1"]);
    expect(one({ id: "p", side: "top", along: Number.NaN })).toEqual(["box a port p: the along value NaN is not a finite number from 0 to 1"]);
    expect(one({ id: "p", side: "top", along: Infinity })).toHaveLength(1);
    expect(one({ id: "p", side: "top", along: 0.5, x: 5 })).toEqual(["box a port p: a port with along also has x or y"]);
    expect(one({ id: "p", side: "top", along: 0.5, y: 0 })).toEqual(["box a port p: a port with along also has x or y"]);
  });

  it("turns along on each of the 4 sides, and the turned point is the turned point of the box", () => {
    const box: LayoutBox = {
      id: "a",
      w: 40,
      h: 10,
      ports: (["top", "right", "bottom", "left"] as const).map((side) => ({ id: side, side, along: 0.25 })),
    };
    const turned = turnBox(box);
    expect(turned.ports).toEqual([
      { id: "top", side: "right", along: 0.25 },
      { id: "right", side: "bottom", along: 0.75 },
      { id: "bottom", side: "left", along: 0.25 },
      { id: "left", side: "top", along: 0.75 },
    ]);
    for (const [i, port] of box.ports!.entries()) {
      const p = portPoint(box, port)!;
      expect(portPoint(turned, turned.ports![i]!)).toEqual({ x: box.h - p.y, y: p.x });
    }
    let b = box;
    for (let i = 0; i < 4; i++) b = turnBox(b);
    expect(b.ports).toEqual(box.ports);
    expect(checkInput(input([turned]))).toEqual([]);
  });
});
