# The strategy space

Each packer and each router is a pipeline of typed stages. A strategy space gives these stages, their options and the ranges of their params as data. A generator then makes the configs of the space.

The format has its home in the package `@mark1russell7/strategy-space`. Its rules are in [`docs/STRATEGY-SPACE.md`](https://github.com/mark1russell7/strategy-space/blob/main/docs/STRATEGY-SPACE.md) of that repository. `layout-contract` exports the same types and functions, and its joint bench sweeps the product of two spaces.

## The shape kinds of this package

The home takes a shape kind as a tag, for example `rect` or `circle`. Four functions take a list of the known tags in the option `kinds`. `layout-contract` gives `SHAPE_KIND_IDS` when a caller gives no list:

| Function | Without `kinds` |
| --- | --- |
| `checkSpace` | A shape kind of a `supports` that is not in `SHAPE_KIND_IDS` gives the claim `shape`. |
| `spaceSize` | A kind of `shapes` that is not in `SHAPE_KIND_IDS` causes a `RangeError`. |
| `enumerateSpace` | The same as `spaceSize`. |
| `spaceShapeKinds` | The function examines the kinds of `SHAPE_KIND_IDS`, in their order. |

`docs/SHAPES.md` tells the rules of the shape kinds. The other functions are the functions of the home.

## The named strategies

Each engine maps its named strategies into `named`. Examples are `rows`, `maxrects-cp`, `portfolio-k2` and `shared`. Thus a record of a named strategy stays comparable with a record of a config.

The output of a named config is equal to the output of the old named strategy. The engine checks this equality with `outputHash` on its corpus.

### The joint pack entries in `packSpace`

`packSpace` of `packing` 0.22.3 has 143 named strategies. The joint bench has 79 pack entries, and 76 of them are named strategies. `configOfStrategy` gives the point of each entry.
A table of `pack-points.test.ts` holds the other 67 names, each as a strategy with its options. The test fails when a name of `packSpace` has no row, or when a row gives another config than its name.
Up to `packing` 0.7.0, the 8 standalone strategies were outside `packSpace`. Since 0.8.0 they are points too (roadmap item L129). The closed list of the strategies outside the space is thus empty.

The test `pack-points.test.ts` checks each point with `checkConfig`, and compares the `outputHash` of `packConfig` with the hash of the entry on 18 inputs of `joint-v1`. It also compares them on one circle input for each container of `CIRCLE_CONTAINERS`, from `joint-v3`. Without them, `hole-degree` and `circle-quasi-physical` get no comparison.

- The counts are for `packing` 0.22.3, with 146 entries and 20 inputs. 1,440 of the 2,920 cases have equal hashes.
- In 1,480 cases, the strategy does not support the input. The point and the entry then both throw `UnsupportedCell`.
- No case differs. `packing` 0.10.4 fixed the point of `side-anchors`, and 0.10.5 fixed the points of `near-rects` and `raster-nofit`. Thus the closed list of the entries that differ is empty.
- Each named strategy packs one or more of the inputs, so each one has a comparison. The treemaps take only a rectangle container of free size, so the set has one such input.

Two joint entries have an id that is the name of another config. The entries `aspect-fit` and `compact` pack `maxrects` with the rule `bl`. In `packSpace`, their configs have the names `aspect-fit-maxrects-bl` and `compact-maxrects-bl`. The names `aspect-fit` and `compact` of `packSpace` pack `maxrects` with the rule `bssf`. Thus compare a record of these two entries by its config, not by its name. A closed list of the test holds the two entries.

With `packing` 0.10.2, 13 of 855 cases differed: 11 of `side-anchors`, and 1 each of `near-rects` and `raster-nofit`.

The cover has 188 routers, and 114 of them are named points of `routeSpace` of `highways` 0.27.0. The test `route-points.test.ts` checks each of these points with `checkConfig`.
It also compares the hash of the routes of the router and of `routeConfig` on 8 inputs of `joint-v1`. These inputs give one input for each container kind and obstacle case, and each hash is equal.
Since `highways` 0.15.0, the cover takes its routers from `KEYED_STRATEGIES`. In `highways` 0.27.0, this list has 114 router and highway names.

`routeSpace` does not name the other 74 routers. They are member forms of `MEMBER_FORMS`, for example `corners-side` and `w2a:shared-ways+stretch`. `configOfMember` of `highways` gives the point of each of these forms (L148 step 7). The test checks each of these points with `checkConfig`, and compares the hashes of their routes on the 8 inputs. Each hash is equal. Thus each router of the cover has a point.

### The points that a night does not draw

Each name of `packSpace` and each name of `routeSpace` has an equal output hash. Up to `highways` 0.24.2, 11 routers had no point. Since 0.25.0, `ROUTE_SPACE_MISFITS` is empty.

`highways` also publishes `routeDrawSpace`. It is `routeSpace` without the routers of this table, and a config has the same id in the two spaces. `engineJointSpace()` draws from it. Thus a night draws the same routers as with 0.24.2, and no control of a screen. `ROUTE_SPACE_NOT_DRAWN` of `highways` gives each reason, and `route-points.test.ts` compares this table with it.

| Engine | Strategy | Reason |
|---|---|---|
| `highways` | `one-trunk` | It is a control: a screen compares a router with it, and no chooser offers it. |
| `highways` | `perimeter` | It is a control: a screen compares a router with it, and no chooser offers it. |
| `highways` | `border-walk` | It is a control: a screen compares a router with it, and no chooser offers it. |
| `highways` | `image` | It has a local screen of its quality and no time from CI. |
| `highways` | `rip-up` | It has a local screen of its quality and no time from CI. |
| `highways` | `angle-cross` | It has a local screen of its quality and no time from CI. |
| `highways` | `stress` | It has a local screen of its quality and no time from CI. |
| `highways` | `drainage` | It has no recorded screen. |
| `highways` | `branched` | It has no recorded screen. |
| `highways` | `vascular` | It has no recorded screen. |
| `highways` | `colonies` | It has no recorded screen. |
| `highways` | `multilevel` | It has a local screen of its quality and no time from CI. |
| `highways` | `skeleton` | It has a local screen of its quality and no time from CI. |
| `highways` | `energy` | It has a time from CI. The plan of the first grammar screen has the measured times of a draw without it, so it enters the draw after that screen. |
| `highways` | `xpbd` | It has a time from CI. The plan of the first grammar screen has the measured times of a draw without it, so it enters the draw after that screen. |
| `highways` | `best-response` | It has a local screen of its quality and no time from CI. |
| `highways` | `elbow` | It has no recorded screen. |
| `highways` | `around` | It has no recorded screen. |

The bench continues to race each router of the table.

`configOfMember` gives a point for each opt-in router, and `route-points.test.ts` reads the list from the engine.
The catalog of the joint bench lists each opt-in router with its typed options (`packages/joint/strategy-catalog.json`).
The tests of the site compare the same list with the rows of the newest full run. They leave out a router that the engine of that run did not have.
On 2026-12-28 this is `rules`: it came in `highways` 0.21.0, and the newest full run used 0.20.0. So `rules` has no row, and the next full run gives its first one.

Two gaps of `highways` 0.20.0 are closed in 0.23.2. The router `portfolio` is a point of the stage `combine`, and the form `w3a:diffusion-l3` fits its schema.

So a joint space of `productSpace(packSpace, routeSpace)` reaches each router of the cover. `engineJointSpace()` of the joint bench gives this space without the routers of the table above (`docs/SWEEP.md`). The packing engine has `configOfStrategy` for the same job.

## The prediction for the engine spaces (L34 part 2)

This prediction comes before `packing` and `highways` make their spaces. It uses the strategies and the option schemas of both engines on 2026-10-28. The stage splits of the engines are new, so the confidences are lower than for the results of a bench. L34 part 2 scores each claim.

| Claim | Prediction | Confidence | Reason |
|---|---|---|---|
| P1 | `spaceSize(packSpace, { levels: 3 }).base` is from 300 to 3000. | 0.6 | `order` has 5 sort orders. `placement` has 5 options with 39 points. `size-search` has 4 points, and `local-search` has 1. |
| P2 | The pack meta count is from 1e11 to 1e14. | 0.35 | A portfolio of 2 to 5 members from approximately 800 base configs gives approximately 3e12. A member list from a fixed table gives fewer than 1e4. |
| P3 | `spaceSize(routeSpace, { levels: 3 }).base` is from 1e9 to 1e12. | 0.45 | `sections` has 12 numeric params and a grouping stage. 53 highway plans have a total of 300 numeric params, with `margin` and `k` in most of them. |
| P4 | The joint base count is more than 1e11. | 0.55 | It is the product of P1 and P3. Thus the joint bench (L35) samples the space, and does not use the full grid. |
| P5 | Of the 20 bench entries of `packing`, 0 share a `configId`. With the names of the registry, 2 or 3 pairs share one. | 0.5 | `maxrects` is `maxrects-bssf`, and `select` is `select-rows-bl`. The default `portfolio` is possibly `portfolio-k3`. |
| P6 | Of the 62 router rows of `highways`, 0 to 2 share a `configId` with another row. | 0.4 | Each router variant changes one value. A corridor gate with its default can be equal to `corridors`. |
| P7 | Each bench entry of `packing` fits its 5 stages with optional stages, constraints and meta options. | 0.5 | `aspect-fit-*`, `portfolio-*` and `select-rows-bl` are meta options. `push` is the risk: it reads the previous layout. |
| P8 | 3 to 6 named strategies of `highways` do not fit a split of grouping, lane order, routing and smoothing. | 0.4 | `select`, `consensus` and `hub-arcs` take other plans as inputs, which is not a whole config. `straight`, `plugs` and `corners` fit with `null` stages. |

The prediction also finds two gaps in the schema. The engines examine them in part 2:

1. A meta option takes each config of its space as a member. The portfolios of both engines take members from a fixed table. A field `pool` of the member rule can hold the names of the table. Version 0.2.14 adds `pool` as a list of member lists (L39).
2. Some options take a function, for example the key of a grouping. The space gives each named function as one value of an `enum`.

## The result for the engine spaces

These results come from `packing` 0.6.1 and `highways` 0.13.0. Both engines added strategies after the prediction of 2026-10-28, so a count can be larger for that reason. 4 of the 8 claims are correct. The mean Brier score is 0.251, which is the score of a coin toss.

| Claim | Result | Correct |
|---|---|---|
| P1 | The base count is 3,798, more than 3,000. | no |
| P2 | The meta count is `null`, so it is more than 1e18. | no |
| P3 | The base count is 3.17e10. | yes |
| P4 | The joint base count is 1.20e14. | yes |
| P5 | Of the 30 entries of the cover with a name in `named`, 0 share a `configId`. Of the 69 names, 10 pairs share one, more than 3. | no |
| P6 | Of the 76 named routers, 0 share a `configId`. | yes |
| P7 | `configOfStrategy` gives a point for each of the 32 entries of the cover. | yes |
| P8 | `ROUTE_SPACE_MISFITS` is empty, so 0 named routers do not fit. | no |

The routing stage of `routeSpace` has 67 options, and `routeSpace` has 7 stages, not 4. Thus `select`, `consensus` and `hub-arcs` fit as options of a stage.
