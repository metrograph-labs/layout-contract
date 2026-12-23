import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type AttractRule, ghostEdges, ghostLinks } from "./ghost.ts";
import { type LayoutBox, type LayoutInput, packLinks } from "./input.ts";

const box = (id: string, more: Partial<LayoutBox> = {}): LayoutBox => ({ id, w: 10, h: 10, ...more });
const BOXES = [box("a", { group: "g", data: { type: "table" } }), box("b", { group: "g" }), box("c", { group: "g", data: { type: "view" } }), box("d", { group: "h", data: { type: "table" } }), box("e")];

describe("ghostEdges", () => {
  it("joins the boxes of one group, and the pull on a box does not grow with the group", () => {
    const edges = ghostEdges(BOXES, [{ id: "group", same: "group", weight: 2 }]);
    expect(edges).toEqual([
      { a: "a", b: "b", weight: 1, rule: "group" },
      { a: "a", b: "c", weight: 1, rule: "group" },
      { a: "b", b: "c", weight: 1, rule: "group" },
    ]);
  });

  it("reads a key of the data, and does not join boxes without it", () => {
    expect(ghostEdges(BOXES, [{ id: "type", same: "type", weight: 3 }])).toEqual([{ a: "a", b: "d", weight: 3, rule: "type" }]);
    expect(ghostEdges(BOXES, [{ id: "x", same: "constructor", weight: 1 }])).toEqual([]);
    expect(ghostEdges([box("a", { data: { k: 1 } }), box("b", { data: { k: "1" } })], [{ id: "k", same: "k", weight: 1 }])).toEqual([]);
  });

  it("joins each declared pair one time", () => {
    const pairs = [{ a: "e", b: "a" }, { a: "a", b: "e" }, { a: "a", b: "a" }, { a: "a", b: "gone" }];
    expect(ghostEdges(BOXES, [{ id: "uses", pairs, weight: 0.5 }])).toEqual([{ a: "a", b: "e", weight: 0.5, rule: "uses" }]);
  });

  it("refuses two rules with one id, and a weight that is not above 0", () => {
    expect(() => ghostEdges(BOXES, [{ id: "x", same: "group", weight: 1 }, { id: "x", same: "type", weight: 1 }])).toThrow(/same id/);
    for (const weight of [0, -1, Number.NaN, Infinity]) expect(() => ghostEdges(BOXES, [{ id: "x", same: "group", weight }])).toThrow(RangeError);
  });

  it("gives each box of a set of 2 or more the pull of the weight of the rule", () => {
    fc.assert(
      fc.property(fc.array(fc.nat(3), { minLength: 1, maxLength: 12 }), (groups) => {
        const boxes = groups.map((g, i) => box(`b${i}`, { group: `g${g}` }));
        const edges = ghostEdges(boxes, [{ id: "group", same: "group", weight: 4 }]);
        for (const b of boxes) {
          const pull = edges.filter((e) => e.a === b.id || e.b === b.id).reduce((s, e) => s + e.weight, 0);
          expect(pull).toBeCloseTo(boxes.filter((o) => o.group === b.group).length > 1 ? 4 : 0, 9);
        }
      }),
      { seed: 740 },
    );
  });
});

describe("ghostLinks", () => {
  const input: LayoutInput = { schema: "layout-input/1", id: "x", boxes: BOXES, edges: [{ id: "1", source: "b", target: "a" }, { id: "2", source: "e", target: "d" }] };
  const rules: readonly AttractRule[] = [{ id: "group", same: "group", weight: 2 }, { id: "type", same: "type", weight: 3 }];

  it("adds the weights of the rules to the links of the edges", () => {
    expect(ghostLinks(input, rules)).toEqual([{ a: 0, b: 1, weight: 2 }, { a: 0, b: 2, weight: 1 }, { a: 0, b: 3, weight: 3 }, { a: 1, b: 2, weight: 1 }, { a: 3, b: 4 }]);
  });

  it("is the list of the edges without a rule", () => {
    expect(ghostLinks(input, [])).toEqual(packLinks(input));
  });
});
