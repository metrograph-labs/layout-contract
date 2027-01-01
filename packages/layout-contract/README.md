# @mark1russell7/layout-contract

The shared contract of two layout engines: [`packing`](https://github.com/metrograph-labs/packing) places boxes, and [`highways`](https://github.com/metrograph-labs/highways) routes the edges between them. Neither engine depends on the other. Both use this contract, so a placement and a routing compose.

The package has seven runtime dependencies. A host gets each one:

| Dependency | Area |
|---|---|
| `@mark1russell7/rigor-generators` | Seeded random numbers (`mulberry32`), seeds from names, SHA-256 and canonical JSON. |
| `@mark1russell7/rigor-statistics` | The bootstraps and the sign tests of the verdicts, the fit of the weights, and the mean, the median and the quantile of the drawing measures. |
| `@mark1russell7/layout-geometry` | The geometry: points, rects, segments, polylines, rings, paths, 3D boxes and curves. A project that needs only geometry installs this package alone. |
| `@mark1russell7/optional` | The typed reads of unknown values. |
| `@mark1russell7/collections` | The priority queue of the grid walk. |
| `@mark1russell7/strategy-space` | The option declarations and the strategy spaces. |
| `@mark1russell7/typeset` | Text segmentation, line breaking and hyphenation. |

## The entries

A page that uses no bundler loads each file that an entry imports, also the files of other packages. So each function that needs a large package has an entry of its own.

| Entry | Contents | Statistics |
|---|---|---|
| `@mark1russell7/layout-contract` | Each export of this package that the other rows do not name. It gives the types of the other entries too, but not those of `/structure`. | Only through `strategy-space` |
| `/records` | The records and the geometry, for a page that draws a layout or checks it. The root has the same exports. | No |
| `/text` | Deprecated: a door to the text layout of `@mark1russell7/typeset/label`. | No |
| `/drawing-measures` | `balanceOf`, `medianGap`, `structureMeasures` and `highlightMeasures`. | Yes |
| `/verdict` | `verdict` and its constants. | Yes |
| `/preference` | `learnWeights`, `nextChoice` and `objectiveAgreement`. | Yes |
| `/grid-walk` | The grid walk inside a polygon. | Through `collections` |
| `/structure` | The points, the vectors, the boxes and the transforms as structures with laws. | No |

- A page takes `/records`, and not the root. The bundle of `/records` is approximately a third of the bundle of the root.
- The test `src/entries.test.ts` holds the packages and the size of each entry. A new entry needs a row in it.

## The contents

| Part | Exports |
|---|---|
| Geometry | `Point`, `Rect`, `Region`, `Side`, `Sides`, `Margin`, `marginSides`, `grow`, `boundsOf`, `regionArea`, `regionPerimeter`, `translate`, `overlapOf`, `segmentsCross`, `crossingPoint`, `pointSegmentDistance`, `nearestShare`, `nearestOnSegment`, `pointPolylineDistance`, `PolylinePlace`, `locateOnPolyline`, `pointAlongPolyline`, `chainPolylines`, `Ring`, `pointInRing`, `pointInRings`, `signedArea`, `ringDistance`, `pointRegionDistance`, `convexCorners`, `convexOverlap`, `cornersInConvex`, `rectCenter`, `boxCenterDistance`, `signedRegionDistance` |
| Geometry in 3D | `Point3`, `Box3`, `Rotation3`, `Transform3`, `ORIGIN3`, `NO_ROTATION3`, `NO_TRANSFORM3`, `addPoints3`, `subtractPoints3`, `scalePoint3`, `dot3`, `cross3`, `length3`, `distance3`, `rotationAbout`, `rotatePoint3`, `composeRotations3`, `inverseRotation3`, `normalizeRotation3`, `transformPoint3`, `composeTransforms3`, `inverseTransform3`, `transformMatrix4`, `box3Center`, `box3Volume`, `box3Corners`, `boundsOf3`, `transformedBounds3`, `overlapOf3`, `moveBox3`, `unionBoxes3`, `intersectBoxes3` |
| Transforms and boxes of the plane | `Rotation2`, `Transform2`, `ORIGIN2`, `NO_ROTATION2`, `NO_TRANSFORM2`, `addPoints2`, `subtractPoints2`, `scalePoint2`, `rotationBy`, `rotatePoint2`, `composeRotations2`, `inverseRotation2`, `normalizeRotation2`, `transformPoint2`, `composeTransforms2`, `inverseTransform2`, `moveRect`, `unionRects`, `intersectRects` |
| The geometry types, in the entry `/structure` | `TYPES`, `PLANE`, `SPACE`, `Geometry`, `Vector2`, `Vector3`, `INTEGER_PRODUCT`, `GRID_STEP`, `GRID_LIMIT`, `SAMPLE_LIMIT`, `ROTATION_EPS` |
| The shape kinds | `ShapeKind`, `SHAPE_KINDS`, `SHAPE_KIND_IDS`, `ShapeKindSpec`, `ShapeGeometry`, `DEFAULT_SHAPES`, `ShapeSupport`, `ShapeBound`, `RuleLevel`, `ShapeLevel`, `ShapeCheck`, `isShapeKind`, `shapeKindOf`, `shapeKindsOf`, `itemShapeOf`, `shapeKindProblem`, `shapesOf`, `ruleLevel`, `shapeLevel`, `shapeSupportProblems`, `boxArea`, `checkShapes` |
| The input `layout-input/1` | `LayoutInput`, `LayoutBox` (`Item` for the packer), `Port`, `portPoint`, `LayoutEdge`, `LayoutContainer`, `Obstacle`, `LayoutCell`, `LayoutGenerator`, `PairGap`, `canonicalInput` |
| The packer | `PackInput`, `PackLink`, `toPackInput`, `packLinks`, `Placement`, `PackOutput`, `StageTrace`, `applyPack` |
| The record `layout-record/1` | `LayoutRecord`, `Stage`, `Supports`, `RunFacts`, `RunEnv`, `toLayoutRecord`, `checkLayoutRecord`, `parseLayoutRecord` |
| The strategies | `StrategyInfo` |
| The measures | `MeasureSpec`, `Direction`, `JointMeasureId`, `JOINT_MEASURES`, `JOINT_MOVED_MIN`, `Verdict`, `compareMeasure`, `minEffectOf` |
| The balance and stability measures | `balanceOf` (in `/drawing-measures`), `Balance`, `nearestGaps`, `procrustesOf`, `ProcrustesOptions`, `perChange`, `balanceMeasures`, `balanceMeasureSpecs`, `BALANCE_MEASURE_SUFFIXES`, `BalanceMeasureSuffix`, `BALANCE_SIDE_DEPTH`, `PlacedBox` |
| The cell measures | `cellsOf`, `Cells`, `CellItem`, `cellMeasures`, `cellMeasureSpecs`, `cellMeasureEntries`, `CELL_MEASURE_SUFFIXES`, `CellMeasureSuffix`, `CELL_SOURCE`, `SQUARE_COMPACTNESS` |
| The paths | `PathSegment`, `PathMove`, `PathLine`, `PathCubic`, `PathArc`, `PathTangent`, `PATH_KINDS`, `pathOf`, `samplePath`, `pathBounds`, `pathStart`, `pathEnd`, `toSvgPath`, `cubicAt`, `checkPath` |
| The grid walk inside a polygon, in the entry `/grid-walk` | `CellGrid`, `GridPoint`, `PolygonGridOptions`, `polygonGrid`, `cellCenter`, `cellNear`, `GridSearch`, `searchGrid`, `walkCells`, `inSight`, `straightenWalk`, `polylineLength` |
| The picture `layout-picture/1` | `LayoutPicture`, `PictureBox`, `PictureRoute`, `PictureLabel`, `LabelAlign`, `LABEL_ALIGNS`, `PICTURE_SCHEMA`, `pictureOf`, `PictureParts`, `PictureRouteSource`, `checkPicture`, `parsePicture`, `pictureBounds` |
| The boxes in boxes | `BoxNode`, `boxTree`, `topBoxes`, `siblingEdges`, `flattenInput`, `FlattenOptions`, `FLATTEN_SIDES`, `flatPortId` |
| The text measures | `textMeasures`, `TEXT_MEASURES`, `TextMeasureId`, `MeasuredText` |
| Text layout, in the deprecated subpath `/text` | A door to `@mark1russell7/typeset/label` for one MINOR version. `docs/TEXT.md` gives the new address of each export |
| The edges step | `edgeStep`, `EdgeShape`, `EdgeStepParams`, `EDGE_DENSITY`, `EDGE_STEP_VERSION` |
| The random numbers | `mulberry32`, `fnv1a32`, `stepRandom`, `randomInt` |
| The hashes | `sha256Hex`, `canonicalJson`, `documentHash`, `outputHash`, `HashOptions` |
| The promotion guards | `outputGroups`, `OutputGroup`, `exercised`, `ExerciseEvidence` |
| The portfolio | `portfolio`, `Portfolio`, `PortfolioKey`, `PortfolioLevel`, `PortfolioOptions`, `PortfolioPick`, `PortfolioTrace`, `Member`, `MemberTrace`, `MemberStatus`, `pickMoves` |
| The pick rule | `selectBest`, `SelectCandidate`, `SelectLevel`, `Selection`, `PickSpec` |
| The corpus checks | `ClaimBreak`, `checkDeclared`, `declaredCounts`, `declaredClaimOf`, `DeclaredClaim`, `Declares`, `corpusHashOf`, `CorpusEntry` |
| The families | `familyOf`, `FamilyBy`, `FamilyCell`, `FAMILY_ANY_KIND` |
| The verdict, in the entry `/verdict` | `verdict`, `VerdictOptions`, `VerdictResult`, `VerdictRecord`, `VerdictSide`, `VerdictInterval`, `FamilyVerdict`, `VerdictPermutation`, `VerdictSignTest`, `VerdictLabel`, `VerdictScope`, `VerdictBreadth`, `VERDICT_EXACT_MAX`, `VERDICT_EXACT_CAP`, `VERDICT_RUNS`, `VERDICT_DRAWS`, `VERDICT_SEED` |
| The split files | `checkSplit`, `splitFolds`, `leaveOneSeedOut`, `splitFileName`, `SPLIT_SCHEMA`, `CorpusSplit`, `SplitFold`, `SplitCorpus` |
| The strategy space | `StrategySpace`, `SpaceStage`, `StageOption`, `OptionSupports`, `ShapeFilter`, `SpaceParam`, `ParamWhen`, `MemberRule`, `SpaceConstraint`, `OptionRef`, `StrategyConfig`, `StageChoice`, `ParamKind`, `ParamValue`, `STRATEGY_SPACE_SCHEMA` |
| The space functions | `checkSpace`, `checkConfig`, `canonicalConfig`, `configId`, `spaceSize`, `spaceShapeKinds`, `paramLevels`, `enumerateSpace`, `productSpace`, `joinConfigs`, `splitConfig`, `SpaceSize`, `SpaceSizeOptions`, `EnumerateOptions`, `GridOptions`, `SampleOptions` |
| The option declarations | `OptionSchema`, `OptionDeclaration`, `AnyOption`, `NumberOption`, `BooleanOption`, `EnumOption`, `ValueOption`, `ListItem`, `NoDefault`, `DeclaredStrategy`, `listOptions`, `optionDefaults`, `checkOptions`, `clampOptions`, `sweepValues`, `sweepOf`, `sweepGrid`, `checkSchema` |
| The strategy catalog | `StrategyCatalog`, `StrategyCatalogSource`, `CatalogEntry`, `ParamRoute`, `StrategyMember`, `CatalogLimit`, `OutputRow`, `OutputEvidence`, `OutputGridClass`, `OutputGridCounts`, `StrategyCatalogSchema`, `STRATEGY_CATALOG_SCHEMA`, `STRATEGY_CATALOG_SCHEMAS`, `OUTPUT_GRID_PROPERTIES`, `OUTPUT_NEAR_WHOLE`, `OUTPUT_CLASS_MIN_INPUTS`, `NODE_POSITIONS_DIMENSION`, `outputGridClass`, `parseStrategyCatalog`, `writeStrategyCatalog`, `checkCatalog`, `catalogDefaults`, `catalogOptions`, `catalogChoices`, `catalogKey`, `decodeOptionValue`, `encodeOptionValue` |
| The turn | `turnBox`, `turnPort`, `turnMargin`, `turnRegion`, `turnResize`, `turnSide`, `turnPoint` |
| The resize | `Resize`, `SizeBounds`, `sizeBoundsOf`, `sizeFits`, `resizeBox`, `resizeProblems`, `shapeFits`, `countResizeBreaks` |
| The side anchor | `BoxAnchor`, `anchorPoint`, `countAnchorBreaks`, `anchorProblems` |
| The reasons of an output | `PackFallback`, `PackFallbackReason`, `OverflowItem`, `OverflowReason` |
| The tolerances | `EPS`, `EPS_STEPS`, `RECORD_EPS`, `RECORD_SCALE`, `Tolerance`, `DEFAULT_TOLERANCE` |
| The hard rules | `HARD_RULE_VERSION`, `shapesOverlap`, `circleOverlaps`, `circlesOutside`, `placedCircle`, `PlacedCircle`, `placedConvex`, `segmentThroughShape`, `countLinksThroughShapes`, `ShapeLink`, `countOverlaps`, `countObstacleHits`, `regionHitsRect`, `rectInRegion`, `roomInRegion`, `countOutside`, `ContainerTest`, `countPortsOffBorder`, `packHard`, `PackHard`, `PACK_HARD_RULES`, `countResizeBreaks`, `placedRect`, `checkInput`, `outputProblems`, `regionProblems` |

## The rules

- **The turn.** A turn is 90 degrees clockwise, with the y axis down. A point (`px`, `py`) of a box of height `h` goes to (`h - py`, `px`). Each side moves one step clockwise. The router gets the turned box and ports, and does not read `turn`.
- **The resize.** A box with `resize` can get another size from the packer, in its bounds. A bound that the resize does not set is the size of the box. The placement gives the size after the turn in `w` and `h`, and `applyPack` gives the box that size. A port with `x` or `y` moves with the scale, and a port with `along` keeps its place. Only a `rect` box without a shape can have a resize (`checkInput`).
- **The shape of a placement.** A box with `resize.reshape` can get a shape from the packer, for example the polygon cell of a Voronoi treemap. `Placement.shape` is relative to the origin of the placed box, as `LayoutBox.shape`, and stays inside its size. `applyPack` gives the box that shape.
- **The rule `size-kept`.** It counts each placement with a size outside the bounds of its box, or with a shape that does not fit (`shapeFits`). `packHard` gives it only for an input with a resize, an output with a size, or a turn of a box without `turnable`. Thus the counts of the other inputs do not change.
- **The side anchor.** A box with `anchor` touches one side of the container: `{ side, at }` or `{ side, offset }`. `at` is a share of the free length of the side, from 0 to 1. `offset` is a distance from the start of the side. `anchorPoint` gives the position for a container size.
- **The rule `anchor-kept`.** It counts each box with an anchor that has no placement, or that is not at its point. It reads the final size of the output, so an anchor on a free side moves with that side. `packHard` gives it only for an input with an anchor. Thus the counts of the other inputs do not change.
- **The fallback.** `PackOutput.fallback` tells that a strategy gave the layout of its member. It names the chosen strategy, the strategy that gave the layout, and the reason: `cap`, `start`, `no-layout` or `hard-breaks`.
- **The reasons of the overflow.** `PackOutput.overflowReasons` gives one reason for each item of `overflow`. `too-large` tells that the item does not fit in the empty container. `no-place` tells that the packer found no free place for it.
- **The margin.** A margin is a ring around a box. No other box and no route enters it. A route from a port of the box crosses the ring at a right angle.
- **The gap.** The gap is the free space between two boxes with their margins. Routes use it. Two boxes are `mA + gap + mB` apart.
- **The pair gaps.** `pairGaps` gives a minimum distance to some pairs of boxes: `{ a, b, gap, lanes? }`. For its pair, the `gap` of an entry replaces `mA + gap + mB`.
  - The order of `a` and `b` has no meaning. A pair without an entry keeps its margins and the global `gap`.
  - `lanes` is the count of the channels that the gap has space for. It is information only.
  - `checkInput` refuses an unknown box, a pair of one box, a repeated pair in either order, a negative or infinite `gap` and bad `lanes`.
  - `canonicalInput` puts `a` before `b` in each pair and sorts the list. `documentHash` uses this form, so an input without `pairGaps` keeps its hash.
  - The hard rule `no-overlap` reads `pairGaps`. For a pair of the list, in either order, the `gap` replaces the two margins. The pair breaks the rule only when the boxes are nearer than the gap.
  - The pairs that are not in the list keep their margins. Without `pairGaps`, the verdicts and the hashes of the records do not change.
- **The ports.** A port can have a side. Without a side, the router picks the side. A fixed port has `x` and `y` on the border of the box, relative to its top-left corner.
  - A port with `side` and `along` is fixed at a fraction of its side. `along` is a number from 0 to 1, from the start of the side.
  - The start of `left` and `right` is the top end. The start of `top` and `bottom` is the left end. `countPortsOffBorder` uses the same start for `x` and `y`.
  - `checkInput` refuses `along` without a side, a value that is not a finite number from 0 to 1, and `along` with `x` or `y`.
  - `portPoint(box, port)` gives the point of a port, relative to the top-left corner of the box. A port without a fixed point gives `undefined`, because the router picks the point.
  - A turn changes `along` of `left` and `right` to `1 - along`, because the start of the side moves to its other end. `along` of `top` and `bottom` stays.
  - An input without `along` keeps its hash.
- **The shapes in `no-overlap`.** Two circles count by the distance of their centers. A convex polygon without a margin, beside a rectangle or another convex polygon, counts by the separating axis theorem. Each other pair counts by its bounding boxes.
- **The hard rules of a pack.** `no-overlap` counts the pairs of boxes and the pairs of a box and an obstacle. A pair of `pairGaps` uses its gap in place of the margins. A locked box without a placement, or with a move of more than `RECORD_EPS`, breaks `locked-kept`. `checkInput` refuses a locked box without a position. Another box without a placement and not in `overflow` breaks `complete`.
- **The check of an input.** `checkInput(input)` gives the problems of the whole file, and an empty list tells that the file is good. It does not throw, also for a value of a wrong type.
  - Each number is finite and in its range: the positions, the sizes, the margins, the inset, the gap, the ports and the regions.
  - `fixed` of a container is one of its four values, and each fixed side has a value or a shape.
  - A port has one of the four sides, and each port that an edge names is on its box. The id of each box and of each obstacle is unique.
  - The hard rules read a good input. An engine thus starts `checkInput` before it packs a file from another program.
- **The check of an output.** `outputProblems(input, output)` gives the problems of the values of an output, as `checkInput` does for an input. It does not throw.
  - Each `x`, `y`, `w` and `h` is a finite number. The turn is 0 or 90, and a shape is a region (`regionProblems`). Each id is in the input.
  - `packHard` does not place a box at a bad value, for example at an `x` of NaN. That box breaks `complete`, and a locked box breaks `locked-kept`. Thus a bad value cannot hide the overlap of two other boxes.
  - `packHard` counts against the input. A fixed side of the container and the place of an obstacle without `move` come from the input. A turn of a box without `turnable` breaks `size-kept`.
- **The container rule.** `in-container` counts each box that goes out of the container made smaller by `inset`. The box counts with its margin. A circle in a circle container counts by distance, also when the size is free. A circle in a polygon or an ellipse container counts by its distance to the border. A convex polygon without a margin in a convex container counts by its corners.
- **The exact container.** Since 0.4.0, a box of a shaped container with the size `fixed` must stay inside the shape. A cut corner, a notch and a hole count. A container with a free side keeps the bounding test. Give `{ exactContainer: false }` to `packHard` or `countOutside` for the bounding test on each shape.
- **The version of the rules.** `HARD_RULE_VERSION` is 5. A record states the version in `hardRule`, and `hardRuleOf` gives 1 for a record without the field. On version 1, a count on a circle is an upper bound. Before version 3, a count on a convex polygon is an upper bound. Before version 4, a count of 0 on an output with a problem of `outputProblems` proves nothing. Before version 5, a count on a circle beside another shape is an upper bound.
- **The shape kinds.** An item is a `rect`, a `polygon`, a `circle` or a `free` shape. Each measure and rule declares its kinds. `checkShapes` refuses the other kinds. `docs/SHAPES.md` tells the rules.
  - `regionArea(region)` gives the exact area of a region. `boxArea(box)` gives the exact area of a box, or `undefined` for a `free` box. A box with an ellipse shape is `free`.
  - `ShapeSupport.safe` lists the kinds with a safe count: an upper bound that does not miss a break. `ruleLevel(rule, kind)` gives `exact`, `safe` or `none`.
  - `no-overlap` and `in-container` are exact on `rect` and `circle`, and safe on `polygon` and `free`. `checkShapes` accepts a safe kind only with `{ level: "safe" }`.
  - `MeasureSpec.bound` lists the kinds where the value of a measure is a bound of the true value, with its side `upper` or `lower`.
  - `shapeLevel(use, kind)` gives `exact`, `safe`, `bound` or `none`. `checkShapes` accepts a bound kind only with `{ level: "bound" }`. The level `safe` refuses it.
  - A bound value proves only one side of a compare. `docs/SHAPES.md` tells what it proves for each `direction`.
  - `shapeSupportProblems(uses)` refuses a kind in two of the lists `shapes`, `safe` and `bound.shapes`.
  - `MemberRule.view: "bounds"` gives the members of a meta option the bounding box of each item. A shape filter then checks the members with `rect`.
  - A sample with a shape filter skips a meta option without a member list. It throws a `RangeError` only when the space has no config for the kinds.
- **The corpus dimensions.** `CorpusDimension.precision` is the count of decimal places of a numeric value of a family. The registry rounds the value and the default to it before the `invalidates` compare. `docs/CORPUS.md` tells the rules.
- **The output hash.** `outputHash` gives the first 16 hex characters of the SHA-256 of the canonical JSON of an output. Each number goes to the grid of `RECORD_EPS` first.
- **The corpus checks.** `checkDeclared` and `checkSplit` give a list of `ClaimBreak`. An empty list tells that each claim is true. `corpusHashOf` gives the corpus hash of `packing`.
- **The verdict.** `verdict` compares two strategies on one measure, with the family as the unit. A verdict counts only when it holds for the mean of the family means and for the mean of the inputs.
- **The record.** A run writes one `layout-record/1` line of JSON Lines. The formats of the engines tell the fields. These rules are new in 0.3.0:
  - `deterministic` is `true` when two runs with the same seed give the same output. A skipped record has `null`, because no run made a claim.
  - A record without `skipped` has a boolean `deterministic`, or `null` when it has `oneRun: true` and the pair had no second run. `checkLayoutRecord` refuses `null` on each other record.
  - An old skipped record has `deterministic: true`. `checkLayoutRecord` accepts it, and `parseLayoutRecord` gives `null` in its place.
  - `env` gives the computer of the run: `node`, `os`, `arch`, `runner`, `cpu` and `cpus`. A timing record also gives `mode`, and it can give `context`.
  - `env.mode` is the mode of the timing, for example `process` or `fresh` of `paired-time/1`. `env.context` is `ci` or `local`, with the Node flags.
  - `allocBytes` is the bytes that one more pass allocates. Only a run that asks for the memory writes it.
  - `baseline` has the times of another commit on the same pair: `commit`, `ms`, `msRuns`, `ratio` and `sameOutput`. Read `ratio` only when `sameOutput` is `true`.
  - `choice` has the facts of the layout that a control or a composite chose, for example the member and its width.
  - `checkLayoutRecord(value)` gives the problems of one record. `parseLayoutRecord(value)` throws a `TypeError` with them. Both accept fields that the format does not know.
- **The tolerances.** `EPS` (`1e-6`) is for the float compares in an engine. `RECORD_EPS` (`1e-3`) is for the compares on a written file. A record writes the tolerance of each hard rule in its field `tolerance`. The defaults are `overlap` `0.001` and `through` `0.5`.

## An example

```ts
import { applyPack, packHard, toPackInput, type LayoutInput } from "@mark1russell7/layout-contract";

const input: LayoutInput = {
  schema: "layout-input/1",
  id: "example",
  container: { w: 200, fixed: "width" },
  gap: 4,
  boxes: [{ id: "a", w: 40, h: 20, margin: 2 }],
};
const output = myPacker(toPackInput(input));
const placed = applyPack(input, output);
const hard = packHard(input, output);
```

## The docs

The comments of the source name each doc as `docs/<NAME>.md`. The docs are in the repository, not in the npm package:

| Doc | The subject |
|---|---|
| [`docs/BALANCE.md`](https://github.com/metrograph-labs/layout-contract/blob/main/docs/BALANCE.md) | The balance and stability measures of a pack and of a joint layout |
| [`docs/CELLS.md`](https://github.com/metrograph-labs/layout-contract/blob/main/docs/CELLS.md) | The cell measures of a Voronoi treemap: the area error and the compactness of the cells |
| [`docs/CURVES.md`](https://github.com/metrograph-labs/layout-contract/blob/main/docs/CURVES.md) | The Hilbert, Moore and Morton curves through a grid, as data |
| [`docs/FRAMES.md`](https://github.com/metrograph-labs/layout-contract/blob/main/docs/FRAMES.md) | The frame record `layout-frame/1`, the frames between two layouts and their laws |
| [`docs/GEOMETRY-3D.md`](https://github.com/metrograph-labs/layout-contract/blob/main/docs/GEOMETRY-3D.md) | The 3D records: points, boxes, rotations and rigid transforms |
| [`docs/GEOMETRY-TYPES.md`](https://github.com/metrograph-labs/layout-contract/blob/main/docs/GEOMETRY-TYPES.md) | The points, the vectors, the boxes and the transforms as structures with laws |
| [`docs/PICTURE.md`](https://github.com/metrograph-labs/layout-contract/blob/main/docs/PICTURE.md) | The picture record `layout-picture/1`: the placed boxes, the path of each route and the labels that a viewer draws |
| [`docs/NESTED.md`](https://github.com/metrograph-labs/layout-contract/blob/main/docs/NESTED.md) | The boxes in boxes of an input: the tree for a layout engine, and the flat input with ports for a router |
| [`docs/TEXT.md`](https://github.com/metrograph-labs/layout-contract/blob/main/docs/TEXT.md) | The deprecated subpath `/text`: the new address of each export, the tests and the measures |
| [`docs/CORPUS.md`](https://github.com/metrograph-labs/layout-contract/blob/main/docs/CORPUS.md) | The shared corpus registry, its dimensions and families |
| [`docs/CORPUS-CHECKS.md`](https://github.com/metrograph-labs/layout-contract/blob/main/docs/CORPUS-CHECKS.md) | The corpus checks and the split files |
| [`docs/JOINT-CORPUS.md`](https://github.com/metrograph-labs/layout-contract/blob/main/docs/JOINT-CORPUS.md) | The joint corpus |
| [`docs/JOINT-MEASURES.md`](https://github.com/metrograph-labs/layout-contract/blob/main/docs/JOINT-MEASURES.md) | The joint measures |
| [`docs/PORTFOLIO.md`](https://github.com/metrograph-labs/layout-contract/blob/main/docs/PORTFOLIO.md) | The portfolio and its pick rule |
| [`docs/PROMOTION.md`](https://github.com/metrograph-labs/layout-contract/blob/main/docs/PROMOTION.md) | The promotion guards |
| [`docs/SHAPES.md`](https://github.com/metrograph-labs/layout-contract/blob/main/docs/SHAPES.md) | The shape kinds, the levels of a rule and what a bound value proves |
| [`docs/SOLVED.md`](https://github.com/metrograph-labs/layout-contract/blob/main/docs/SOLVED.md) | The rule of a solved region of the input space, and its proof in a record |
| [`docs/STRATEGY-SPACE.md`](https://github.com/metrograph-labs/layout-contract/blob/main/docs/STRATEGY-SPACE.md) | The strategy space |
| [`docs/TAXONOMY.md`](https://github.com/metrograph-labs/layout-contract/blob/main/docs/TAXONOMY.md) | The types of the input and of the output, their constraints and rules, and the terms of the literature |
| [`docs/VERDICT.md`](https://github.com/metrograph-labs/layout-contract/blob/main/docs/VERDICT.md) | The verdict over families |

The formats are in `docs/FORMAT.md` of `packing` and `docs/LAYOUT-RECORDS.md` of `highways`. The TSDoc of `ShapeBound` also has the table of what a bound value proves.
