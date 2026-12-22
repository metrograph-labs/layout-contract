# The shape kinds (L46)

The packer of `packing` packs only rectangles today. Later strategies pack other shapes. Thus the shape kind of an item is a dimension of the contract.

## The prediction

The prediction comes before the code. The section "The score" gives the result.

| # | Claim | Confidence |
|---|---|---|
| P1 | No input hash, record hash or `configId` pin changes. Each test of 0.2.12 passes without a change. | 0.85 |
| P2 | 7 of the 9 joint measures work on a convex polygon with only its bounding box. Only `joint.fill` and `joint.straight.length` need the area of the shape. | 0.5 |
| P3 | 2 of the 4 hard rules of a pack (`locked-kept` and `complete`) support each kind. `no-overlap` and `in-container` stay on `rect`. | 0.7 |
| P4 | The API report gets fewer than 25 new lines, and it loses no line. | 0.4 |
| P5 | The change needs no edit of `corpus.ts`, `edges.ts` or `packages/joint`. | 0.85 |
| P6 | The shape filter adds fewer than 60 lines to `strategy-space.ts`. | 0.45 |

## The score

| # | Result | True |
|---|---|---|
| P1 | The 195 tests of 0.2.12 pass without a change. A new test gives `configId` `11176301242c0f10` for a space with `supports`. A record of an input of rectangles has no new field. | yes |
| P2 | 7 of the 9 joint specs have each kind. `joint.fill` and `joint.straight.length` have `rect` only. | yes |
| P3 | `PACK_HARD_RULES` gives each kind to `locked-kept` and `complete`, and `rect` to the other 2 rules. | yes |
| P4 | The report has 82 new lines and 6 changed lines: the count of the names, 3 `extends ShapeFilter`, `RunFacts` and `checkConfig`. Each change adds an optional field or an optional parameter. | no |
| P5 | `corpus.ts`, `edges.ts` and `packages/joint` do not change. `pnpm typecheck` passes for `packages/joint`. | yes |
| P6 | `strategy-space.ts` has 94 new lines and 16 changed lines. The checks of `supports` and `spaceShapeKinds` are in that count. | no |

4 of 6 claims are true. The Brier score is 0.125. The two false claims are the two risky size claims: the API change is approximately 3 times the prediction.

## The kinds

`SHAPE_KINDS` declares the kinds. The set is open: a later version can add a kind. A reader treats an unknown kind as a kind that it does not support.

| Kind | Fields, relative to the box | `Region` kinds | Bounding box | Area | Inside a region | Overlap |
|---|---|---|---|---|---|---|
| `rect` | `w`, `h` | `rect` | yes | yes | yes (`rectInRegion`) | yes (`overlapOf`) |
| `polygon` | `points`, `holes` (optional) | `polygon` | yes | yes (`regionArea`) | declared | declared |
| `circle` | `cx`, `cy`, `r` | `circle` | yes | yes (`regionArea`) | declared | declared |
| `free` | `w`, `h`, `shape` (optional) | each kind | yes | declared | declared | declared |

- "Declared" tells that the kind needs the operation, but this package does not supply it yet. No measure of the contract needs it today.
- `polygon` and `circle` have their exact area since 0.2.16 (L57). The section "The area" tells the rules.
- `free` tells that the contract knows only the bounding box `w` by `h` of the item. An ellipse is `free`.
- A `polygon` can be concave. A measure that needs a convex polygon can add a flag `convex` at a later version.

## The kind of a box

- `LayoutBox.shapeKind` gives the kind. Without it, `shapeKindOf` gives the kind of `shape`, or `rect` for a box without a shape.
- `checkInput` refuses a `shapeKind` that does not agree with `shape`, for example a `circle` without a circle shape.
- The cell dimension `itemShape` is one kind, or `mixed` for more kinds. Without it, each box is a `rect`. `itemShapeOf` gives the value.
- A record has `shapes`: the kinds of the boxes, in the order of `SHAPE_KINDS`. `toLayoutRecord` writes it only for an input with a kind that is not `rect`.

Thus each input, record and hash of 0.2.12 stays the same.

## The measures and the rules

`MeasureSpec.shapes` gives the kinds that a measure supports. A spec without `shapes` supports only `rect` (`DEFAULT_SHAPES`), because the contract measured only rectangles before L46.

`checkShapes(input, uses)` gives a `ClaimBreak` with the claim `shape` for each measure or rule that does not support a kind of the input. An engine starts it before a run, and refuses the run on a break.

