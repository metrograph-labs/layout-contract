# The optimizer with energy terms

`optimizePack(input, start, options)` of the joint package improves the layout of a packer. It is one optimizer for each wish. A wish is a term, and a term is a plug-in. The code is `packages/joint/src/optimizer.ts`, and the terms are in `packages/joint/src/energy.ts`.

## The energy

The energy is a weighted sum of terms. Each term has no unit, and a lower number is better. The length unit `unit` is the mean pitch of the boxes, with their margins and the gap.

| Term | Value |
| --- | --- |
| `stress` | the mean of `(distance / (steps * unit) - 1)²` over the connected pairs, where `steps` is the distance in the graph |
| `overlap` | the overlap of the boxes with the other boxes and with the obstacles, as a share of the area of the boxes |
| `balance` | the distance from the center of mass to the center of the container, as a share of half the diagonal |
| `length` | the mean distance between the centers of the two ends of an edge, in units |
| `crossings` | the crossings of the straight lines between the centers, for each edge |
| `move` | the mean distance of a box from its corner in a previous layout, in units (`moveTerm(previous)`) |
| `group` | the mean distance of a box from the mean center of its declared group, in units |
| `orbit` | the share of the orbits that other boxes cover (`structure.orbit.boxes` of the contract) |

- A term is an object with an `id` and `prepare(problem)`. The reader that `prepare` gives has an optional list of the moved boxes. Then it reads only the parts of these boxes.
- One law keeps the terms correct. When only the boxes of the list moved, the change of the part is the change of the full number. A property test checks each term.
- `pullTerm(id, linksFor)` makes a term from weighted links. The links can be other things than edges.
- The terms read straight lines, not the routes. A router then draws the lines, and the measures of the contract score the drawing.

## The starts and the moves

- The start is the output of a named strategy. `optimizeFrom(input, entries)` of `packages/joint/src/optimizer-starts.ts` tries many of them, and the lowest energy wins.
- `swap` changes the places of two boxes. `shift` moves a box to the mean center of its neighbours. `nudge` moves a box by a random step that gets smaller.
- `repackMove(entry)` makes a move from a named strategy. It changes two boxes in the reading order and packs again.
- A move is a plug-in too: an object with an `id` and `prepare(problem, input)`.

## Which terms stay

`ablateTerm(inputs, term, options)` runs the optimizer with the term and without it, from one start and with one seed. A router draws the two layouts. Each objective then votes on each input: `clarity` and the three neat objectives by default. `ablateBundleRule` does the same for a rule in the bundles of a router (`docs/OBJECTIVE-FAMILIES.md`).

- The sign test gives the p of each objective, with the Holm correction. A term pays when the objective that decides is better at the level 0.05.
- `change` gives the median change of each measure, so a page can show what the term costs.
- `ruleTerms(rules)` gives the terms of the rules of `docs/OBJECTIVE-FAMILIES.md`. That note has the results of the first study.

## The rules that stay

- A box stays in the container of the start with its margin and the inset. A locked box does not move.
- A try with more overlap than the layout before it does not count, where the boxes have their margins and the gap. The obstacles are a part of this overlap.
- The result is the best layout of the run. Its energy is at most the energy of the start.
- `packHard` of the contract counts the hard breaks at the end. A layout with more breaks than the start does not come back.

## The kinds of input

The optimizer reads each kind of input, and it skips none. The count is of the 222 headline inputs of `joint-v2`.

| Kind | Inputs | The rule of a move |
| --- | --- | --- |
| container shape | 111 | A box stays in the frame of the start. With a fixed size, it also stays in the shape (`countOutside` of the contract). |
| obstacles | 105 | The area that a box shares with an obstacle is overlap (`regionRectArea` of the contract). A box keeps its margin and the gap to an obstacle. |
| `pairGaps` | 0 | The pair has its own distance in place of the margins and the gap. |
| anchors | 0 | The box stays at its place, as a locked box. The size of the container does not change, so an anchor has only one place. The other boxes move. |
| parents | 0 | A box that is in its parent at the start stays in it, and it moves with it. |

90 of the inputs have a shape and obstacles, so 126 inputs have one of the two kinds.

- The frame of a shape starts at the corner of the bounding box of the shape, as in the packers. The term `balance` reads the same frame.
- With a free side, a packer holds only the bounding box of the shape. The optimizer then does the same, so it does not promise more than its start.
- A packer does not read `parent`, so it can put a child next to its parent. Such a child moves as each other box. Some engines then refuse the input, and the bench record has the reason of the base pair.
- The co-optimization arms and the physical methods move the boxes with their own code. They still skip these five kinds, with the reason from `plainMiss`.

**A local measurement of 2027-01-01** compares the energy of the start and of the result, with no router. It has the three starts of the pairs. This command gives the table again:

```bash
cd packages/joint
node scripts/optimizer-kinds.ts
```

