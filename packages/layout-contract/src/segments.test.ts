import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  boxCenterDistance,
  chainPolylines,
  crossingPoint,
  locateOnPolyline,
  nearestOnSegment,
  nearestShare,
  pointAlongPolyline,
  type Point,
  pointInRing,
  pointInRings,
  pointPolylineDistance,
  pointRegionDistance,
  pointSegmentDistance,
  rectCenter,
  rectPolylineDistance,
  segmentsCross,
  type Region,
  type Ring,
} from "./geometry.ts";

const p = (x: number, y: number) => ({ x, y });

describe("crossingPoint", () => {
  it("gives the point where two segments cross", () => {
    expect(crossingPoint(p(0, 0), p(10, 10), p(0, 10), p(10, 0))).toEqual(p(5, 5));
    expect(crossingPoint(p(0, 0), p(4, 0), p(1, -1), p(1, 3))).toEqual(p(1, 0));
  });

  it("gives nothing for a touch at an end, for collinear segments and for segments apart", () => {
    expect(crossingPoint(p(0, 0), p(5, 5), p(0, 10), p(10, 0))).toBeUndefined();
    expect(crossingPoint(p(0, 0), p(10, 0), p(10, 0), p(10, 10))).toBeUndefined();
    expect(crossingPoint(p(0, 0), p(10, 0), p(5, 0), p(15, 0))).toBeUndefined();
    expect(crossingPoint(p(0, 0), p(1, 1), p(0, 10), p(10, 0))).toBeUndefined();
  });

  it("gives a point at a small scale, as segmentsCross does", () => {
    const s = 1e-100;
    const q = crossingPoint(p(0, 0), p(s, s), p(0, s), p(s, 0));
    expect(q?.x).toBeCloseTo(s / 2, 110);
    expect(q?.y).toBeCloseTo(s / 2, 110);
  });

  it("gives a point exactly when segmentsCross is true, on the 2 segments, on a seeded walk", () => {
    let state = 12345;
    const next = (): number => {
      state = (state * 48271) % 2147483647;
      return (state % 41) - 20;
    };
    let crossed = 0;
    for (let i = 0; i < 2000; i++) {
      const [a, b, c, d] = [p(next(), next()), p(next(), next()), p(next(), next()), p(next(), next())];
      const q = crossingPoint(a, b, c, d);
      expect(q !== undefined).toBe(segmentsCross(a, b, c, d));
      if (q === undefined) continue;
      crossed++;
      expect(pointSegmentDistance(q, a, b)).toBeLessThan(1e-9);
      expect(pointSegmentDistance(q, c, d)).toBeLessThan(1e-9);
    }
    expect(crossed).toBeGreaterThan(100);
  });
});

describe("segmentsCross", () => {
  it("is true when the segments cross inside both of them", () => {
    expect(segmentsCross(p(0, 0), p(10, 10), p(0, 10), p(10, 0))).toBe(true);
  });

  it("is false when the lines cross outside a segment", () => {
    expect(segmentsCross(p(0, 0), p(1, 1), p(0, 10), p(10, 0))).toBe(false);
  });

  it("is false when a segment only touches at an end", () => {
    expect(segmentsCross(p(0, 0), p(5, 5), p(0, 10), p(10, 0))).toBe(false);
    expect(segmentsCross(p(0, 0), p(10, 0), p(10, 0), p(10, 10))).toBe(false);
  });

  it("is false for collinear segments, also when they overlap", () => {
    expect(segmentsCross(p(0, 0), p(10, 0), p(5, 0), p(15, 0))).toBe(false);
  });

  it("has no tolerance: a crossing of a small size counts", () => {
    expect(segmentsCross(p(0, 0), p(1e-9, 1e-9), p(0, 1e-9), p(1e-9, 0))).toBe(true);
  });

  it("finds a crossing at a scale where a product of two turns underflows", () => {
    const s = 1e-100;
    expect(segmentsCross(p(0, 0), p(s, s), p(0, s), p(s, 0))).toBe(true);
  });

  it("is false for a turn of 0 on one side and of either sign on the other", () => {
    expect(segmentsCross(p(0, 0), p(10, 0), p(5, 0), p(5, 10))).toBe(false);
    expect(segmentsCross(p(0, 0), p(10, 0), p(5, -10), p(5, 0))).toBe(false);
  });

  it("is false for a coordinate that is not a number", () => {
    expect(segmentsCross(p(Number.NaN, 0), p(10, 10), p(0, 10), p(10, 0))).toBe(false);
    expect(segmentsCross(p(0, 0), p(10, 10), p(0, 10), p(10, Number.NaN))).toBe(false);
  });

  it("gives the same answer when the segments change places or direction", () => {
    const [a, b, c, d] = [p(0, 0), p(10, 3), p(2, 9), p(7, -4)];
    const answer = segmentsCross(a, b, c, d);
    expect(segmentsCross(c, d, a, b)).toBe(answer);
    expect(segmentsCross(b, a, d, c)).toBe(answer);
  });
});

