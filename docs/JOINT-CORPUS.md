# The joint corpus

A joint input has boxes and edges, but no positions. The packer places the boxes, and then the router routes the edges between them. Thus the edges of a joint input come from the topology alone, not from positions.

- The base of a joint input is an input of a generator of `packing` (`docs/FORMAT.md` of `packing`).
- `edgeStep` of this package adds the edges, the groups and the ports to the base input.
- The joint corpus `joint-v1` has 2 pairwise covering arrays over the 10 dimensions of the cells, with the seeds 1 to 3.
- The joint corpus `joint-v2` adds the step `spacing` and its dimension `spacing`. Thus its cells have 11 dimensions.
- The joint corpus `joint-v3` adds the step `open-sizes` and 6 open values of the dimension `sizes`.
- The joint corpus `joint-v4` adds 2 recorded tables to the values of `sizes`.
- The families of the joint corpora are on the shared family registry of `docs/CORPUS.md`. The manifests do not change.
- The decision is `d14` of the tracker of `layout-stack`.

## The step `edges` (version 1)

`edgeStep(input, params, seed)` gives a new input. The default of `seed` is `input.seed`. The input does not change.

- An input with edges is a bad input. `edgeStep` refuses it with a `RangeError`.
- The random numbers come from 2 steps: `edges` and `ports`. Each step starts its own generator: `mulberry32(fnv1a32(seed + ":" + step))`, as in `packing`.
- The function appends its stamp `{ name: "edges", version: 1, params, seed }` to `steps`. `params` has each parameter with its default.
- The function removes the old `hash`. The runner calculates the hash of the new file.
- The function does not write `cell`. The manifest of the corpus writes the cell, as in `packing`.

The parameters:

| Parameter | Values | Default |
|---|---|---|
| `edgeDensity` | `sparse` (0.5 edges for each box), `medium` (1.5), `dense` (4) | none |
| `edgeShape` | `random`, `clustered`, `hubChain`, `hubs`, `longRange`, `tree`, `bundled` | none |
| `groups` | `none`, `flat`, `nested` | `none` |
| `ports` | `free`, `sides`, `fixed` | `free` |
| `hubBy` | `area`, `random` | `area` |

`hubs` is not a value of `LayoutCell.edgeShape` yet. It becomes a value at the next breaking change of the contract.

The step `edges` sets the key `data.collection` by shape. The shape `bundled` has a name for each cluster. Each other shape has a random name for each target box, so its key has no meaning. The step `edge-key` (`EDGE_KEY_STEP`) states the key as a dimension with the values `none`, `random` and `cluster`. It does not change the edges in any other way. The corpus `joint-v3` uses this step.

## The step `spacing` (version 1)

`spacingStep(input, { spacing }, seed)` of `packages/joint/src/spacing.ts` gives a new input. The input does not change. The step is in the joint package, not in the contract.

- The step removes each margin of the boxes. Then it sets the margin of each box and the gap of the input from the value of `spacing`.
- It sets `margin` only when the margin is above 0. It always sets `gap`, also to 0.
- It appends its stamp `{ name: "spacing", version: 1, params: { spacing, margin, gap }, seed }` to `steps`.
- It removes `hash`, as each step does.

| `spacing` | Margin of each box | Gap | Space between two boxes | Space between a box and an obstacle |
|---|---|---|---|---|
| `stress` | 0 | 0 | 0 | 0 |
| `gap` | 0 | 10 | 10 | 5 |
| `margin` | 10 | 0 | 20 | 10 |
| `both` | 5 | 5 | 15 | 7.5 |

### The reasons of the values

The values come from the router of `highways` and from the frame of `packing` 0.2.6. Decision `d3` tells the meaning of the margin and the gap.

- The router puts its corners 5 units from each bare box: this is its option `margin`, with the default 5.
- The router drops a corner inside another box with the pad 2.5. It examines each segment with the same pad.
- Thus a channel between two boxes needs 7.5 units or more. A corner 5 units from box A must be 2.5 units or more from box B.
- The route clearance `ROUTE_CLEARANCE` is 10: two times the corner margin. Then the two corner lines meet in one middle line, 5 units from each box.
- The frame of `packing` grows each box by its margin and half the gap. It grows each obstacle by half the gap.
- Thus two placed boxes are 2m + g apart, and a box is m + g/2 from an obstacle. The border space is m + inset.
- Each pack strategy (`rows`, `skyline`, `shelf` and `maxrects`) uses this frame. The test `spacing.test.ts` measures the spaces of each pack entry.