| Measure or rule | Kinds | Reason |
|---|---|---|
| `joint.fill` | `rect`, `polygon` and `circle`, and an upper `bound` for `free` | It reads the exact area of each box (`boxArea`). A `free` box counts with `w` by `h`. |
| `joint.straight.length` | `rect`, `polygon` and `circle`, and a lower `bound` for `free` | Its unit `S` reads the area of each box in the same way. |
| `joint.aspectError`, `joint.spill` | each kind | They read the hull of the bounding boxes. |
| `joint.straight.crossings` | each kind | It reads the centers of the bounding boxes. |
| `joint.stability.mean`, `joint.stability.moved` | each kind | They read the positions and the width `W` of the bounding boxes. |
| `joint.proxy.rank`, `joint.route.length`, `joint.ms` | each kind | They read the ranks of lengths, the points of the routes and the time. |
| `no-overlap`, `in-container` | `rect` and `circle`, and `safe` for `polygon` and `free` | Two circles, and a circle in a circle container, count by distance since 0.4.0. A circle beside another shape or an obstacle, and in each container shape, counts exactly since version 5. A convex polygon without a margin counts exactly since L161. Each other test reads the bounding boxes, and the count is an upper bound. The sections "The rule on circles", "The rule on convex polygons" and "The rule on a circle beside another shape" give the tests. |
| `locked-kept`, `complete` | each kind | They read only the positions and the ids. |

`PACK_HARD_RULES` gives the kinds of the 4 hard rules of a pack. A measure that supports only `rect` keeps its exact values.

### The safe level (L57)

`ShapeSupport.safe` lists the kinds with a safe count. On such a kind, the rule can count a break that is not real, but it does not miss a real break. Thus a safe count of 0 tells that the rule has no break.

- A kind is in `shapes` (exact) or in `safe`, not in the two lists. `shapeSupportProblems(uses)` refuses a kind in the two lists, an unknown kind and a kind two times in one list.
- `ruleLevel(rule, kind)` gives `exact`, `safe` or `none`. A rule without `shapes` is exact on `rect` (`DEFAULT_SHAPES`).
- `no-overlap` and `in-container` are exact on `rect` and `circle`, and safe on `polygon` and `free`. A shape is inside its bounding box, so the count of the bounding boxes is an upper bound.
- By default, `checkShapes` refuses a safe kind, as before. With `{ level: "safe" }`, it accepts a safe kind. Use it only when the run claims that a rule has no break.
- A break of a safe kind tells that the count is only safe.

| Reader of `shapes` | Does it read `safe`? | Does it read `bound` (0.2.17)? |
|---|---|---|
| `shapesOf` | No. It gives the exact kinds. | No. |
| `ruleLevel` | Yes. It joins `shapes` and `safe`. | No. Its result stays the same as in 0.2.16. |
| `shapeLevel` | Yes. | Yes. It is the one function that joins the three lists. |
| `checkShapes` | Yes, through `shapeLevel`. The default level `exact` keeps each refusal of 0.2.15. | Yes, through `shapeLevel`. |
| `shapeSupportProblems` | Yes. It refuses an overlap of the two lists. | Yes. It refuses an overlap of each two lists. |
| `packages/joint`, `packages/site` | No file reads `ShapeSupport.shapes`, so they do not change. | No. |

### The rule on circles (0.4.0)

The rules have version 2 since 0.4.0. A record states the version in `hardRule`, and `hardRuleOf` gives 1 for a record without the field.

| Pair | Test | Level |
|---|---|---|
| Two circles | The distance of the centers against the two radii and the two margins, less the tolerance | Exact |
| A circle in a circle container | The distance of the centers, the radius, the margin and the inset, against the radius of the container plus the tolerance | Exact |
| A circle in a rectangle container | The bounding box of the circle | Exact when the margin has one value |
| A circle beside another kind or an obstacle | The distance to the true border, since version 5 | Exact |
| A circle in a polygon or an ellipse container | The distance to the true border, since version 5 | Exact |

- The margin of a circle is the largest side of its margin.
- `segmentThroughShape(a, b, box, tolerance)` reads a route against the true circle. A part longer than `Tolerance.through` inside the circle made that much smaller counts. `countLinksThroughShapes` counts the routes. Each other kind reads its bounding box.
- `shapesOverlap(a, b, tolerance, gap)` is the rule for one pair. A reader that needs the same test uses this function, and it does not write a copy.
- `inputShapeLevel(rule, kind, input)` gives the level for one input. It reads the field `limit` of the rule. `checkShapes` uses it, so at its default level it refuses an input that the limit names. No rule of the contract has a limit since version 5.
- On a record of version 1, a count on a circle is by its bounding box. A count over 0 proves nothing, so no page reads it as a fault.
- These tests compare squared distances with the tolerance of the rule. A rule with a tolerance does not need an exact sign, so they use no predicate of `@mark1russell7/predicates`.

