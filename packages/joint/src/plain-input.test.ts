import type { LayoutInput } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import { plainMiss } from "./plain-input.ts";

const plain: LayoutInput = { schema: "layout-input/1", id: "test", gap: 2, container: { fixed: "width", w: 100, inset: 1 }, boxes: [{ id: "a", w: 10, h: 10 }, { id: "b", w: 10, h: 10, x: 20, y: 20, locked: true }] };

describe("plainMiss", () => {
  it("accepts rectangles in a plain container, and empty lists", () => {
    expect(plainMiss(plain)).toBeUndefined();
    expect(plainMiss({ ...plain, obstacles: [], pairGaps: [] })).toBeUndefined();
  });

  it("gives one reason for each kind that it refuses", () => {
    const first = plain.boxes[0]!;
    const inputs: readonly LayoutInput[] = [
      { ...plain, container: { fixed: "none", shape: { kind: "circle", cx: 50, cy: 50, r: 50 } } },
      { ...plain, obstacles: [{ id: "o", region: { kind: "rect", x: 0, y: 0, w: 1, h: 1 } }] },
      { ...plain, pairGaps: [{ a: "a", b: "b", gap: 3 }] },
      { ...plain, boxes: [{ ...first, anchor: { side: "top", at: 0 } }] },
      { ...plain, boxes: [{ ...first, parent: "b" }, plain.boxes[1]!] },
    ];
    expect(inputs.map(plainMiss)).toEqual(["The container has a shape.", "The input has obstacles.", "The input has gaps for some pairs.", "A box has an anchor.", "A box has a parent."]);
  });
});