describe("pointSegmentDistance", () => {
  it("measures to the nearest point inside the segment", () => {
    expect(pointSegmentDistance(p(5, 3), p(0, 0), p(10, 0))).toBe(3);
  });

  it("measures to the nearest end past the segment", () => {
    expect(pointSegmentDistance(p(13, 4), p(0, 0), p(10, 0))).toBe(5);
    expect(pointSegmentDistance(p(-3, -4), p(0, 0), p(10, 0))).toBe(5);
  });

  it("treats a segment of length 0 as a point", () => {
    expect(pointSegmentDistance(p(3, 4), p(0, 0), p(0, 0))).toBe(5);
  });

  it("gives 0 for a point on the segment", () => {
    expect(pointSegmentDistance(p(4, 0), p(0, 0), p(10, 0))).toBe(0);
  });
});

describe("nearestShare", () => {
  it("gives the share of the segment at its nearest point", () => {
    expect(nearestShare(p(5, 3), p(0, 0), p(20, 0))).toBe(0.25);
    expect(nearestShare(p(5, 3), p(20, 0), p(0, 0))).toBe(0.75);
  });

  it("stays from 0 to 1, and gives 0 for a segment of length 0", () => {
    expect(nearestShare(p(-3, 4), p(0, 0), p(10, 0))).toBe(0);
    expect(nearestShare(p(13, 4), p(0, 0), p(10, 0))).toBe(1);
    expect(nearestShare(p(3, 4), p(1, 2), p(1, 2))).toBe(0);
  });

  it("does not change when the picture gets two times larger", async () => {
    const at = fc.record({ x: fc.integer({ min: -1000, max: 1000 }), y: fc.integer({ min: -1000, max: 1000 }) });
    await fc.assert(
      fc.property(at, at, at, (q, a, b) => {
        const twice = ({ x, y }: { x: number; y: number }) => p(2 * x, 2 * y);
        expect(nearestShare(twice(q), twice(a), twice(b))).toBe(nearestShare(q, a, b));
      }),
    );
  });
});