### The routes through a circle

A router reads the bounding box of a circle, so its count of `route.no-pass-through` is an upper bound there. A joint record of an input with a circle also has `route.through.shape`, the count by the true circle. The first read is on seed 1 of the 4 circle rows of `joint-v3`, with 60 routes on each board.

| Container and spacing | Router | By the circle | By the box | `joint.route.length` |
|---|---|---|---|---|
| Rectangle, `stress` | `corners` | 51 | 51 | 130 |
| Rectangle, `stress` | `perimeter` | 36 | 36 | 602 |
| Rectangle, `both` | `straight` | 45 | 51 | 167 |
| Rectangle, `both` | `corners` | 3 | 3 | 329 |
| Circle, `stress` | `straight` | 45 | 48 | 144 |
| Circle, `stress` | `corners` | 37 | 38 | 184 |
| Circle, `both` | `straight` | 45 | 49 | 172 |
| Circle, `both` | `corners` | 7 | 7 | 286 |

- The two counts are near each other. A router goes around the box, so a route that touches only a corner of the box is rare. The largest difference is 6 of 51, for `straight`.
- The control is `perimeter`. In the cell `stress`, it gets the lowest count and loses the partner `joint.route.length`. In the cell `both`, its way out of the board crosses circles, so it does not win there.
- These rows are 1 seed. They show the size of the difference, and they do not rank the routers.

### The rule on convex polygons (L161)

Version 3 of the rules (L161 part 3) has this test. A convex polygon without a margin counts exactly. The cells of a Voronoi treemap are convex polygons, so their counts are exact.

| Pair | Test | Level |
|---|---|---|
| A convex polygon beside a rectangle or a convex polygon | The separating axis theorem: an overlap over the tolerance on the normal of each side (`convexOverlap`) | Exact |
| A convex polygon in a convex container | Each corner against each side of the container made smaller by `inset` (`cornersInConvex`) | Exact |
| A box with a margin, a concave polygon or a polygon with a hole | The bounding boxes | `safe` |

- `convexCorners` gives the corners of a `rect` and of a convex `polygon` without holes. The turns use exact signs, and a corner on a straight side is permitted. Each other region gives `undefined`.
- `placedConvex` gives the corners of a placed box on the board. A box with a margin gives `undefined`, because a margin around a polygon is not a polygon.
- For two rectangles, the separating axis theorem gives the test of the bounding boxes. Thus a pair without a polygon keeps its count.
- An obstacle, a pair of `pairGaps` and a route keep the bounding box.
- The kind `polygon` stays `safe` in `PACK_HARD_RULES`. The rule cannot tell a convex polygon from a concave one by its kind.

### The rule on bad outputs (0.13.0)

Version 4 of the rules counts an output with a bad value. The counts of a good output do not change.

| Value of the output | Count |
|---|---|
| A placement with an `x`, a `y`, a `w`, an `h`, a turn or a shape that is not of the format | One break of `complete`, also when the box is in `overflow`. For a locked box, one break of `locked-kept` |
| A move of an obstacle to a place that is not a point | The obstacle stays at its place of the input |
| A `size` with a side that is not finite | One break of `in-container` |
| A `size` with another value for a fixed side of the container | `in-container` reads the side of the input |
| A move of an obstacle without `move` | The obstacle stays at its place of the input |
| A turn of a box without `turnable` | One break of `size-kept` |

`outputProblems` names each such value. On a record of version 3 or less, a count of 0 on such an output proves nothing.

### The rule on a circle beside another shape

`HARD_RULE_VERSION` is 5. A circle counts by the distance from its center to the true border of the other shape. `signedRegionDistance(p, region)` gives this distance, with a minus sign for a point in the region.

| Pair | The pair breaks the rule when | Level |
|---|---|---|
| A circle beside a rectangle | The distance to the rectangle with its margin is less than the radius and the margin of the circle, less the tolerance | Exact |
| A circle beside a polygon or an ellipse | The distance to the shape is less than the radius and the two margins, less the tolerance | Exact |
| A circle beside an obstacle | The distance to the obstacle is less than the radius and the margin, less the tolerance | Exact |
| A circle in a polygon or an ellipse container | The center is out, or its distance to the border is less than the radius, the margin and the inset, less the tolerance | Exact |