| Kind | Inputs of 120 boxes or fewer | Runs where boxes moved | Runs with more hard breaks |
| --- | --- | --- | --- |
| shape | 9 | 27 of 27 | 0 |
| obstacles | 9 | 27 of 27 | 0 |
| shape and obstacles | 60 | 179 of 180 | 0 |

- The run with no move has a polygon with holes. The optimizer took 46 tries, and no layout had a lower energy than the start.
- The 96 plain inputs give the same layouts as before, in each of the 288 runs. The column `Hash` of the script compares the layouts of two commits.
- Of the 48 inputs with 1000 boxes, the 16 inputs of the seed 1 had a run with the start `rows` (`--seeds 1 --starts rows --min-boxes 500 --max-boxes 2000`). Boxes moved in each run, and no run had more hard breaks. The longest run took 25 s.

## The search

The search is simulated annealing. The first temperature is the median energy change of some tries from the start. It falls to a thousandth of that value. A run has 200 tries for each box, from 1000 to 20000. The seed of the input gives the tries, so the same input gives the same output.

The trace of the output has the stage `optimize` with the count of the tries and the two energies. `moves` counts the tries and the taken tries of each move.

## The pairs in the bench

An optimizer pair has a base pack entry and a router. Its id is `lanes-optimize.<pack entry>.<router>+<router>`, for example `lanes-optimize.rows.corners+corners`. The base pair is `<pack entry>+<router>`.

1. The base pack gives the start.
2. `optimizePack` improves the start with the default energy and the three moves without a strategy.
3. The router draws the result. The measures and the hard rules read the input of the corpus, as for each other pair.

The runner operates the optimizer two times, for its time and for the rule "same twice". The option `optimize` of a record has the base pair, the weights of the terms and the moves. A record has these measures:

- `optimize.start` and `optimize.end`: the energy of the start and of the result
- `optimize.tried` and `optimize.taken`: the count of the tries, and of the tries that the optimizer took
- `time.optimize.ms`: the time of one run of the optimizer. It is also a part of `pack.ms` and of `joint.ms`.

The optimizer gives no skipped record of its own. When the base pack skips an input, the optimizer pair has the same reason. The report compares each optimizer pair with its base pair in the tables of the lane pairs. The table "The energy of the optimizer pairs" has the energies.

The default plan has no optimizer pair, so the default records stay. The option `--pairs` of `bench.ts` and the input `pairs` of `joint-bench.yml` name the pairs, and they add the base pairs. The runner has new code, so the records of such a run have a new stamp. Set the input `pair-budget` to `5`, because the job plan refuses chosen pairs with no pair budget. This is the list of the 6 pairs:

```text
lanes-optimize.rows.corners+corners,lanes-optimize.rows.portfolio+portfolio,lanes-optimize.maxrects-cp.corners+corners,lanes-optimize.maxrects-cp.portfolio+portfolio,lanes-optimize.select.corners+corners,lanes-optimize.select.portfolio+portfolio
```

### The first run

The first run of the 6 pairs is [run 51956584157](https://github.com/metrograph-labs/layout-contract/actions/runs/51956584157) of 2026-12-26. It has the corpus `joint-v2` and the engines `highways` 0.23.2 and `packing` 0.21.1. The joint benchmark of the site has its rows: choose the run in the list "Result".

**No optimizer pair wins the ranking.** On the 222 headline inputs, the optimizer pairs have the ranks 7 to 12 of 12.

| Pair | Misses | Mean score | Misses of the base pair | Mean score of the base pair |
| --- | --- | --- | --- | --- |
| `rows`, `corners` | 170 | 0.169 | 140 | 0.231 |
| `select`, `corners` | 170 | 0.170 | 131 | 0.245 |
| `maxrects-cp`, `corners` | 171 | 0.160 | 56 | 0.241 |
| `rows`, `portfolio` | 187 | 0.116 | 167 | 0.166 |
| `select`, `portfolio` | 187 | 0.116 | 161 | 0.173 |
| `maxrects-cp`, `portfolio` | 189 | 0.111 | 142 | 0.171 |

The table has the numbers of the data file of the site. The other numbers are from the report of the run, in its table of the lane pairs and in "The energy of the optimizer pairs".

- A large part of the misses comes from inputs that the optimizer did not read at that time. 126 of the 222 inputs have a container shape or obstacles, and each one counted as a miss.
- On the other 96 inputs, the optimizer lowers its own energy. The mean energy falls from 22.4 to 12.5 with the start `maxrects-cp`, from 19.3 to 13.2 with `rows`, and from 19.4 to 13.3 with `select`.
- On these inputs, the drawings are less dense. The mean of `joint.fill` falls from 0.690 to 0.646 with `rows`.
- The two runs of each layout gave the same output.

**These ranks are older than the section "The kinds of input".** The optimizer moves the boxes of the 126 inputs after this run, so the pairs need new ranks. The queue of the first runs has the run `optimizer on each input` for this ([SITE.md](SITE.md)). Write its ranks here when it ends, and then remove it from the queue.

The compare page of the site has a chip for each of the 6 pairs. It runs them in the browser, and it ranks them next to the named strategies.