describe("nearestOnSegment", () => {
  it("gives the foot of the point inside the segment", () => {
    expect(nearestOnSegment(p(5, 3), p(0, 0), p(10, 0))).toEqual(p(5, 0));
    expect(nearestOnSegment(p(0, 4), p(0, 0), p(4, 4))).toEqual(p(2, 2));
    // The direction of the segment does not change the foot.
    expect(nearestOnSegment(p(4, -7), p(10, 0), p(0, 0))).toEqual(p(4, 0));
  });

  it("gives the nearest end past the segment", () => {
    expect(nearestOnSegment(p(13, 4), p(0, 0), p(10, 0))).toEqual(p(10, 0));
    expect(nearestOnSegment(p(-3, -4), p(0, 0), p(10, 0))).toEqual(p(0, 0));
  });

  it("gives the first end for a segment of length 0", () => {
    expect(nearestOnSegment(p(3, 4), p(1, 2), p(1, 2))).toEqual(p(1, 2));
    expect(nearestOnSegment(p(1, 2), p(1, 2), p(1, 2))).toEqual(p(1, 2));
  });

  it("gives the point itself for a point on the segment, also at an end", () => {
    expect(nearestOnSegment(p(4, 0), p(0, 0), p(10, 0))).toEqual(p(4, 0));
    expect(nearestOnSegment(p(0, 0), p(0, 0), p(10, 0))).toEqual(p(0, 0));
    expect(nearestOnSegment(p(10, 0), p(0, 0), p(10, 0))).toEqual(p(10, 0));
    expect(nearestOnSegment(p(3, 3), p(1, 1), p(5, 5))).toEqual(p(3, 3));
  });

  it("gives the float a + (b - a) at the end b, the point that pointSegmentDistance measures to", () => {
    // 0.3 + (0.9 - 0.3) rounds to 0.9000000000000001, not to 0.9.
    const [q, a, b] = [p(1.9, 0), p(0.3, 0), p(0.9, 0)];
    const n = nearestOnSegment(q, a, b);
    expect(n).toEqual(p(0.3 + (0.9 - 0.3), 0));
    expect(n.x).not.toBe(b.x);
    expect(Math.hypot(q.x - n.x, q.y - n.y)).toBe(pointSegmentDistance(q, a, b));
  });

  /** This function tells if `q` is on the segment `ab`, within `slack`. It reads the cross product and the dot product, not the function of the test. */
  const onSegment = (q: Point, a: Point, b: Point, slack: number): boolean => {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length === 0) return Math.hypot(q.x - a.x, q.y - a.y) <= slack;
    const off = ((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x)) / length;
    const along = ((b.x - a.x) * (q.x - a.x) + (b.y - a.y) * (q.y - a.y)) / length;
    return Math.abs(off) <= slack && along >= -slack && along <= length + slack;
  };

  // A small grid of whole numbers gives many segments of length 0, ends and points on the segment. The doubles give the rounding.
  const grids: readonly (readonly [string, fc.Arbitrary<number>])[] = [
    ["whole numbers", fc.integer({ min: -4, max: 4 })],
    ["doubles", fc.double({ min: -1e4, max: 1e4, noNaN: true })],
  ];

  it.each(grids)("gives a point of the segment at the distance of pointSegmentDistance, and no sample of the segment is nearer, on %s", async (_name, coordinate) => {
    const point: fc.Arbitrary<Point> = fc.record({ x: coordinate, y: coordinate });
    await fc.assert(
      fc.property(point, point, point, (q, a, b) => {
        const n = nearestOnSegment(q, a, b);
        expect(onSegment(n, a, b, 1e-9)).toBe(true);
        // The two functions have the same float formula, so the distance is the same float, not only a near value.
        const d = Math.hypot(q.x - n.x, q.y - n.y);
        expect(d).toBe(pointSegmentDistance(q, a, b));
        let least = Infinity;
        for (let i = 0; i <= 64; i++) {
          const s = i / 64;
          least = Math.min(least, Math.hypot(q.x - ((1 - s) * a.x + s * b.x), q.y - ((1 - s) * a.y + s * b.y)));
        }
        expect(least).toBeGreaterThanOrEqual(d - 1e-9);
      }),
      { seed: 0x5e9, numRuns: 2000 },
    );
  });
});

describe("pointPolylineDistance", () => {
  // A polyline with a corner: 10 to the right, then 10 down.
  const corner = [p(0, 0), p(10, 0), p(10, 10)];

  it("measures to the nearest part of the polyline", () => {
    expect(pointPolylineDistance(p(5, 3), corner)).toBe(3);
    expect(pointPolylineDistance(p(12, 5), corner)).toBe(2);
    expect(pointPolylineDistance(p(10, 4), corner)).toBe(0);
    // The nearest point is the corner.
    expect(pointPolylineDistance(p(13, -4), corner)).toBe(5);
  });

  it("treats a polyline of one point as that point, and gives Infinity for no point", () => {
    expect(pointPolylineDistance(p(3, 4), [p(0, 0)])).toBe(5);
    expect(pointPolylineDistance(p(3, 4), [])).toBe(Infinity);
  });

  it("is the smallest distance to a segment of the polyline, on a seeded walk", () => {
    let state = 2024;
    const next = (): number => {
      state = (state * 48271) % 2147483647;
      return (state % 41) - 20;
    };
    for (let round = 0; round < 200; round++) {
      const points = Array.from({ length: 2 + (round % 5) }, () => p(next(), next()));
      const q = p(next(), next());
      let best = Infinity;
      for (let i = 1; i < points.length; i++) best = Math.min(best, pointSegmentDistance(q, points[i - 1]!, points[i]!));
      expect(pointPolylineDistance(q, points)).toBe(best);
    }
  });
});

