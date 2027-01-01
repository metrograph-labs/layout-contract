import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { clipPolyline, clipRingToRect, regionArea, type Point, type Rect, type Ring } from "./index.ts";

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
