# The types of the contract

This note counts the types of the input and of the output, and it defines each one. It lists the constraints that an input can state. For each constraint, it names the code that counts a break. It also compares the constraints with the ones of the literature.

- The types are in [`input.ts`](../packages/layout-contract/src/input.ts) and [`output.ts`](../packages/layout-contract/src/output.ts). [`SHAPES.md`](SHAPES.md) has the shape kinds, and [`CORPUS.md`](CORPUS.md) has the dimensions of the corpus.
- `packing` has a note of the same kind for its problem: `docs/research/TAXONOMY.md`.
- The test `packages/layout-contract/src/taxonomy.test.ts` compares the tables of this note with the code. A new type or a new field without a row makes the test fail.
- The test also examines one input for each rule and one output for each constraint. Thus the columns "Held by" are measured facts.

## Summary

- The contract has 22 types. They are 3 for the nodes, 2 for the edges, 5 for the constraints, 5 for the document and 7 for the output.
- An input can state 18 constraints. `packHard` counts a break of 11 of them. Of the others, 5 are wishes with a cost, and nothing counts a break of 2.
- 22 rules hold for the values of an input. `checkInput` examines 14 of them, `boxTree` examines 2, and nothing examines 6.
- 8 facts of an input have no dimension in the cell and none in the shared table of the corpus. The section [The gaps](#the-gaps) lists them.
- 7 terms of the literature have no field in the contract.

## The types

Each row gives a type, its fields and its definition. A type that is not an interface has no fields.

### The nodes

| Type | Fields | Definition |
|---|---|---|
| `LayoutBox` | `id`, `w`, `h`, `x`, `y`, `locked`, `rank`, `parent`, `group`, `shape`, `shapeKind`, `ports`, `margin`, `orbit`, `turnable`, `resize`, `anchor`, `data` | A node of the input. The packer places it, and the router connects it. |
| `Item` | none | The packer name of `LayoutBox`. |
| `Port` | `id`, `side`, `x`, `y`, `along` | A place on the border of a box where edges go in. |

### The edges

| Type | Fields | Definition |
|---|---|---|
| `LayoutEdge` | `id`, `source`, `target`, `sourcePort`, `targetPort`, `data` | A link between two boxes, with a port at each end or without one. |
| `PackLink` | `a`, `b`, `weight` | All the edges of one pair of items, as the packer reads them. |

### The constraints

| Type | Fields | Definition |
|---|---|---|
| `LayoutContainer` | `w`, `h`, `fixed`, `aspect`, `aspectWeight`, `shape`, `inset` | The area that holds the boxes, with its fixed sides and its free sides. |
| `Obstacle` | `id`, `region`, `move` | An area that boxes and routes avoid. |
| `BoxAnchor` | `side`, `at`, `offset` | A place on one side of the container that a box touches. |
| `Resize` | `minW`, `maxW`, `minH`, `maxH`, `aspect`, `reshape` | The sizes that a packer can give a box. |
| `PairGap` | `a`, `b`, `gap`, `lanes` | The minimum distance of one pair of boxes. |

### The document

| Type | Fields | Definition |
|---|---|---|
| `LayoutInput` | `schema`, `id`, `set`, `family`, `seed`, `source`, `hash`, `generator`, `steps`, `cell`, `step`, `container`, `gap`, `pairGaps`, `boxes`, `edges`, `obstacles`, `base`, `change`, `invalidated` | The full input: the format `layout-input/1`. |
| `LayoutCell` | `containerSize`, `containerShape`, `obstacles`, `sizes`, `count`, `mode`, `edgeDensity`, `edgeShape`, `groups`, `ports`, `itemShape` | The place of an input in the input space: one value for each dimension. |
| `LayoutGenerator` | `name`, `version`, `params`, `seed` | The code and the seed that made an input. |
| `PackInput` | `container`, `items`, `obstacles`, `gap`, `pairGaps`, `links` | The part of an input that a packer reads. |
| `PackInputOptions` | `links` | The options of `toPackInput`. |

### The output

| Type | Fields | Definition |
|---|---|---|
| `Placement` | `id`, `x`, `y`, `turn`, `w`, `h`, `shape` | The place of one item, with its turn, its new size and its new shape. |
| `PackOutput` | `placements`, `overflow`, `size`, `moved`, `trace`, `fallback`, `overflowReasons` | The full output of a packer. |
| `OverflowItem` | `id`, `reason` | An item without a place, with the reason. |
| `OverflowReason` | none | The two reasons: the item is too large, or the packer found no place. |
| `PackFallback` | `from`, `to`, `reason` | A strategy that gave the layout of another strategy. |
| `PackFallbackReason` | none | The four reasons of a fallback. |
| `StageTrace` | `id`, `ms`, `measures` | The facts of one stage of a strategy. |

## The constraints of an input

A constraint limits the outputs that are good for an input. The column "Held by" names the hard rule of `packHard` that counts a break. The value "wish" tells that a break is a cost, not an error. The value "nothing" tells that no code counts a break.

| Id | A good output | Field | Held by |
|---|---|---|---|
| C1 | Each box has a place, or it is in the overflow. | `LayoutInput.boxes` | `complete` |
| C2 | Two boxes do not overlap. | `LayoutBox.w` | `no-overlap` |
| C3 | No other box is in the margin of a box. | `LayoutBox.margin` | `no-overlap` |
| C4 | The two boxes of a pair gap are apart by the gap or more. | `LayoutInput.pairGaps` | `no-overlap` |
| C5 | No box is on an obstacle. | `LayoutInput.obstacles` | `no-overlap` |
| C6 | Each box is in the container. | `LayoutInput.container` | `in-container` |
| C7 | Each box stays away from the border by the inset. | `LayoutContainer.inset` | `in-container` |
| C8 | A locked box keeps its place. | `LayoutBox.locked` | `locked-kept` |
| C9 | Only a turnable box has a turn. | `LayoutBox.turnable` | `size-kept` |
| C10 | Each box has a size in its bounds. | `LayoutBox.resize` | `size-kept` |
| C11 | A box with an anchor is at its point on the side. | `LayoutBox.anchor` | `anchor-kept` |
| C12 | Two boxes are apart by their margins and the global gap. | `LayoutInput.gap` | nothing |
| C13 | A child is in the box of its parent. | `LayoutBox.parent` | nothing |
| C14 | The boxes follow their rank in the reading order. | `LayoutBox.rank` | wish |
| C15 | The boxes of one group are near each other. | `LayoutBox.group` | wish |
| C16 | The orbit of a box stays mostly clear. | `LayoutBox.orbit` | wish |
| C17 | The container has the target aspect. | `LayoutContainer.aspect` | wish |
| C18 | An obstacle with a cost stays near its place. | `Obstacle.move` | wish |

- **C5 and C18.** An obstacle without `move` stays. `packHard` puts it at the place of the input, also when an output moves it.
- **C12.** `no-overlap` reads the margins and the pair gaps, but not the global gap. Two boxes that touch are thus good for `packHard`, also with a gap of 10.
- **C13.** `no-overlap` does not read `parent`. A child in its parent counts as an overlap, and a child outside its parent does not. Give `packHard` one level of the tree at a time ([`NESTED.md`](NESTED.md)).
- **The wishes.** `structure.groups.silhouette` measures C15, `structure.orbit.boxes` measures C16, and `joint.aspectError` measures C17. The contract has no measure for C14 and C18. The measures of the reading order are in `packing`.

## The rules of the values

These rules tell when an input file is good. A break is a bad input, and an engine refuses it. The value "nothing" tells that no code of the contract reports the break.

| Rule | A good input | Held by |
|---|---|---|
| V1 | Two boxes have different ids. | `checkInput` |
| V2 | The width and the height of a box are finite and over 0. | `checkInput` |
| V3 | Each position is finite, and each margin is 0 or more. | `checkInput` |
| V4 | A locked box has a position. | `checkInput` |
| V5 | A shape is a region, and it agrees with the shape kind. | `checkInput` |
| V6 | A port with `along` has a side, no `x` and no `y`. | `checkInput` |
| V7 | A fixed port with a side is on the border of its box. | `checkInput` |
| V8 | The two ends of an edge are boxes of the input. | `checkInput` |
| V9 | Each port of an edge is a port of its box. | `checkInput` |
| V10 | Each fixed side of a container without a shape has a value. | `checkInput` |
| V11 | A pair gap names two different boxes, one time. | `checkInput` |
| V12 | Two obstacles have different ids. | `checkInput` |
| V13 | The size of a box is in the bounds of its resize. | `checkInput` |
| V14 | An anchor has `at` or `offset`, and its box is not locked. | `checkInput` |
| V15 | Each `parent` is a box of the input. | `boxTree` |
| V16 | The parents make no loop. | `boxTree` |
| V17 | Two edges have different ids. | nothing |
| V18 | Two ports of a box have different ids. | nothing |
| V19 | A rank is a finite number. | nothing |
| V20 | A shape is inside the box `w` by `h`. | nothing |
| V21 | The values of the cell agree with the input. | nothing |
| V22 | A fixed port without a side is on the border of its box. | nothing |

`boxTree` throws a `RangeError`, and `checkInput` gives a list. Thus an input with a bad parent passes `checkInput`, and it stops the first function that reads the tree.

## The relations

| From | To | Relation |
|---|---|---|
| `LayoutEdge` | `LayoutBox` | An edge has two ends. Each end names one box. The two ends can name the same box. |
| `Port` | `LayoutBox` | A port belongs to one box. Two boxes can have ports with the same id. |
| `LayoutBox` | `LayoutBox` | `parent` makes a forest. |
| `BoxAnchor` | `LayoutContainer` | An anchor names a side of the container. It needs a container without a shape. |
| `PairGap` | `LayoutBox` | A pair gap names two boxes. A pair has one gap at most. |
| `PackLink` | `LayoutEdge` | A link is the count of the edges of one pair. An edge from a box to itself makes no link. |
| `Placement` | `LayoutBox` | A box has one placement at most. |
| `OverflowItem` | `LayoutBox` | A box that is not locked is in the placements or in the overflow. |

The order of the constraints is fixed when two of them speak of one pair or one box:

- A pair gap replaces the two margins of its pair, and it replaces the global gap.
- A locked box has no anchor. A box with a shape has no resize.

## The dimensions of the input space

An input has two descriptions. The cell has one value for each dimension of `LayoutCell`. The shared table `CORPUS_DIMENSIONS` has the dimensions that a generator reads.

| Fact | Cell | Shared table |
|---|---|---|
| The fixed sides of the container | `containerSize` | `containerSize` |
| The shape of the container | `containerShape` | `containerShape` |
| The aspect of the container | none | `aspect` |
| The place of the obstacles | `obstacles` | `obstacles` |
| The count of the boxes | `count` | `count` |
| The spread of the sizes | `sizes` | `sizes` |
| The area of the boxes over the area of the container | none | `density` |
| The shape kinds of the boxes | `itemShape` | `shape` |
| The arrival of the boxes | `mode` | none |
| The rank of the boxes | none | `order` |
| The groups and the parents of the boxes | `groups` | `groups` |
| The count of the edges | `edgeDensity` | `edgeDensity` |
| The pattern of the edges | `edgeShape` | `edgeShape`, `hubBy` |
| The freedom of the ports | `ports` | `ports` |
| The key of the edges | none | `edgeKey` |
| The margins | none | `margin`, `spacing` |
| The global gap | none | `gap`, `spacing` |

## The terms in the literature

The rows of this table are the terms of four sources. The last column gives the field of the contract, or "none".

| Term | Meaning | Source | Field |
|---|---|---|---|
| strip packing | One bin with a fixed width. The used height is as small as possible. | [Iori 2021](#iori21) | `LayoutContainer.fixed` |
| bin packing | Many equal bins. The count of the used bins is as small as possible. | [Iori 2021](#iori21) | none |
| knapsack | One bin. The items that it holds have the largest total value. | [Iori 2021](#iori21) | `PackOutput.overflow` |
| orthogonal packing | The question if one bin can hold all the items. | [Iori 2021](#iori21) | `PackOutput.overflow` |
| rotation | An item can have a turn of 90 degrees. | [Iori 2021](#iori21) | `LayoutBox.turnable` |
| guillotine cuts | Each cut goes from one edge of the bin to the other edge. | [Iori 2021](#iori21) | none |
| loading and unloading | An item goes in or out with no move of a different item. | [Iori 2021](#iori21) | none |
| preplace | A module has a given place. | [Young 2004](#young04) | `LayoutBox.locked` |
| boundary | A module touches a side of the chip. | [Young 2004](#young04) | `LayoutBox.anchor` |
| clustering | Some modules are near each other. | [Young 2004](#young04) | `LayoutBox.group` |
| range | A module is in a given area. | [Young 2004](#young04) | none |
| alignment | Some modules, or the nodes of a set, are on one line. | [Young 2004](#young04), [Hoffswell 2018](#hoffswell18) | none |
| abutment | Two modules touch. | [Young 2004](#young04) | none |
| free port | A port has any place on the border. | [Schulze 2014](#schulze14) | `Port.id` |
| fixed side | A port has a side. | [Schulze 2014](#schulze14) | `Port.side` |
| fixed order | The ports of a side have an order, but no place. | [Schulze 2014](#schulze14) | none |
| fixed ratio | The place of a port scales with the box. | [Schulze 2014](#schulze14) | `Port.along` |
| fixed position | The place of a port does not change. | [Schulze 2014](#schulze14) | `Port.x` |
| order | The nodes of a set follow a property. | [Hoffswell 2018](#hoffswell18) | `LayoutBox.rank` |
| hull | A border encloses the nodes of a set. | [Hoffswell 2018](#hoffswell18) | `LayoutBox.parent` |
| padding | A space goes around a node. | [Hoffswell 2018](#hoffswell18) | `LayoutBox.margin` |

Three differences are important:

- A knapsack has a value for each item. The contract has no such field, so each item in the overflow has the same cost.
- Schulze gives one level of freedom to all the ports of a node. In the contract, each port has its own level.
- A port with `x` and `y` moves with the scale of its box after a resize. Thus it is a fixed position only on a box without a resize.

The typology of Wäscher, Haußner and Schumann (2007) improves the one of Dyckhoff (1990). In its words, strip packing is the open dimension problem. The taxonomy of `packing` compares the container sizes with that typology.

### The sources

- <a id="iori21"></a>**Iori 2021.** M. Iori, V. L. de Lima, S. Martello, F. K. Miyazawa, M. Monaci: "Exact solution techniques for two-dimensional cutting and packing", European Journal of Operational Research 289(2). Read: [the preprint](https://arxiv.org/abs/2004.12619), sections 1 and 2.
- <a id="young04"></a>**Young 2004.** E. F. Y. Young, C. C. N. Chu, M. L. Ho: "Placement constraints in floorplan design", IEEE Transactions on VLSI Systems 12(7). Read: only the abstract. It names the six constraints. The meanings in the table are the usual ones of floorplan design.
- <a id="schulze14"></a>**Schulze 2014.** C. D. Schulze, M. Spönemann, R. von Hanxleden: "Drawing layered graphs with port constraints", Journal of Visual Languages and Computing. Read: [the author copy](https://rtsys.informatik.uni-kiel.de/~biblio/downloads/papers/jvlc13.pdf), section 1.
- <a id="hoffswell18"></a>**Hoffswell 2018.** J. Hoffswell, A. Borning, J. Heer: "SetCoLa: high-level constraints for graph layout", Computer Graphics Forum 37(3). Read: [the README of the library](https://github.com/uwdata/setcola). It also has the constraints position, circle and cluster.

## The gaps

These facts change the work of an engine, but the cell and the shared table have no dimension for them. A corpus can thus miss them, and its coverage does not show it.

| Fact | Field |
|---|---|
| A box that keeps its place | `LayoutBox.locked` |
| A box that can turn | `LayoutBox.turnable` |
| A box that can change its size | `LayoutBox.resize` |
| A box on a side of the container | `LayoutBox.anchor` |
| A soft ring around a box | `LayoutBox.orbit` |
| A distance for one pair of boxes | `LayoutInput.pairGaps` |
| The space at the border of the container | `LayoutContainer.inset` |
| An obstacle that can move for a cost | `Obstacle.move` |

The next steps, in the order of their worth:

1. Examine V15 to V18 and V22 in `checkInput`. An engine then refuses more files, so the change breaks the API.
2. Count C12 as a hard rule, or tell a host to give the gap as margins.
3. Add the dimensions of the gaps to the shared table. Start with the movement of the obstacles, because `packing` has it.
4. Add alignment as a constraint. Two of the four sources have it, and a user interface aligns the edges of its boxes.
