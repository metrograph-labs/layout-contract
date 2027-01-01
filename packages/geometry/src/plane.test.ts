import { describe, expect, it } from "vitest";
import { mulberry32 } from "@mark1russell7/rigor-generators";
import { rectCenter } from "./geometry.ts";
import { intersectBoxes3, moveBox3, rotatePoint3, rotationAbout, unionBoxes3 } from "./geometry3.ts";
import { intersectRects, inverseRotation2, moveRect, normalizeRotation2, NO_TRANSFORM2, rotatePoint2, rotationBy, transformPoint2, unionRects } from "./plane.ts";

// The laws of the sums, the unions and the transforms are in `packages/layout-contract/src/structure-entry.test.ts`.

describe("the rotations of the plane", () => {
  it("a quarter turn sends the x axis to the y axis", () => {
    const end = rotatePoint2(rotationBy(Math.PI / 2), { x: 1, y: 0 });
    expect(end.x).toBeCloseTo(0, 15);
    expect(end.y).toBeCloseTo(1, 15);
  });

  it("agree with the rotations of space about the z axis", () => {
    const next = mulberry32(7);
    for (let i = 0; i < 200; i += 1) {
      const angle = (next() - 0.5) * 20;
      const point = { x: next() * 100, y: next() * 100 };
      const flat = rotatePoint2(rotationBy(angle), point);
      const space = rotatePoint3(rotationAbout({ x: 0, y: 0, z: 1 }, angle), { ...point, z: 3 });
      expect(Math.hypot(flat.x - space.x, flat.y - space.y)).toBeLessThan(1e-9);
      const back = rotatePoint2(inverseRotation2(rotationBy(angle)), flat);
      expect(Math.hypot(back.x - point.x, back.y - point.y)).toBeLessThan(1e-9);
    }
  });

  it("the transform that moves no point keeps a point", () => {
    expect(transformPoint2(NO_TRANSFORM2, { x: 3, y: 4 })).toEqual({ x: 3, y: 4 });
  });

  it("the length goes back to 1, and a rotation with no length or no number is refused", () => {
    expect(normalizeRotation2({ cos: 3, sin: -4 })).toEqual({ cos: 0.6, sin: -0.8 });
    expect(() => normalizeRotation2({ cos: 0, sin: 0 })).toThrow(RangeError);
    expect(() => normalizeRotation2({ cos: Number.NaN, sin: 0 })).toThrow(RangeError);
    expect(() => rotationBy(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

describe("the unions and the intersections", () => {
  const a = { x: 0, y: 0, w: 4, h: 2 };
  const b = { x: 3, y: 1, w: 5, h: 5 };

  it("give the smallest box of two boxes and the points that they share", () => {
    expect(unionRects(a, b)).toEqual({ x: 0, y: 0, w: 8, h: 6 });
    expect(intersectRects(a, b)).toEqual({ x: 3, y: 1, w: 1, h: 1 });
    expect(unionBoxes3({ ...a, z: 0, d: 1 }, { ...b, z: 5, d: 2 })).toEqual({ x: 0, y: 0, z: 0, w: 8, h: 6, d: 7 });
    expect(intersectBoxes3({ ...a, z: 0, d: 6 }, { ...b, z: 5, d: 2 })).toEqual({ x: 3, y: 1, z: 5, w: 1, h: 1, d: 1 });
  });

  it("two boxes that touch share an edge or a face, and two boxes with a gap share the empty box", () => {
    expect(intersectRects(a, { x: 4, y: 0, w: 1, h: 1 })).toEqual({ x: 4, y: 0, w: 0, h: 1 });
    expect(intersectRects(a, { x: 5, y: 0, w: 1, h: 1 })).toBeUndefined();
    expect(intersectBoxes3({ ...a, z: 0, d: 1 }, { ...a, z: 1, d: 1 })).toEqual({ ...a, z: 1, d: 0 });
    expect(intersectBoxes3({ ...a, z: 0, d: 1 }, { ...a, z: 2, d: 1 })).toBeUndefined();
  });

  it("the empty box is the identity of the union, and nothing is in it", () => {
    expect(unionRects(undefined, a)).toBe(a);
    expect(unionRects(a, undefined)).toBe(a);
    expect(unionRects(undefined, undefined)).toBeUndefined();
    expect(intersectRects(a, undefined)).toBeUndefined();
    expect(intersectBoxes3(undefined, { ...a, z: 0, d: 1 })).toBeUndefined();
    expect(unionBoxes3(undefined, undefined)).toBeUndefined();
  });

  it("a box that is not a number shares no point", () => {
    expect(intersectRects(a, { ...b, x: Number.NaN })).toBeUndefined();
    expect(intersectBoxes3({ ...a, z: 0, d: 1 }, { ...a, z: Number.NaN, d: 1 })).toBeUndefined();
  });

  it("a move keeps the size and moves the center", () => {
    const moved = moveRect(a, { x: 10, y: -1 });
    expect(moved).toEqual({ x: 10, y: -1, w: 4, h: 2 });
    expect(rectCenter(moved)).toEqual({ x: 12, y: 0 });
    expect(moveBox3({ ...a, z: 0, d: 1 }, { x: 1, y: 2, z: 3 })).toEqual({ x: 1, y: 2, z: 3, w: 4, h: 2, d: 1 });
  });
});