Thus the values are these:

- `stress` is the stress cell of decision `d7`: margin 0 and gap 0. The rule `no-pass-through` fails there.
- `gap` puts the full clearance into the gap. It has no margins.
- `margin` puts the full clearance into the margin of each box. It has the gap 0.
- `both` puts half of the clearance into each.

Some facts of the values:

- The router of `highways` 0.5.1 ignores the margin of a box, the gap, the inset and the container. It sees only the bare boxes.
- The value `gap` leaves only 5 units between a box and an obstacle. This is less than the 7.5 units of a channel.
- The value `margin` gives 20 units between two boxes, two times the space of `gap`. Thus its fill is lower for 2 reasons, not only at the border.

## The order of the random numbers

The generator `r` of the step `edges` gives the numbers in this order. `int(r, lo, hi)` is a whole number from `lo` to `hi`, both included.

1. The shuffle: for `i` from `n - 1` down to 1, `j = int(r, 0, i)`, and the indices `i` and `j` change places.
2. The clusters: the box at the place `p` of the shuffle is in the cluster `floor(p / 8)`. A cluster has 8 boxes, and the last cluster can have fewer.
3. The collections: with `bundled`, the collection of a box is `<name>-<cluster>`. With the other shapes, the collection of each box is one name of `users`, `orders`, `items` and `events`, in the order of the boxes.
4. The edges of the shape, as in the next section.

The order of the hubs is the order of the area of the boxes, the largest first, with `hubBy` `area`. Two boxes with the same area keep the order of the input. With `hubBy` `random`, the order of the hubs is the shuffle.

## The shapes

The target count of the edges is `round(n * density)`, and at most `n * (n - 1) / 2`. A pair of boxes has at most 1 edge, and no edge goes from a box to the same box. An input with fewer than 2 boxes gets no edges.

- `random`: the source and the target are 2 random boxes.
- `clustered`: the source is a random box. With a chance of 0.85, the target is a random box of the same cluster. Else, the target is a random box.
- `longRange`: the target is a random box of a different cluster.
- `hubs`: the target is the hub at the place `floor(n * r()^3)` of the order of the hubs. Thus a few hubs get most of the edges.
- `tree`: the box at each place `i` from 1 to `n - 1` of the order of the hubs gets one edge. It comes from the box at a random place of 0 to `i - 1`. The tree has `n - 1` edges, and the density does not change it.
- `hubChain`: the shuffle makes chains of at most 32 boxes. Each box of a chain has an edge to the next box.
- Then `hubChain` adds skip links to the target count. A skip link goes from a box at the place `i` of a chain to the place `i + floor(L / 8) + int(r, 0, floor(L / 2))` of the next chain. `L` is the length of the chain.
- `bundled`: fan-outs make 60% of the edges. A fan-out goes from one random box to 4 to 15 random boxes of one other cluster. The rule of `clustered` makes the other edges.

Each edge has the id `e<k>`, in the order of the edges. Its `data.collection` is the collection of its target box. The rule `collection` of `highways` reads it.

## The groups and the ports

- `flat`: each box gets the group `g<c>` of its cluster `c`, in `group` and in `data.group`. The grouping rule `keys` of `highways` reads `data.group`.
- `nested`: `group` is `g<c>`, and `data.group` is the path `G<floor(c / 4)>/g<c>`. Thus 4 clusters make one large group.
- The rule `keys` of `highways` reads all of `data.group` as one key at this time. Thus a `nested` cell gives the same groups as a `flat` cell in `highways`. A new option of `keys` splits the path at `/`.
- `sides`: each end of an edge gets its own port, with a random side and no position. The port of the source is `<edge id>.s`, and the port of the target is `<edge id>.t`.
- `fixed`: each box gets a fixed port `out` with a chance of 0.2. The port has a random side and a random position on that side, rounded to 3 decimals.
- The edges from a box with the port `out` use that port as their `sourcePort`. A fixed port has `x` and `y` relative to the box, thus a pack does not change it.

## The pinned hashes

The base input of the test has 40 boxes from the step `boxes`, with `w = int(r, 20, 120)` and `h = int(r, 20, 80)`. The hash is the first 16 hex characters of the SHA-256 of the canonical form.

| Seed | Parameters | `hash` |
|---|---|---|
| 1 | `clustered`, `medium` | `dedf6f7ccb193d40` |
| 2 | `bundled`, `dense`, `flat`, `sides` | `f808e8ae593d9bd9` |
| 3 | `hubChain`, `medium`, `nested`, `fixed` | `6b07703b51ca6c23` |