describe("locateOnPolyline", () => {
  // A polyline with a corner: 10 to the right, then 10 down. The y axis points down.
  const corner = [p(0, 0), p(10, 0), p(10, 10)];

  it("gives the nearest point, its length along the polyline, the distance, the segment and the side", () => {
    expect(locateOnPolyline(p(5, 3), corner)).toEqual({ point: p(5, 0), along: 5, distance: 3, segment: 0, side: 1 });
    expect(locateOnPolyline(p(5, -3), corner)).toEqual({ point: p(5, 0), along: 5, distance: 3, segment: 0, side: -1 });
    expect(locateOnPolyline(p(12, 5), corner)).toEqual({ point: p(10, 5), along: 15, distance: 2, segment: 1, side: -1 });
    expect(locateOnPolyline(p(10, 4), corner)).toEqual({ point: p(10, 4), along: 14, distance: 0, segment: 1, side: 0 });
  });

  it("gives the first segment when two segments are at the same distance", () => {
    // The corner is nearest. The two segments that meet at it give the same distance.
    expect(locateOnPolyline(p(13, -4), corner)).toMatchObject({ point: p(10, 0), along: 10, distance: 5, segment: 0 });
  });

  it("treats a polyline of one point as that point, and gives undefined for no point", () => {
    expect(locateOnPolyline(p(3, 4), [p(0, 0)])).toEqual({ point: p(0, 0), along: 0, distance: 5, segment: 0, side: 0 });
    expect(locateOnPolyline(p(3, 4), [])).toBeUndefined();
  });

  it("gives side 0 on a segment of length 0, and counts no length for it", () => {
    expect(locateOnPolyline(p(0, 2), [p(0, 0), p(0, 0), p(4, 0)])).toMatchObject({ point: p(0, 0), along: 0, distance: 2, segment: 0, side: 0 });
    expect(locateOnPolyline(p(3, 2), [p(0, 0), p(0, 0), p(4, 0)])).toEqual({ point: p(3, 0), along: 3, distance: 2, segment: 1, side: 1 });
  });

  it("gives the distance of pointPolylineDistance, and a point that pointAlongPolyline gives back", async () => {
    const coordinate = fc.integer({ min: -50, max: 50 });
    const point = fc.record({ x: coordinate, y: coordinate });
    await fc.assert(
      fc.property(fc.array(point, { minLength: 1, maxLength: 7 }), point, (points, q) => {
        const place = locateOnPolyline(q, points)!;
        expect(place.distance).toBe(pointPolylineDistance(q, points));
        const back = pointAlongPolyline(points, place.along)!;
        expect(Math.hypot(back.x - place.point.x, back.y - place.point.y)).toBeLessThan(1e-9);
      }),
      { seed: 2026, numRuns: 300 },
    );
  });
});

describe("pointAlongPolyline", () => {
  const corner = [p(0, 0), p(10, 0), p(10, 10)];

  it("gives the point at a length along the polyline, moved to side 1 by a positive offset", () => {
    expect(pointAlongPolyline(corner, 5)).toEqual(p(5, 0));
    expect(pointAlongPolyline(corner, 5, 2)).toEqual(p(5, 2));
    expect(pointAlongPolyline(corner, 15, 2)).toEqual(p(8, 5));
    expect(pointAlongPolyline(corner, 15, -2)).toEqual(p(12, 5));
    expect(locateOnPolyline(p(8, 5), corner)?.side).toBe(1);
  });

  it("gives an end point for a length out of the polyline, with the offset of the segment at that end", () => {
    expect(pointAlongPolyline(corner, -3)).toEqual(p(0, 0));
    expect(pointAlongPolyline(corner, 99)).toEqual(p(10, 10));
    expect(pointAlongPolyline(corner, 99, 1)).toEqual(p(9, 10));
  });

  it("skips the segments of length 0, and gives undefined for no point", () => {
    expect(pointAlongPolyline([p(0, 0), p(0, 0), p(4, 0)], 2, 1)).toEqual(p(2, 1));
    expect(pointAlongPolyline([p(1, 1), p(1, 1)], 5, 3)).toEqual(p(1, 1));
    expect(pointAlongPolyline([p(1, 1)], 5)).toEqual(p(1, 1));
    expect(pointAlongPolyline([], 0)).toBeUndefined();
  });
});