- A concave polygon and a hole count too. A circle in the notch or in the hole of another box does not break `no-overlap`.
- The margin of a circle, a polygon or an ellipse is the largest side of its margin. A rectangle grows by its four sides.
- With a gap of `pairGaps`, the gap replaces the two margins.
- The bounding boxes stay the first test. Thus a count of version 5 is the count of version 4 or less, and an input without a circle keeps its counts.
- On a record of version 4 or less, a count over 0 of such a pair is an upper bound.
- A `free` box without an outline counts by its rectangle. The kind `free` is `safe`, so the level of the input stays `safe`.

### The bound of a measure (0.2.17)

`MeasureSpec.bound` lists the kinds where the value of a measure is a bound of the true value. Its `side` tells which bound it is.

- With `side: "upper"`, the value is the true value or more. With `side: "lower"`, the value is the true value or less.
- A kind is in one list only: `shapes`, `safe` or `bound.shapes`. `shapeSupportProblems` refuses a kind in two lists, an unknown kind, a repeated kind and a bad `side`.
- `shapeLevel(use, kind)` gives `exact`, `safe`, `bound` or `none`. `ruleLevel` does not read `bound`.
- By default, `checkShapes` refuses a bound kind. The break tells the side, for example "The value of pack.shapeFill is only an upper bound for free".
- With `{ level: "safe" }`, `checkShapes` refuses a bound kind, as in 0.2.16. Only `{ level: "bound" }` accepts it.
- `JOINT_MEASURES` has no `bound`. Each joint measure keeps its kinds.

An example is the measure `pack.shapeFill` of the packing engine. It reads `w * h` as the area of a `free` box, because `boxArea` gives no area for that kind. The bounding box holds the shape, so the fill is too high on `free`. The spec is:

```ts
{ id: "pack.shapeFill", direction: "higher", shapes: ["rect", "polygon", "circle"], bound: { shapes: ["free"], side: "upper" } }
```

#### What a bound value proves

The side and the `direction` of the measure tell what a bound value proves. A bound is optimistic when it is on the better side of the true value. It is pessimistic when it is on the worse side.

| `direction` | `side` | The bound | A value `v` and a threshold `t`: the proof | No proof |
|---|---|---|---|---|
| `higher` | `upper` | optimistic | `v < t` proves that the true value is less than `t`. | `v >= t` proves nothing. The true value can be less than `t`. |
| `higher` | `lower` | pessimistic | `v >= t` proves that the true value is `t` or more. | `v < t` proves nothing. |
| `lower` | `upper` | pessimistic | `v <= t` proves that the true value is `t` or less. | `v > t` proves nothing. |
| `lower` | `lower` | optimistic | `v > t` proves that the true value is more than `t`. | `v <= t` proves nothing. |

- For a floor or a guard, a pessimistic bound proves a pass, but its fail can be false. An optimistic bound proves a fail, but its pass can be false.
- Thus a `pack.shapeFill` value under a threshold proves that the true fill is under it. A value over the threshold proves nothing.
- `compareMeasure` on two bound values proves nothing about the true order, because each value has a different error.
- A bound candidate against an exact baseline: with an optimistic bound, only `worse` is a proof. With a pessimistic bound, only `better` is a proof.
- An exact candidate against a bound baseline: with an optimistic baseline, only `better` is a proof. With a pessimistic baseline, only `worse` is a proof.
- A tie with a bound value proves nothing.

#### The word `bound`, not `safe`

In this contract, `safe` tells that a pass is a proof. A safe count of 0 proves that a rule has no break. A safe count is an upper bound of a count with the direction `lower`, so it is pessimistic.

A bound of a measure can be optimistic. `pack.shapeFill` is an upper bound with the direction `higher`, so a pass of its floor is not a proof. Thus `safe` is not true for each bound, and the level of a measure on such a kind is `bound`.

The same reason applies to the gate `ShapeCheck.level`. It has 3 values:

| `level` | It accepts | Use it when |
|---|---|---|
| `exact` (the default) | the exact kinds | The run uses each value and each count as exact. |
| `safe` | the exact kinds and the safe kinds of a rule | The run claims only that a rule has no break. This is the level of 0.2.16. |
| `bound` | the exact kinds, the safe kinds and the bound kinds of a measure | The run reads each bound value only for the proofs of the table. |

- `safe` does not accept a bound kind. A run that asks for `{ level: "safe" }` for its rule counts does not start to accept a bound value when a measure declares `bound`.
- A run asks for `{ level: "bound" }` on purpose. Then it reads `bound.side` and `direction` of each bound kind, and uses only the proofs of the table.