## The corpus `joint-v1`

The private package `packages/joint` makes the corpus. Its function `jointCorpus()` gives the manifest and the input files.

- The base inputs come from `rect-grid`, `gallery`, `dashboard`, `cards`, `word-cloud` and `edge-cases` of `packing` 0.2.1 or later.
- `edgeStep` adds the edges to each base input, with the seed of the base input.
- The cell of a joint input has 10 dimensions: the 6 dimensions of `packing` and the 4 dimensions of the edges.
- The dimensions of `packing` are `containerSize`, `containerShape`, `obstacles`, `sizes`, `count` and `mode`. `mode` has only the value `offline`.
- The dimensions of the edges are `edgeDensity`, `edgeShape`, `groups` and `ports`. `edgeShape` has the 7 shapes of `edgeStep`, with `hubs`.
- Each input has at most 1000 boxes.

### The arrays

A pairwise covering array has each pair of values of 2 different dimensions in one row or more. Each row is one spec, with the seeds 1, 2 and 3.

| Array | Generators | Dimensions and their counts of values | Rows |
|---|---|---|---|
| `grid` | `rect-grid` | `containerSize` 5, `containerShape` 6, `obstacles` 7, `sizes` 6, `count` 3, `edgeDensity` 3, `edgeShape` 7, `groups` 3, `ports` 3 | 55 |
| `ui` | `gallery`, `dashboard`, `cards`, `word-cloud` | the family 4, `containerSize` 5, `edgeDensity` 3, `edgeShape` 7, `groups` 3, `ports` 3 | 37 |

- The function `coveringRows` of `@mark1russell7/rigor-generators` makes each array with a greedy AETG algorithm. Its random numbers come from the stream `pairwise` of the seed 1.
- For each row, the algorithm makes 50 candidate rows and keeps the row that covers the most new pairs.
- The least possible count of rows is 49 for `grid` (7 obstacle layouts by 7 edge shapes) and 35 for `ui`.
- The counts of `grid` are 10, 100 and 1000. The count 1 gives no routes, and 10000 boxes are more than the limit.
- Each family of `ui` has its default count: 10 for `dashboard`, and 100 for the other families.
- `mode` has one value, thus the arrays do not include it.
- The function `tupleCoverage` of `@mark1russell7/rigor-generators` gives the pairs of a set of cells, the covered pairs and the share. The test gets a share of 1 for each array.

### The fixed inputs

- The cases `empty`, `one` and `oversize` of `edge-cases` are fixed inputs outside the arrays. `empty` and `one` give no routes.
- Their edges have `edgeShape` `random` and `edgeDensity` `medium`, with the groups `none` and the ports `free`.

Thus the corpus has 95 specs (55, 37 and 3) and 285 inputs.

### The files

- The id of an input is `joint-v1/<family>/s<seed>`, and its `set` is `joint-v1`.
- The family is the family of `packing` and the part of the edges: `e-<edgeDensity>.<edgeShape>.<groups>.<ports>`.
- An example of a family is `rect-grid.fixed.rect.wall.uniform.n100.e-medium.clustered.flat.sides`.
- The hash comes from the file after `edgeStep`, as in the section "The pinned hashes".
- The manifest `packages/joint/corpus/joint-v1/corpus.json` has the format `layout-corpus/1`. Each spec has its array, its generator, its full parameters, the stamp of the step `edges` and its seeds.
- `inputs` of the manifest has the id, the hash and the cell of each input. The input files do not have the cell, as in `packing`.
- The cell has the values of `packing`, with the 4 dimensions of the edges. Its `edgeShape` can be `hubs`.
- The test of the package compares the corpus with the manifest. After a change of the corpus, write the manifest again with the script `corpus` of the package.
- The joint runner comes later. It uses `packing` and `highways` from npm, and CI starts the benchmark.

## The corpus `joint-v2`

`jointCorpus("joint-v2")` gives the second corpus. The corpus `joint-v1` stays frozen: its manifest, its inputs and its tests do not change.

- The specs are the specs of `joint-v1`, with `spacing` as the 11th dimension of the 2 arrays.
- The function `coveringRows` makes each array again, with the same seed. The test gets a share of 1 for each array.
- `spacing` is a dimension of the cell types of the joint package, not of `LayoutCell` of the contract.
- After `edgeStep`, the step `spacing` sets the margins and the gap of each input. The hash comes from the file after the 2 steps.