describe("chainPolylines", () => {
  const a = p(0, 0);
  const b = p(1, 0);
  const c = p(2, 0);
  const d = p(3, 0);

  it("joins polylines at shared end points, and reverses a polyline when its direction is opposite", () => {
    expect(chainPolylines([[a, b], [c, b], [c, d]])).toEqual([[a, b, c, d]]);
    expect(chainPolylines([[c, d], [a, b], [b, c]])).toEqual([[a, b, c, d]]);
    expect(chainPolylines([[b, c], [b, a]])).toEqual([[a, b, c]]);
  });

  it("keeps polylines with no shared end apart, and drops an empty polyline", () => {
    expect(chainPolylines([[a, b], [], [c, d]])).toEqual([[a, b], [c, d]]);
    expect(chainPolylines([])).toEqual([]);
  });

  it("keeps one branch of a branch point in the chain, and starts a chain for each other branch", () => {
    const up = p(1, -1);
    expect(chainPolylines([[a, b], [b, c], [b, up]])).toEqual([[a, b, c], [b, up]]);
  });

  it("gives back one polyline that a seeded shuffle cut into parts and reversed", async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 2, max: 9 }), fc.integer({ min: 0, max: 2 ** 30 }), (parts, seed) => {
        const line = Array.from({ length: parts + 1 }, (_, i) => p(i, (i * i) % 7));
        let state = seed;
        const next = (): number => {
          state = (state * 48271 + 11) % 2147483647;
          return state;
        };
        const pieces = Array.from({ length: parts }, (_, i) => (next() % 2 === 0 ? [line[i]!, line[i + 1]!] : [line[i + 1]!, line[i]!]));
        for (let i = pieces.length - 1; i > 0; i--) {
          const j = next() % (i + 1);
          [pieces[i], pieces[j]] = [pieces[j]!, pieces[i]!];
        }
        const chains = chainPolylines(pieces);
        expect(chains).toHaveLength(1);
        expect([line, line.toReversed()]).toContainEqual(chains[0]);
      }),
      { seed: 2026, numRuns: 200 },
    );
  });
});

describe("pointInRing and pointInRings", () => {
  const square: Ring = [[0, 0], [10, 0], [10, 10], [0, 10]];
  // An L shape: the square without its top-right quarter.
  const ell: Ring = [[0, 0], [10, 0], [10, 5], [5, 5], [5, 10], [0, 10]];
  const hole: Ring = [[3, 3], [7, 3], [7, 7], [3, 7]];

  it("tells if a point is inside a ring by the even-odd rule", () => {
    expect(pointInRing(5, 5, square)).toBe(true);
    expect(pointInRing(15, 5, square)).toBe(false);
    expect(pointInRing(-1, 5, square)).toBe(false);
    expect(pointInRing(2, 8, ell)).toBe(true);
    expect(pointInRing(8, 8, ell)).toBe(false);
    expect(pointInRing(8, 2, ell)).toBe(true);
  });

  it("counts a point in a hole as out", () => {
    expect(pointInRings(5, 5, [square, hole])).toBe(false);
    expect(pointInRings(1, 1, [square, hole])).toBe(true);
    expect(pointInRings(5, 5, [square])).toBe(pointInRing(5, 5, square));
  });

  it("gives false for a ring with fewer than 3 corners and for no rings", () => {
    expect(pointInRing(0, 0, [])).toBe(false);
    expect(pointInRings(5, 5, [])).toBe(false);
  });
});

