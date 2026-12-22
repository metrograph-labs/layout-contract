// The exact count of a circle beside another shape, beside an obstacle and in a polygon or an ellipse container (`docs/SHAPES.md`, "The rule on a circle beside another shape").
import { describe, expect, it } from "vitest";
import {
  boundsOf,
  countObstacleHits,
  countOutside,
  countOverlaps,
  overlapOf,
  placedRect,
  pointInRings,
  pointRegionDistance,
  randomInt,
  shapesOverlap,
  signedRegionDistance,
  stepRandom,
  type LayoutBox,
  type Point,
  type Region,
} from "./index.ts";

const disc = (id: string, cx: number, cy: number, r: number, margin?: LayoutBox["margin"]): LayoutBox => ({ id, w: 2 * r, h: 2 * r, x: cx - r, y: cy - r, shape: { kind: "circle", cx: r, cy: r, r }, ...(margin === undefined ? {} : { margin }) });
/** A box with a region of the board as its shape. The region is relative to the corner of the box. */
const shaped = (id: string, region: Region, margin?: number): LayoutBox => {
  const b = boundsOf(region);
  const shape: Region =
    region.kind === "polygon"
      ? { kind: "polygon", points: region.points.map(([x, y]) => [x - b.x, y - b.y] as const), ...(region.holes === undefined ? {} : { holes: region.holes.map((h) => h.map(([x, y]) => [x - b.x, y - b.y] as const)) }) }
      : region.kind === "rect"
        ? { ...region, x: 0, y: 0 }
        : { ...region, cx: region.cx - b.x, cy: region.cy - b.y };
  return { id, x: b.x, y: b.y, w: b.w, h: b.h, shape, ...(margin === undefined ? {} : { margin }) };
};
const ELL: Region = { kind: "polygon", points: [[0, 0], [60, 0], [60, 20], [20, 20], [20, 60], [0, 60]] };
const RING: Region = { kind: "polygon", points: [[0, 0], [60, 0], [60, 60], [0, 60]], holes: [[[10, 10], [50, 10], [50, 50], [10, 50]]] };

/** The border of a region as many points, and the test that a point is inside it. The oracle uses no code of the rule. */
function borderPoints(region: Region, n: number): Point[] {
  if (region.kind === "ellipse" || region.kind === "circle") {
    const [rx, ry] = region.kind === "circle" ? [region.r, region.r] : [region.rx, region.ry];
    return Array.from({ length: n }, (_, i) => ({ x: region.cx + rx * Math.cos((2 * Math.PI * i) / n), y: region.cy + ry * Math.sin((2 * Math.PI * i) / n) }));
  }
  const rings = region.kind === "rect" ? [[[region.x, region.y], [region.x + region.w, region.y], [region.x + region.w, region.y + region.h], [region.x, region.y + region.h]] as const] : [region.points, ...(region.holes ?? [])];
  return rings.flatMap((ring) => ring.flatMap(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length]!;
    return Array.from({ length: n }, (_, k) => ({ x: ax + ((bx - ax) * k) / n, y: ay + ((by - ay) * k) / n }));
  }));
}
function isInside(region: Region, p: Point): boolean {
  if (region.kind === "polygon") return pointInRings(p.x, p.y, [region.points, ...(region.holes ?? [])]);
  return pointRegionDistance(p, region) === 0;
}
const oracle = (p: Point, region: Region): number => {
  const far = Math.min(...borderPoints(region, 720).map((q) => Math.hypot(q.x - p.x, q.y - p.y)));
  return isInside(region, p) ? -far : far;
};

/** Seeded regions of each kind, in a square of 200. */
function regionOf(r: ReturnType<typeof stepRandom>, kind: number): Region {
  const [x, y, w, h] = [randomInt(r, 0, 120), randomInt(r, 0, 120), randomInt(r, 10, 80), randomInt(r, 10, 80)];
  if (kind === 0) return { kind: "rect", x, y, w, h };
  if (kind === 1) return { kind: "ellipse", cx: x + w / 2, cy: y + h / 2, rx: w / 2, ry: h / 2 };
  if (kind === 2) return { kind: "polygon", points: [[x, y], [x + w, y], [x + w, y + h / 3], [x + w / 3, y + h / 3], [x + w / 3, y + h], [x, y + h]] };
  return { kind: "polygon", points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], holes: [[[x + w / 4, y + h / 4], [x + (3 * w) / 4, y + h / 4], [x + (3 * w) / 4, y + (3 * h) / 4], [x + w / 4, y + (3 * h) / 4]]] };
}

