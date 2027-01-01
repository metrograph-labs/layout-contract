import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { clipRing, pointInRing, pointRegionDistance, regionArea, ringCentroid, ringDistance, signedArea, type Ring } from "./index.ts";

const square: Ring = [
  [0, 0],
  [4, 0],
  [4, 4],
  [0, 4],
];

const areaOf = (ring: Ring): number => regionArea({ kind: "polygon", points: ring });

describe("ringCentroid", () => {
  it("gives the center of a square in each direction of the corners", () => {
    expect(ringCentroid(square)).toEqual({ x: 2, y: 2 });
    expect(ringCentroid([...square].reverse())).toEqual({ x: 2, y: 2 });
  });

  it("gives the centroid of the area, not the mean of the corners", () => {
    // An L of three unit squares: (0,0)-(2,1) and (0,1)-(1,2). The area centroid is (5/6, 5/6).
    const shape: Ring = [
      [0, 0],
      [2, 0],
      [2, 1],
      [1, 1],
      [1, 2],
      [0, 2],
    ];
    const c = ringCentroid(shape);
    expect(c.x).toBeCloseTo(5 / 6, 12);
    expect(c.y).toBeCloseTo(5 / 6, 12);
  });

  it("gives the same centroid after a move of the ring", () => {
    const moved = square.map(([x, y]) => [x + 100, y - 7] as const);
    expect(ringCentroid(moved)).toEqual({ x: 102, y: -5 });
  });

  it("keeps the digits of a small ring far from the origin", () => {
    const tiny: Ring = [
      [1e6, 1e6],
      [1e6 + 0.001, 1e6],
      [1e6 + 0.001, 1e6 + 0.001],
      [1e6, 1e6 + 0.001],
    ];
    const c = ringCentroid(tiny);
    expect(c.x).toBeCloseTo(1e6 + 0.0005, 6);
    expect(c.y).toBeCloseTo(1e6 + 0.0005, 6);
  });

  it("gives the mean of the corners for a ring with the area 0, and refuses an empty ring", () => {
    expect(ringCentroid([[1, 1], [3, 3], [5, 5]])).toEqual({ x: 3, y: 3 });
    expect(ringCentroid([[2, 7]])).toEqual({ x: 2, y: 7 });
    expect(() => ringCentroid([])).toThrow(RangeError);
  });
});

/** Rings with whole corners, so that each area is exact. */
const rings = fc.array(fc.tuple(fc.integer({ min: -50, max: 50 }), fc.integer({ min: -50, max: 50 })), { minLength: 1, maxLength: 8 });

describe("signedArea", () => {
  it("is over 0 from the x axis to the y axis, and below 0 in the other direction", () => {
    expect(signedArea(square)).toBe(16);
    expect(signedArea([...square].reverse())).toBe(-16);
  });

  it("gives 0 for a ring with fewer than 3 corners", () => {
    for (const ring of [[], [[2, 7]], [[2, 7], [5, 1]]] as const) expect(signedArea(ring)).toBeCloseTo(0, 12);
  });

  it("has the size of the area of the region, and does not change with the first corner or with a move", async () => {
    await fc.assert(
      fc.property(rings, fc.nat(7), (ring, from) => {
        const area = signedArea(ring);
        expect(Math.abs(area)).toBe(areaOf(ring));
        const at = from % ring.length;
        expect(signedArea([...ring.slice(at), ...ring.slice(0, at)]) - area).toBe(0);
        expect(signedArea(ring.map(([x, y]) => [x + 1000, y - 30] as const)) - area).toBe(0);
      }),
    );
  });

  it("changes only its sign when the corners go in the other direction", async () => {
    await fc.assert(
      fc.property(rings, (ring) => {
        // The sum of a number and its opposite is 0, also for the areas 0 and -0.
        expect(signedArea([...ring].reverse()) + signedArea(ring)).toBe(0);
      }),
    );
  });

  it("keeps the digits of a small ring far from the origin", () => {
    const side = 2 ** -10;
    const tiny: Ring = [[1e9, 1e9], [1e9 + side, 1e9], [1e9 + side, 1e9 + side], [1e9, 1e9 + side]];
    expect(signedArea(tiny)).toBe(side * side);
  });
});