| Array | Dimensions | Rows |
|---|---|---|
| `grid` | the 9 dimensions of `joint-v1`, and `spacing` 4 | 59 |
| `ui` | the 6 dimensions of `joint-v1`, and `spacing` 4 | 36 |

- The fixed cases `empty` and `one` have the value `both`. They give no routes, so 1 value is sufficient.
- The fixed case `oversize` has each of the 4 values.
- Thus the corpus has 101 specs (59, 36 and 6) and 303 inputs.
- 81 inputs have the value `stress`, 78 `gap`, 66 `margin` and 78 `both`.

### The files of `joint-v2`

- The id of an input is `joint-v2/<family>/s<seed>`. The family of `joint-v1` gets the part `.sp-<spacing>`.
- The manifest is `packages/joint/corpus/joint-v2/corpus.json`. Each spec has the stamps of the steps `edges` and `spacing`.
- Each entry of the stress cell has the field `stress: true`. The cell of each entry has the value `spacing`.
- The manifest has the field `claims`. The section "The corpus check" of `docs/JOINT-BENCH.md` tells the claims.
- The script `corpus` of the package writes the manifest of each corpus. `pnpm corpus joint-v2` writes only `joint-v2`.

## The corpus `joint-v3`

`jointCorpus("joint-v3")` gives the third corpus. The corpora `joint-v1` and `joint-v2` stay frozen. Their manifests and their inputs do not change.

- The closed list of `joint-v2` has 6 names of sizes. The corpus `joint-v3` adds 6 named points of the open families of `@mark1russell7/rigor-generators`.
- The dimension `sizes` of the array `grid` has the 12 names. The array `ui` keeps its families and container sizes.
- The 2 arrays have the dimension `edgeKey`, with the values `none`, `random` and `cluster`. The section "The key of the edges in `joint-v3`" tells the reason.
- The function `coveringRows` makes each array again, with the same seed. The test gets a share of 1 for each array.
- A row with an open name uses the generator `rect-grid` with the name `uniform`. Then the step `open-sizes` gives each box a new area.
- The value `sizes` of the cell of such a row is the open name.
- The corpus has no recorded sizes. The corpus `joint-v4` has them.
- The bench runs `joint-v3` only on a dispatch. The default stays `joint-v2`, and the nightly sweep does not change.

| Array | Rows |
|---|---|
| `grid` | 90: 45 with a closed name and 45 with an open name |
| `ui` | 36 |
| fixed cases | 6 |
| `shapes` | 8: 4 with circle items, 4 small strips (L94) |

Thus the corpus has 140 specs and 420 inputs. The claims are the claims of `joint-v2`.

### The key of the edges in `joint-v3`

The step `edges` gives the edges a key by their shape. Thus the shape and the key change together in `joint-v1` and `joint-v2`, and a comparison cannot read them apart.

- The step `edge-key` of the contract states the key. It comes directly after the step `edges`, and it changes only `data.collection`.
- `none` gives no key, `random` gives a random name for each target box, and `cluster` gives a name for each cluster of boxes.
- 132 inputs have the value `none`, 165 `random` and 123 `cluster`. The arrays `grid` and `ui` cover each pair of a key and a shape.
- The fixed cases and the array `shapes` have the value `random`, because the shape of their edges is `random`.
- The spec has the stamp in the field `edgeKey`, the cell has the value `edgeKey`, and the family has the part `key-<edgeKey>`.
- A family of `highways` keeps the keys of its board, so it does not get the step.
- The cells of `joint-v1` and `joint-v2` do not state the key. The function `edgeKeyOfShape` gives it from the shape: `cluster` for `bundled`, and `random` for each other shape.

### The array `shapes` of `joint-v3` (L94)

The array `shapes` gives inputs to the 3 strategies with no cover entry in `joint-v2` (`COVER_EXCEPTIONS` of `cover.ts`). Each row has the seeds 1, 2 and 3, the edges `medium`, `random`, `none`, `free` with the hub by area, and no open sizes.

