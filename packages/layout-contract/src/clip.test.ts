import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { clipPolyline, clipRingToRect, regionArea, regionRectArea, type Point, type Rect, type Region, type Ring } from "./index.ts";

const box: Rect = { x: 0, y: 0, w: 10, h: 10 };
const p = (x: number, y: number): Point => ({ x, y });
const inside = (q: Point, r: Rect, e = 1e-9): boolean => q.x >= r.x - e && q.x <= r.x + r.w + e && q.y >= r.y - e && q.y <= r.y + r.h + e;
const length = (line: readonly Point[]): number => line.slice(1).reduce((sum, q, i) => sum + Math.hypot(q.x - line[i]!.x, q.y - line[i]!.y), 0);

describe("clipPolyline", () => {
  it("keeps a polyline inside the rectangle as one part, with the same corner objects", () => {
    const line = [p(1, 1), p(5, 2), p(9, 9)];
    const parts = clipPolyline(line, box);
    expect(parts).toEqual([line]);
    expect(parts[0]![1]).toBe(line[1]);
  });

  it("cuts a segment that crosses the rectangle at the two borders", () => {
    expect(clipPolyline([p(-5, 5), p(15, 5)], box)).toEqual([[p(0, 5), p(10, 5)]]);
    expect(clipPolyline([p(5, 15), p(5, -5)], box)).toEqual([[p(5, 10), p(5, 0)]]);
  });

  it("gives two parts for a polyline that leaves the rectangle and comes back", () => {
    const parts = clipPolyline([p(2, 2), p(2, 20), p(8, 20), p(8, 2)], box);
    expect(parts).toEqual([
      [p(2, 2), p(2, 10)],
      [p(8, 10), p(8, 2)],
    ]);
  });

  it("gives no part for a polyline outside, or for a touch of a corner", () => {
    expect(clipPolyline([p(20, 20), p(30, 25)], box)).toEqual([]);
    expect(clipPolyline([p(-5, 5), p(5, -5)], box)).toEqual([]);
    expect(clipPolyline([p(-20, 5), p(-10, 5)], box)).toEqual([]);
    expect(clipPolyline([p(5, 20), p(5, 30)], box)).toEqual([]);
  });

  it("keeps a segment on the border, and a single corner inside", () => {
    expect(clipPolyline([p(0, 2), p(0, 8)], box)).toEqual([[p(0, 2), p(0, 8)]]);
    expect(clipPolyline([p(3, 3)], box)).toEqual([[p(3, 3)]]);
    expect(clipPolyline([p(30, 3)], box)).toEqual([]);
    expect(clipPolyline([], box)).toEqual([]);
  });

  it("keeps a segment of length 0 inside, and drops one outside", () => {
    expect(clipPolyline([p(3, 3), p(3, 3), p(4, 4)], box)).toEqual([[p(3, 3), p(3, 3), p(4, 4)]]);
    expect(clipPolyline([p(30, 3), p(30, 3)], box)).toEqual([]);
  });

  // The values are rounded to 1e-6: a point on the paper is never a denormal number.
  const coord = fc.double({ min: -20, max: 30, noNaN: true }).map((value) => Math.round(value * 1e6) / 1e6);
  const polyline = fc.array(fc.record({ x: coord, y: coord }), { minLength: 2, maxLength: 12 });

  it("gives only corners inside the rectangle, and keeps each corner strictly inside", async () => {
    await fc.assert(
      fc.property(polyline, (line) => {
        const parts = clipPolyline(line, box);
        for (const part of parts) {
          expect(part.length).toBeGreaterThanOrEqual(2);
          for (const q of part) expect(inside(q, box)).toBe(true);
        }
        const kept = new Set(parts.flat());
        // A corner on the border can be a touch at one point, which gives no part.
        const strict = (q: Point): boolean => q.x > box.x && q.x < box.x + box.w && q.y > box.y && q.y < box.y + box.h;
        for (const q of line) if (strict(q)) expect(kept.has(q)).toBe(true);
      }),
    );
  });

  it("keeps the length of the polyline inside the rectangle", async () => {
    await fc.assert(
      fc.property(polyline, (line) => {
        // A fine walk of each segment measures the length inside the rectangle.
        let walk = 0;
        const steps = 400;
        for (let i = 1; i < line.length; i++) {
          const a = line[i - 1]!;
          const b = line[i]!;
          for (let k = 0; k < steps; k++) {
            const m = p(a.x + ((k + 0.5) / steps) * (b.x - a.x), a.y + ((k + 0.5) / steps) * (b.y - a.y));
            if (inside(m, box, 0)) walk += Math.hypot(b.x - a.x, b.y - a.y) / steps;
          }
        }
        const clipped = clipPolyline(line, box).reduce((sum, part) => sum + length(part), 0);
        expect(Math.abs(clipped - walk)).toBeLessThanOrEqual(0.01 * length(line) + 1e-9);
      }),
    );
  });
});