### The area (L57)

- `regionArea(region)` gives the exact area of a region. A `rect` gives `w * h`, a circle `PI * r * r` and an ellipse `PI * rx * ry`.
- A polygon gives the absolute value of the shoelace formula, less the area of each hole. Thus the direction of a ring does not change the area.
- `boxArea(box)` gives `regionArea` of `box.shape`, or `w * h` for a `rect` without a shape.
- `boxArea` gives `undefined` for a box of the kind `free`, also with a shape. A box with an ellipse shape is `free` (`shapeKindOf`), so it gives `undefined`. This agrees with `SHAPE_KINDS`, where `free` has no area.
- A box of the kind `polygon` or `circle` without a shape is a bad input. `boxArea` gives `undefined` for it.

### The shape of a placement (L161)

A packer can give a box a shape when the box has `resize.reshape`. A Voronoi treemap uses it: each item gets a convex polygon cell.

- `Placement.shape` is a region relative to the origin of the placed box, as `LayoutBox.shape`. `x` and `y` are the corner of its bounds, and `w` and `h` are the size of its bounds.
- `applyPack` gives the box the shape. The box loses its `shapeKind`, so a polygon cell has the kind `polygon`.
- `size-kept` counts a shape on a box without `reshape`, and a shape outside the size of the placement (`shapeFits`).
- `no-overlap` and `in-container` count a polygon by its bounding box. The cells of a Voronoi treemap fill the bounding boxes of their neighbours, so these counts are only an upper bound for them. L161 part 3 makes the count of a convex polygon exact.

## The strategy space

- `StageOption.supports.shape` gives the kinds of an option. Without it, the option supports each kind.
- `supports` describes the option, not the config. Thus it is not part of `canonicalConfig` or `configId`.
- `checkSpace` refuses an empty list of kinds, an unknown kind and a kind that occurs two times.
- `checkConfig(space, config, { shapes })` gives the claim `shape` for each chosen option that does not support a kind of `shapes`. The members of a meta option get the same check.
- `spaceSize` and `enumerateSpace` with `shapes` count only the options that support each kind. Without `shapes`, the result does not change.
- `spaceShapeKinds(space)` gives the kinds of a space. The value comes from the options: a kind with at least one config without a meta option.

### The member view (L57)

A packer can pack each shape by its bounding box with a meta option. Then its members see only rectangles. `MemberRule.view: "bounds"` declares it.

- With `view: "bounds"`, a shape filter checks the members with `["rect"]`. The meta option itself gets the kinds of the input.
- The rule applies to `checkConfig`, `spaceSize`, `enumerateSpace` and the entries of a `pool`.
- Without `shapes`, or with an empty list, the members get the same filter as before.
- A sample with `meta: "sample"` can give meta configs when a stage has no option for the kind. Then the meta option replaces the stage.
- `spaceShapeKinds` does not change, because it counts only the configs without a meta option.
- `checkSpace` refuses another value of `view` with the claim `view`. Without `view`, nothing changes.

### A sample with a shape filter (0.2.17)

A meta option without `view` takes its members from the space with the kinds of the input. When no member supports a kind, the option has no member list. `spaceSize`, `enumerateSpace` with `grid` and the cells give it 0.

- A sample with `meta: "sample"` keeps such an option in the list of its stage. A point that chooses it draws again, as a point that breaks a constraint does.
- Thus the strata do not change, and each sample of 0.2.16 stays the same, byte for byte. In 0.2.16, a sample that chose such an option threw an `Error`.
- A sample throws a `RangeError` only when the space has no config for the kinds. The error names the kinds and each stage without an option.
- The error also names each meta option without `view` that has no member list. For such an option, it tells to set `members.view` to `"bounds"`.
- Each sampled config passes `checkConfig` with the same `shapes`. A seeded test examines each kind of `SHAPE_KIND_IDS` on 8 spaces.

## The request to a packer

A packer that places an item that is not a `rect` does these steps:

1. It declares `supports.shape` on each option of its strategy space.
2. It declares `shapes` on each of its `pack.*` measure specs. A spec without `shapes` stays on `rect`. A kind with only a bound value goes in `bound`.
3. Before a run, it starts `checkShapes` with its measures and `PACK_HARD_RULES`, and `checkConfig` with `shapes`. It refuses a run on a break.
4. It writes the box with its `shape`, and keeps `w` and `h` as the bounding size of the shape.
5. It asks the contract for the exact overlap and containment tests of a kind before it claims `no-overlap` or `in-container` on that kind. Circles have these tests since 0.4.0.