- 4 rows use the generator `circle-scattered` of the contract, with 40 circle items. The container is a rectangle or a circle, and the spacing is `stress` or `both`. The strategy `hole-degree` packs the rectangle containers, and `circle-quasi-physical` packs the circle containers.
- The family of a circle input has the container shape and the count, for example `circle-scattered.circle.n40`. Thus the ids of the 2 containers are different.
- 4 rows use the generator `perfect-cut` of `packing`, with 8 or 12 boxes and the cut `guillotine` or `free`. Each one is a strip of a fixed width with the spacing `stress`. The strategy `exact-strip` takes each one: at most 16 items of whole sizes, with no gap and no margin.
- The boxes of `rect-grid` do not have whole sizes, so `exact-strip` refuses each one.
- The cell of a circle input comes from `cellOf` of `packing`, with the item shape `circle`. The cell of a strip input comes from the generator `perfect-cut`.
- The test `shapes.test.ts` packs each input with its strategy, and examines that no strategy refuses it.
- The cover runs `joint-v2`, so `COVER_EXCEPTIONS` stays. A cover run of `joint-v3` removes the 3 exceptions (L94, second part).

| Point | Family | Parameters |
|---|---|---|
| `lognormal-narrow` | lognormal | `mu` 0, `sigma` from 0.3 to 0.6 |
| `lognormal-wide` | lognormal | `mu` 0, `sigma` from 1 to 1.5 |
| `pareto-heavy` | Pareto | `scale` 1, `shape` from 1.1 to 2 |
| `zipf-ranks` | Zipf | `n` 40, `exponent` from 0.8 to 1.3 |
| `beta-bowl` | beta | `a` and `b` from 0.4 to 0.7 |
| `two-modes` | mixture | weight 4 of lognormal 0 and 0.3, weight 1 of lognormal 2.5 and 0.3 |

### The step `open-sizes` (version 1)

`openSizesStep(input, params, seed)` gives a new input. The default of `seed` is `input.seed`. The input does not change. The point `none` gives the same input, and another name gives a `RangeError`.

1. The step makes `random` of `rigor-generators` from the text `open-sizes/<point>/<seed>`.
2. The function `sampler` of the point gives one draw for each box, in the order of the boxes.
3. The share of a box is its draw divided by the sum of the draws.
4. The factor of a box is the square root of `share * area / (w * h)`. Here `area` is the sum of the areas of the input.
5. The side limit caps the factor. Each side of a box stays at 0.6 of the same side of the container, when the container has that side.
6. The new sides are the rounded products, with a minimum of 1. Thus each large box keeps its aspect.

- With no side limit, the step keeps the total area in the limits of the rounding. A side limit makes the total area smaller.
- The step goes before `edges`, because the hubs of `edges` read the areas of the boxes.
- The step is `libm-dependent`, because each point uses the functions of the platform.

### The files of `joint-v3`

- The id of an input is `joint-v3/<family>/s<seed>`. The family of `joint-v2` gets the part `.sz-<openSize>` before the part of the edges, and a closed name gets `.sz-none`.
- The manifest is `packages/joint/corpus/joint-v3/corpus.json`. The field `openSizes` of a spec has the stamp of the step. A spec with a closed name has no such field.
- The manifests of `joint-v1` and `joint-v2` have no such field, so they keep their bytes.

## The corpus `joint-v4`

`jointCorpus("joint-v4")` gives the fourth corpus. It is `joint-v3` with recorded sizes and with no dimension `edgeKey`. Each edge keeps the key that `edgeStep` gives by shape. The 3 older corpora keep their manifests and their inputs.

- A recorded size is a value from a table of real data, not from a formula. The tables are in the family `recorded` of `@mark1russell7/rigor-generators`. Each table has its source, its license and its date.
- The names are `recorded-diagram-boxes` (`DIAGRAM_BOX_AREA`) and `recorded-git-blobs` (`GIT_BLOB_BYTES`).
- The dimension `sizes` of the array `grid` has 14 names: the 12 names of `joint-v3` and the 2 recorded names. The other dimensions are the dimensions of `joint-v2`.
- The step `open-sizes` gives the areas, as for an open name. The value `sizes` of the cell is the recorded name.
- The site offers the 2 names as size choices, with the label that they have no bench result. The label goes when `packages/site/data/joint/` holds a run of `joint-v4`. The build reads this from the data files.
- The bench runs `joint-v4` only on a dispatch.

| Array | Rows |
|---|---|
| `grid` | 100: 44 with a closed name, 42 with an open name and 14 with a recorded name |
| `ui` | 36 |
| fixed cases | 6 |
| `shapes` | 8, as in `joint-v3` with no stated key |

Thus the corpus has 150 specs and 450 inputs, and 42 inputs have recorded sizes. The claims are the claims of `joint-v2`. The id of an input is `joint-v4/<family>/s<seed>`.