describe("rectPolylineDistance", () => {
  const rect = { x: 0, y: 0, w: 10, h: 6 };

  it("gives 0 for a polyline that is inside, touches or goes through the rectangle", () => {
    expect(rectPolylineDistance(rect, [p(2, 2)])).toBe(0);
    expect(rectPolylineDistance(rect, [p(2, 2), p(3, 3)])).toBe(0);
    expect(rectPolylineDistance(rect, [p(-5, 3), p(20, 3)])).toBe(0);
    expect(rectPolylineDistance(rect, [p(-1, 1), p(1, -1)])).toBe(0);
    expect(rectPolylineDistance(rect, [p(-2, 2), p(2, -2)])).toBe(0);
    expect(rectPolylineDistance(rect, [p(-5, 6), p(20, 6)])).toBe(0);
    expect(rectPolylineDistance(rect, [p(-5, -5), p(20, -5), p(-5, 8)])).toBe(0);
  });

  it("gives the distance to an end, to the inside of a segment and to a corner", () => {
    expect(rectPolylineDistance(rect, [p(13, 10)])).toBe(5);
    expect(rectPolylineDistance(rect, [p(30, 3), p(14, 3), p(30, 20)])).toBe(4);
    expect(rectPolylineDistance(rect, [p(-20, -3), p(20, -3)])).toBe(3);
    expect(rectPolylineDistance(rect, [p(10, -4), p(14, 0)])).toBeCloseTo(Math.hypot(2, 2), 12);
  });

  it("gives Infinity for no point, and reads a rectangle with no area", () => {
    expect(rectPolylineDistance(rect, [])).toBe(Infinity);
    expect(rectPolylineDistance({ x: 0, y: 0, w: 0, h: 0 }, [p(-3, 4), p(3, 4)])).toBe(4);
    expect(rectPolylineDistance({ x: 0, y: 0, w: 10, h: 0 }, [p(5, -5), p(5, 5)])).toBe(0);
  });

  it("is the minimum of the distance of the points of the polyline", async () => {
    const at = fc.integer({ min: -40, max: 40 });
    const point = fc.record({ x: at, y: at });
    const size = fc.integer({ min: 0, max: 30 });
    await fc.assert(
      fc.property(fc.record({ x: at, y: at, w: size, h: size }), fc.array(point, { minLength: 1, maxLength: 5 }), (box, points) => {
        // The distance to a convex area is a convex function along a segment, so a ternary search finds its minimum.
        let want = pointRegionDistance(points[0]!, { kind: "rect", ...box });
        for (let i = 1; i < points.length; i++) {
          const a = points[i - 1]!;
          const b = points[i]!;
          const far = (t: number) => pointRegionDistance(p(a.x + t * (b.x - a.x), a.y + t * (b.y - a.y)), { kind: "rect", ...box });
          let lo = 0;
          let hi = 1;
          for (let k = 0; k < 100; k++) {
            const m = (hi - lo) / 3;
            if (far(lo + m) <= far(hi - m)) hi -= m;
            else lo += m;
          }
          want = Math.min(want, far(lo));
        }
        expect(rectPolylineDistance(box, points)).toBeCloseTo(want, 6);
        expect(rectPolylineDistance(box, [...points].reverse())).toBeCloseTo(want, 6);
      }),
    );
  });
});

