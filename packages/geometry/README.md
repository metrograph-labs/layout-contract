# @mark1russell7/layout-geometry

The plane and space geometry of the layout engines, as plain functions on plain records. A project that needs only a segment or a polyline installs this package, and no strategy space, no text layout and no hash.

The package has one runtime dependency, `@mark1russell7/predicates`. It gives the exact orientation sign of three points. The predicates have no dependency.

[`@mark1russell7/layout-contract`](https://github.com/metrograph-labs/layout-contract/tree/main/packages/layout-contract#readme) exports each name of this package again. Code that uses the contract does not change.

```ts
import { chainPolylines, locateOnPolyline, pointAlongPolyline } from "@mark1russell7/layout-geometry";

const [line] = chainPolylines([
  [{ x: 0, y: 0 }, { x: 10, y: 0 }],
  [{ x: 10, y: 0 }, { x: 10, y: 5 }],
]);
if (line) {
  locateOnPolyline({ x: 9, y: 4 }, line); // the nearest place on the line, with its distance along the line
  pointAlongPolyline(line, 12); // { x: 10, y: 2 }
}
```

## The entries

| Entry | Contents |
|---|---|
| `@mark1russell7/layout-geometry` | Each export of the package. |
| `/plane` | The plane geometry and the paths, with no 3D box and no curve. A page that uses no bundler loads less code with it. |

## The contents

| Part | Exports |
|---|---|
| Points, rects and sides | `Point`, `Rect`, `Region`, `Side`, `Sides`, `Margin`, `marginSides`, `grow`, `boundsOf`, `translate`, `overlapOf`, `rectCenter`, `boxCenterDistance` |
| Segments and polylines | `segmentsCross`, `crossingPoint`, `pointSegmentDistance`, `nearestOnSegment`, `pointPolylineDistance`, `PolylinePlace`, `locateOnPolyline`, `pointAlongPolyline`, `chainPolylines`, `clipPolyline` |
| Rings and regions | `Ring`, `regionArea`, `regionPerimeter`, `pointInRing`, `pointInRings`, `pointRegionDistance`, `clipRing`, `clipRingToRect`, `convexCorners`, `convexOverlap`, `cornersInConvex` |
| Paths | `PathSegment`, `pathOf`, `samplePath`, `pathBounds`, `pathStart`, `pathEnd`, `toSvgPath`, `cubicAt`, `checkPath` |
| Vectors and transforms | `addPoints2`, `subtractPoints2`, `scalePoint2`, `Rotation2`, `Transform2`, `unionRects`, `intersectRects`, `moveRect` and the other functions of `src/plane.ts` |
| Geometry in 3D | `Point3`, `Box3`, `Rotation3`, `Transform3` and their functions. See [`docs/GEOMETRY-3D.md`](https://github.com/metrograph-labs/layout-contract/blob/main/docs/GEOMETRY-3D.md). |
| Curves on a grid | The Hilbert, Moore and Morton curves, from a place on the curve to a cell and back. |

The file [`test/api/public-api.txt`](test/api/public-api.txt) has each export with its signature.

## What stays out

- A strategy, a measure of a layout, a text width and a random number are in `@mark1russell7/layout-contract`.
- A point on the Earth is not a point of this package. A plane point has the unit of its caller.
- The test `src/lean.test.ts` holds the dependencies and the size of a bundle. It fails when the package gets a second dependency.