describe("clipRingToRect", () => {
  const areaOf = (ring: Ring): number => (ring.length < 3 ? 0 : regionArea({ kind: "polygon", points: ring }));

  it("gives the overlap of a square and the rectangle", () => {
    const square: Ring = [
      [5, 5],
      [15, 5],
      [15, 15],
      [5, 15],
    ];
    expect(areaOf(clipRingToRect(square, box))).toBeCloseTo(25, 9);
  });

  it("keeps a ring inside, and gives an empty ring for a ring outside", () => {
    const inner: Ring = [
      [1, 1],
      [4, 1],
      [4, 4],
    ];
    expect(clipRingToRect(inner, box)).toEqual(inner);
    const outer: Ring = [
      [20, 20],
      [30, 20],
      [30, 30],
    ];
    expect(clipRingToRect(outer, box)).toEqual([]);
  });
});

describe("regionRectArea", () => {
  const ring = (cx: number, cy: number, rx: number, ry: number): Ring => Array.from({ length: 720 }, (_, i) => [cx + rx * Math.cos((i * Math.PI) / 360), cy + ry * Math.sin((i * Math.PI) / 360)] as const);

  it("has the value of a rectangle, a half circle and a polygon with a hole by hand", () => {
    expect(regionRectArea({ kind: "rect", x: 5, y: 6, w: 20, h: 20 }, box)).toBe(20);
    expect(regionRectArea({ kind: "circle", cx: 0, cy: 5, r: 4 }, box)).toBeCloseTo(8 * Math.PI, 9);
    expect(regionRectArea({ kind: "ellipse", cx: 0, cy: 0, rx: 6, ry: 3 }, box)).toBeCloseTo((18 * Math.PI) / 4, 9);
    const holed: Region = { kind: "polygon", points: [[-5, -5], [15, -5], [15, 15], [-5, 15]], holes: [[[8, 8], [12, 8], [12, 12], [8, 12]]] };
    expect(regionRectArea(holed, box)).toBeCloseTo(96, 9);
  });

  it("gives 0 for a touch, for a region outside and for a rectangle with no inside", () => {
    expect(regionRectArea({ kind: "rect", x: 10, y: 0, w: 5, h: 5 }, box)).toBe(0);
    expect(regionRectArea({ kind: "circle", cx: 14, cy: 5, r: 4 }, box)).toBeCloseTo(0, 9);
    // The bounding boxes overlap at the corner, and the circle does not reach it.
    expect(regionRectArea({ kind: "circle", cx: 13, cy: 13, r: 4 }, box)).toBeCloseTo(0, 9);
    expect(regionRectArea({ kind: "circle", cx: 5, cy: 5, r: 4 }, { x: 5, y: 5, w: 0, h: 3 })).toBe(0);
  });

  it("gives the full region in a large rectangle, and the area of a ring with many corners", async () => {
    const number = fc.integer({ min: -15, max: 15 });
    const reach = fc.integer({ min: 1, max: 12 });
    await fc.assert(
      fc.property(number, number, reach, reach, number, number, reach, reach, (cx, cy, rx, ry, x, y, w, h) => {
        const region: Region = { kind: "ellipse", cx, cy, rx, ry };
        expect(regionRectArea(region, { x: -99, y: -99, w: 198, h: 198 })).toBeCloseTo(regionArea(region), 6);
        // The corners of the ring are on the border, so the ring is a small part too small.
        const near = regionRectArea({ kind: "polygon", points: ring(cx, cy, rx, ry) }, { x, y, w, h });
        const exact = regionRectArea(region, { x, y, w, h });
        expect(Math.abs(exact - near)).toBeLessThan(2e-5 * regionArea(region) + 1e-9);
      }),
      { seed: 170, numRuns: 300 },
    );
  });
});