describe("pointRegionDistance", () => {
  const rect: Region = { kind: "rect", x: 0, y: 0, w: 10, h: 6 };

  it("gives 0 in a rectangle and on its border, and the distance to a side or a corner out of it", () => {
    expect(pointRegionDistance(p(5, 3), rect)).toBe(0);
    expect(pointRegionDistance(p(10, 6), rect)).toBe(0);
    expect(pointRegionDistance(p(5, -2), rect)).toBe(2);
    expect(pointRegionDistance(p(14, 3), rect)).toBe(4);
    expect(pointRegionDistance(p(13, 10), rect)).toBe(5);
    expect(pointRegionDistance(p(-3, -4), rect)).toBe(5);
  });

  it("measures to the border of a circle", () => {
    const circle: Region = { kind: "circle", cx: 10, cy: 10, r: 5 };
    expect(pointRegionDistance(p(10, 10), circle)).toBe(0);
    expect(pointRegionDistance(p(13, 14), circle)).toBe(0);
    expect(pointRegionDistance(p(16, 18), circle)).toBe(5);
  });

  it("measures to an ellipse along the line to its center", () => {
    const ellipse: Region = { kind: "ellipse", cx: 0, cy: 0, rx: 10, ry: 5 };
    expect(pointRegionDistance(p(9, 0), ellipse)).toBe(0);
    expect(pointRegionDistance(p(0, 5), ellipse)).toBe(0);
    // On an axis, the value is the shortest distance.
    expect(pointRegionDistance(p(14, 0), ellipse)).toBeCloseTo(4, 12);
    expect(pointRegionDistance(p(0, -8), ellipse)).toBeCloseTo(3, 12);
    // Off the axes, the value is the distance to a point of the ellipse, so it is not less than the shortest distance.
    const q = p(12, 9);
    const d = pointRegionDistance(q, ellipse);
    let shortest = Infinity;
    for (let i = 0; i < 3600; i++) {
      const t = (i / 3600) * 2 * Math.PI;
      shortest = Math.min(shortest, Math.hypot(q.x - 10 * Math.cos(t), q.y - 5 * Math.sin(t)));
    }
    expect(d).toBeGreaterThanOrEqual(shortest - 1e-6);
    expect(d).toBeLessThan(shortest * 1.2);
  });

  it("treats an ellipse with no height as a segment, and an ellipse with no size as a point", () => {
    expect(pointRegionDistance(p(4, 3), { kind: "ellipse", cx: 0, cy: 0, rx: 10, ry: 0 })).toBe(3);
    expect(pointRegionDistance(p(13, 4), { kind: "ellipse", cx: 0, cy: 0, rx: 10, ry: 0 })).toBe(5);
    expect(pointRegionDistance(p(3, 4), { kind: "ellipse", cx: 0, cy: 0, rx: 0, ry: 0 })).toBe(5);
  });

  it("gives 0 in a polygon, and the distance to the nearest side out of it and in a hole", () => {
    // An L shape: the square without its top-right quarter.
    const ell: Region = { kind: "polygon", points: [[0, 0], [10, 0], [10, 5], [5, 5], [5, 10], [0, 10]] };
    expect(pointRegionDistance(p(2, 8), ell)).toBe(0);
    expect(pointRegionDistance(p(8, 8), ell)).toBe(3);
    expect(pointRegionDistance(p(13, -4), ell)).toBe(5);
    const holed: Region = { kind: "polygon", points: [[0, 0], [10, 0], [10, 10], [0, 10]], holes: [[[3, 3], [7, 3], [7, 7], [3, 7]]] };
    expect(pointRegionDistance(p(1, 1), holed)).toBe(0);
    expect(pointRegionDistance(p(5, 4), holed)).toBe(1);
    expect(pointRegionDistance(p(12, 5), holed)).toBe(2);
  });

  it("gives Infinity for a polygon with no corner", () => {
    expect(pointRegionDistance(p(1, 1), { kind: "polygon", points: [] })).toBe(Infinity);
  });

  it("gives for a rectangle the value of the polygon with the same corners, on a seeded walk", () => {
    let state = 777;
    const next = (): number => {
      state = (state * 48271) % 2147483647;
      return (state % 41) - 20;
    };
    for (let round = 0; round < 300; round++) {
      const x = next();
      const y = next();
      const w = 1 + Math.abs(next());
      const h = 1 + Math.abs(next());
      // A point with a half coordinate is not on a border, where the even-odd rule can give each answer.
      const q = p(next() + 0.5, next() + 0.5);
      const polygon: Region = { kind: "polygon", points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] };
      expect(pointRegionDistance(q, { kind: "rect", x, y, w, h })).toBeCloseTo(pointRegionDistance(q, polygon), 12);
    }
  });
});