describe("ringDistance", () => {
  it("gives the distance to the border from each side of it", () => {
    expect(ringDistance({ x: 1, y: 2 }, square)).toBe(1);
    expect(ringDistance({ x: 7, y: 8 }, square)).toBe(5);
    expect(ringDistance({ x: 4, y: 3 }, square)).toBe(0);
    // The last corner connects to the first: the left side of the square is the nearest.
    expect(ringDistance({ x: -2, y: 2 }, square)).toBe(2);
  });

  it("gives the distance to the point for one corner, and Infinity for no corner", () => {
    expect(ringDistance({ x: 3, y: 4 }, [[0, 0]])).toBe(5);
    expect(ringDistance({ x: 3, y: 4 }, [])).toBe(Infinity);
  });

  it("is 0 for each point on the ring, also on the side from the last corner to the first", async () => {
    await fc.assert(
      fc.property(rings, fc.nat(7), fc.integer({ min: 0, max: 16 }), (ring, side, share) => {
        const [ax, ay] = ring[side % ring.length]!;
        const [bx, by] = ring[(side + 1) % ring.length]!;
        // The corners are whole and the share is in 16ths, so the point is exactly on the side.
        const p = { x: ax + ((bx - ax) * share) / 16, y: ay + ((by - ay) * share) / 16 };
        expect(ringDistance(p, ring)).toBeLessThan(1e-12);
      }),
    );
  });

  it("is the distance to the region for a point out of the ring", async () => {
    await fc.assert(
      fc.property(rings, fc.integer({ min: -80, max: 80 }), fc.integer({ min: -80, max: 80 }), (ring, x, y) => {
        const inside = pointInRing(x, y, ring);
        expect(pointRegionDistance({ x, y }, { kind: "polygon", points: ring })).toBe(inside ? 0 : ringDistance({ x, y }, ring));
      }),
    );
  });
});

describe("clipRing", () => {
  it("keeps the left half of a square for x <= 2", () => {
    const half = clipRing(square, 1, 0, 2);
    expect(areaOf(half)).toBe(8);
    expect(ringCentroid(half)).toEqual({ x: 1, y: 2 });
  });

  it("gives the corners of a cut that is not at the middle, in the order of the ring", () => {
    // The line x = 1 crosses the bottom side at 1 of 4 and the top side at 3 of 4 of its way.
    expect(clipRing(square, 1, 0, 1)).toEqual([[0, 0], [1, 0], [1, 4], [0, 4]]);
    // The line x = 3 keeps three quarters, so a wrong cut point moves the new corners.
    expect(clipRing(square, 1, 0, 3)).toEqual([[0, 0], [3, 0], [3, 4], [0, 4]]);
    // The other half-plane of the line x = 1 gives the other part, with the corners in the order of the ring.
    expect(clipRing(square, -1, 0, -1)).toEqual([[1, 0], [4, 0], [4, 4], [1, 4]]);
  });

  it("gives the corners of a diagonal cut that keeps 3 corners and of a cut that keeps 4", () => {
    expect(clipRing(square, 1, 1, 1)).toEqual([[0, 0], [1, 0], [0, 1]]);
    // x + y <= 5 cuts the corner (4, 4) off. The 4 corners that stay keep their place, and the two new corners come after (4, 0) and (4, 4).
    expect(clipRing(square, 1, 1, 5)).toEqual([[0, 0], [4, 0], [4, 1], [1, 4], [0, 4]]);
  });

  it("keeps the corners of a ring that starts outside the half-plane, and a ring in the other direction", () => {
    expect(clipRing([...square].reverse(), 1, 0, 1)).toEqual([[0, 4], [1, 4], [1, 0], [0, 0]]);
    expect(clipRing([...square.slice(2), ...square.slice(0, 2)], 1, 0, 1)).toEqual([[1, 4], [0, 4], [0, 0], [1, 0]]);
  });

  it("keeps the whole ring when it is inside, and gives an empty ring when it is outside", () => {
    expect(clipRing(square, 1, 0, 10)).toEqual(square);
    expect(clipRing(square, 1, 0, -1)).toEqual([]);
  });

  it("cuts a triangle off a square on a diagonal", () => {
    // x + y <= 2 keeps the corner triangle (0,0), (2,0), (0,2) of area 2.
    const corner = clipRing(square, 1, 1, 2);
    expect(areaOf(corner)).toBeCloseTo(2, 12);
    expect(corner).toHaveLength(3);
  });

  it("gives two complementary parts that sum to the area of the ring", () => {
    for (const [a, b, c] of [
      [1, 0.3, 2.2],
      [-0.4, 1, 1.7],
      [2, -3, 0.5],
    ] as const) {
      const inside = clipRing(square, a, b, c);
      const outside = clipRing(square, -a, -b, -c);
      expect(areaOf(inside) + areaOf(outside)).toBeCloseTo(16, 10);
    }
  });

  it("gives a convex part of a convex ring after many cuts, as the cell of a power diagram needs", () => {
    let cell: Ring = square;
    for (const [a, b, c] of [
      [1, 1, 6],
      [-1, 1, 2],
      [1, -1, 2],
      [-1, -1, -1],
    ] as const)
      cell = clipRing(cell, a, b, c);
    // Each turn of the part goes the same way: the sign of each cross product is the same.
    const signs = cell.map((p, i) => {
      const q = cell[(i + 1) % cell.length]!;
      const r = cell[(i + 2) % cell.length]!;
      return Math.sign((q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]));
    });
    expect(new Set(signs.filter((s) => s !== 0)).size).toBe(1);
    expect(areaOf(cell)).toBeGreaterThan(0);
  });
});