describe("signedRegionDistance", () => {
  it("equal the distance to many points of the border, with a minus sign inside", () => {
    const r = stepRandom(7, "signed-distance");
    for (let i = 0; i < 200; i++) {
      const region = regionOf(r, i % 4);
      const p = { x: randomInt(r, -20, 220) + 0.5, y: randomInt(r, -20, 220) + 0.25 };
      // A gap between two points of the border is under 0.4, so the error of the oracle is small.
      expect(Math.abs(signedRegionDistance(p, region) - oracle(p, region))).toBeLessThan(0.06);
    }
  });

  it("be exact on the axes, at the center and on the border of an ellipse", () => {
    const wide: Region = { kind: "ellipse", cx: 0, cy: 0, rx: 10, ry: 4 };
    const tall: Region = { kind: "ellipse", cx: 0, cy: 0, rx: 4, ry: 10 };
    for (const e of [wide, tall]) expect(signedRegionDistance({ x: 0, y: 0 }, e)).toBe(-4);
    expect(signedRegionDistance({ x: 15, y: 0 }, wide)).toBe(5);
    expect(signedRegionDistance({ x: 0, y: 15 }, tall)).toBe(5);
    expect(signedRegionDistance({ x: 9.9, y: 0 }, wide)).toBeCloseTo(-0.1, 12);
    expect(signedRegionDistance({ x: 6, y: 3.2 }, wide)).toBeCloseTo(0, 12);
  });

  it("not be more than the value of pointRegionDistance out of an ellipse", () => {
    const e: Region = { kind: "ellipse", cx: 0, cy: 0, rx: 40, ry: 5 };
    expect(signedRegionDistance({ x: 30, y: 20 }, e)).toBeLessThan(pointRegionDistance({ x: 30, y: 20 }, e) - 1);
  });

  it("have no inside for a flat region, and no border for an empty polygon", () => {
    expect(signedRegionDistance({ x: 4, y: 3 }, { kind: "ellipse", cx: 0, cy: 0, rx: 10, ry: 0 })).toBe(3);
    expect(signedRegionDistance({ x: 4, y: 0 }, { kind: "rect", x: 0, y: 0, w: 10, h: 0 })).toBe(0);
    expect(signedRegionDistance({ x: 0, y: 0 }, { kind: "polygon", points: [] })).toBe(Infinity);
  });
});

describe("no-overlap of a circle beside another shape", () => {
  it("not count a circle at the corner of a rectangle", () => {
    expect(countOverlaps([disc("a", 0, 0, 10), shaped("r", { kind: "rect", x: 7.2, y: 7.2, w: 20, h: 20 })])).toBe(0);
    expect(countOverlaps([disc("a", 0, 0, 10), shaped("r", { kind: "rect", x: 7, y: 7, w: 20, h: 20 })])).toBe(1);
  });

  it("not count a circle in the notch of a concave polygon or in the hole of a ring", () => {
    expect(countOverlaps([disc("a", 40, 40, 19), shaped("ell", ELL)])).toBe(0);
    expect(countOverlaps([disc("a", 40, 40, 21), shaped("ell", ELL)])).toBe(1);
    expect(countOverlaps([disc("a", 30, 30, 19), shaped("ring", RING)])).toBe(0);
    expect(countOverlaps([disc("a", 30, 30, 21), shaped("ring", RING)])).toBe(1);
  });

  it("count a small circle inside the other shape, and the other shape inside a large circle", () => {
    expect(countOverlaps([disc("a", 10, 10, 2), shaped("ell", ELL)])).toBe(1);
    expect(countOverlaps([disc("a", 30, 30, 200), shaped("ell", ELL)])).toBe(1);
  });

  it("read the margins of the two boxes, and a gap in their place", () => {
    const r = (margin?: number): LayoutBox => shaped("r", { kind: "rect", x: 10, y: -10, w: 20, h: 20 }, margin);
    expect(countOverlaps([disc("a", 0, 0, 7), r()])).toBe(0);
    expect(countOverlaps([disc("a", 0, 0, 7, 2), r(2)])).toBe(1);
    expect(countOverlaps([disc("a", 0, 0, 7, 2), r(2)], undefined, [{ a: "r", b: "a", gap: 3 }])).toBe(0);
    expect(countOverlaps([disc("a", 0, 0, 7), r()], undefined, [{ a: "r", b: "a", gap: 4 }])).toBe(1);
    const oval = (margin?: number): LayoutBox => shaped("o", { kind: "ellipse", cx: 20, cy: 0, rx: 10, ry: 5 }, margin);
    expect(countOverlaps([disc("a", 0, 0, 7), oval(2)])).toBe(0);
    expect(countOverlaps([disc("a", 0, 0, 7), oval(4)])).toBe(1);
  });

  it("equal the oracle for each kind, and count no pair that the bounding boxes put apart", () => {
    const r = stepRandom(11, "circle-beside");
    const seen = { hit: 0, saved: 0 };
    for (let i = 0; i < 1200; i++) {
      const region = regionOf(r, i % 4);
      const a = disc("a", randomInt(r, 0, 200), randomInt(r, 0, 200), randomInt(r, 3, 40));
      const b = shaped("b", region);
      const c = { x: a.x! + a.w / 2, y: a.y! + a.w / 2 };
      const room = oracle(c, region) - a.w / 2;
      const hit = shapesOverlap(a, b);
      expect(shapesOverlap(b, a)).toBe(hit);
      expect(countOverlaps([a, b])).toBe(hit ? 1 : 0);
      const o = overlapOf(placedRect(a)!, placedRect(b)!);
      const boxes = o.x > 0.001 && o.y > 0.001;
      if (hit) expect(boxes).toBe(true);
      if (Math.abs(room) > 0.1) expect(hit).toBe(room < 0);
      if (hit) seen.hit++;
      else if (boxes) seen.saved++;
    }
    // The law has pairs of the two sides: an overlap, and an overlap of the bounding boxes only.
    expect(seen.hit).toBeGreaterThan(50);
    expect(seen.saved).toBeGreaterThan(15);
  });
});