describe("rectCenter", () => {
  it("gives the middle of a rectangle, and the corner of a rectangle with no size", () => {
    expect(rectCenter({ x: 2, y: -4, w: 6, h: 10 })).toEqual(p(5, 1));
    expect(rectCenter({ x: 3, y: 7, w: 0, h: 0 })).toEqual(p(3, 7));
  });

  it("is the point that boxCenterDistance measures from", () => {
    const a = { x: 0, y: 0, w: 2, h: 2 };
    const b = { x: 3, y: 4, w: 2, h: 2 };
    const from = rectCenter(a);
    const to = rectCenter(b);
    expect(Math.hypot(to.x - from.x, to.y - from.y)).toBe(boxCenterDistance(a, b));
  });
});

describe("boxCenterDistance", () => {
  it("gives the distance between the centers of two rectangles, in each order", () => {
    const a = { x: 0, y: 0, w: 2, h: 2 };
    const b = { x: 3, y: 4, w: 2, h: 2 };
    expect(boxCenterDistance(a, b)).toBe(5);
    expect(boxCenterDistance(b, a)).toBe(5);
    expect(boxCenterDistance(a, a)).toBe(0);
    // The centers are (1, 1) and (1, 4): a change of size moves the center.
    expect(boxCenterDistance(a, { x: 0, y: 2, w: 2, h: 4 })).toBe(3);
  });
});

describe("segmentsCross with exact signs", () => {
  type P = { readonly x: number; readonly y: number };
  // The float rule of the contract before version 0.9.4.
  const orient = (a: P, b: P, c: P): number => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const opposite = (u: number, v: number): boolean => (u < 0 && v > 0) || (u > 0 && v < 0);
  const floatCross = (a: P, b: P, c: P, d: P): boolean => opposite(orient(c, d, a), orient(c, d, b)) && opposite(orient(a, b, c), orient(a, b, d));

  // The point `a` is a few units of the last place from the line `cd`, on the side of `b`. The float cross product has the wrong sign.
  const c = p(0.1, 0.3);
  const d = p(17.3, 24.9);
  const a = p(8.699999999999953, 12.599999999999932);
  const b = p(-1.299999999999999, 22.6);

  it("gives the correct answer for a point almost on the other segment", () => {
    expect(floatCross(a, b, c, d)).toBe(true);
    expect(segmentsCross(a, b, c, d)).toBe(false);
    expect(segmentsCross(c, d, a, b)).toBe(false);
    expect(crossingPoint(a, b, c, d)).toBeUndefined();
  });

  it("gives the answers of the float rule on whole numbers, where the float rule is exact", () => {
    const grid: P[] = [];
    for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) grid.push(p(x, y));
    let crosses = 0;
    for (const s of grid) for (const e of grid) for (const g of grid) for (const h of grid) {
      const answer = segmentsCross(s, e, g, h);
      if (answer !== floatCross(s, e, g, h)) throw new Error(`The answers differ for ${JSON.stringify([s, e, g, h])}.`);
      if (answer) crosses++;
    }
    expect(crosses).toBeGreaterThan(0);
  });

  it("gives false for a coordinate that is not finite", () => {
    expect(segmentsCross(p(Number.NaN, 0), p(10, 10), p(0, 10), p(10, 0))).toBe(false);
    expect(segmentsCross(p(0, 0), p(Number.POSITIVE_INFINITY, 10), p(0, 10), p(10, 0))).toBe(false);
    expect(crossingPoint(p(0, 0), p(10, 10), p(0, Number.NEGATIVE_INFINITY), p(10, 0))).toBeUndefined();
  });

  it("gives a crossing point on the two segments for an input that is almost collinear", () => {
    // The point `e` is on the other side of `cd`, a few units of the last place from it.
    const e = p(8.699999999999953, 12.599999999999932 - 2 ** -45);
    const q = crossingPoint(e, b, c, d);
    expect(q).toBeDefined();
    expect(q!.x).toBeGreaterThanOrEqual(Math.min(e.x, b.x));
    expect(q!.x).toBeLessThanOrEqual(Math.max(e.x, b.x));
    expect(pointSegmentDistance(q!, c, d)).toBeLessThan(1e-12);
  });
});