describe("a circle beside an obstacle", () => {
  it("not count a circle at the corner of an obstacle", () => {
    const hole = (at: number) => [{ id: "o", region: { kind: "rect", x: at, y: at, w: 5, h: 5 } as const }];
    expect(countObstacleHits([disc("a", 0, 0, 10)], hole(7.2))).toBe(0);
    expect(countObstacleHits([disc("a", 0, 0, 10)], hole(7))).toBe(1);
    expect(countObstacleHits([disc("a", 0, 0, 10, 1)], hole(7.2))).toBe(1);
    expect(countObstacleHits([shaped("b", { kind: "rect", x: -10, y: -10, w: 20, h: 20 })], hole(7.2))).toBe(1);
  });
});

describe("in-container of a circle in a polygon or an ellipse", () => {
  const outside = (shape: Region, box: LayoutBox, inset?: number): number => countOutside({ schema: "layout-input/1", id: "c", container: { fixed: "size", shape, ...(inset === undefined ? {} : { inset }) }, boxes: [box] });
  const diamond: Region = { kind: "polygon", points: [[50, 0], [100, 50], [50, 100], [0, 50]] };

  it("accept the largest circle of a diamond, and refuse a larger one", () => {
    // The distance from the center to a side is 35.355. The corners of the bounding box of that circle are out of the diamond.
    expect(outside(diamond, disc("a", 50, 50, 35.35))).toBe(0);
    expect(outside(diamond, disc("a", 50, 50, 35.37))).toBe(1);
    expect(outside(diamond, disc("a", 50, 50, 33.35), 2)).toBe(0);
    expect(outside(diamond, disc("a", 50, 50, 33.35, 2.1))).toBe(1);
  });

  it("refuse a circle over a hole and a circle out of the container", () => {
    expect(outside(RING, disc("a", 5, 30, 5))).toBe(0);
    expect(outside(RING, disc("a", 7, 30, 5))).toBe(1);
    expect(outside(RING, disc("a", 30, 30, 5))).toBe(1);
  });

  it("equal the oracle in an ellipse", () => {
    const r = stepRandom(3, "circle-in-ellipse");
    const shape: Region = { kind: "ellipse", cx: 100, cy: 50, rx: 100, ry: 50 };
    let inside = 0;
    for (let i = 0; i < 300; i++) {
      const [cx, cy, radius] = [randomInt(r, 10, 190), randomInt(r, 5, 95), randomInt(r, 2, 30)];
      const room = oracle({ x: cx, y: cy }, shape) + radius;
      if (Math.abs(room) < 0.1) continue;
      expect(outside(shape, disc("a", cx, cy, radius))).toBe(room < 0 ? 0 : 1);
      if (room < 0) inside++;
    }
    expect(inside).toBeGreaterThan(50);
  });
});
