# The optimizer with energy terms

`optimizePack(input, start, options)` of the joint package improves the layout of a packer. It is one optimizer for each wish. A wish is a term, and a term is a plug-in. The code is `packages/joint/src/optimizer.ts`, and the terms are in `packages/joint/src/energy.ts`.

## The energy

The energy is a weighted sum of terms. Each term has no unit, and a lower number is better. The length unit `unit` is the mean pitch of the boxes, with their margins and the gap.

| Term | Value |
| --- | --- |
| `stress` | the mean of `(distance / (steps * unit) - 1)²` over the connected pairs, where `steps` is the distance in the graph |
| `overlap` | the overlap of the boxes, as a share of their area |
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
- A try with more overlap than the layout before it does not count, where the boxes have their margins and the gap.
- The result is the best layout of the run. Its energy is at most the energy of the start.
- `packHard` of the contract counts the hard breaks at the end. A layout with more breaks than the start does not come back.
- An input with a container shape, obstacles, `pairGaps`, anchors or parents gives its start back, with the reason in `skipped`.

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

An input that the optimizer does not read gives a skipped record with the reason. The report compares each optimizer pair with its base pair in the tables of the lane pairs. The table "The energy of the optimizer pairs" has the energies.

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

- A large part of the misses comes from inputs that the optimizer does not read. 126 of the 222 inputs have a container shape or obstacles, and each one counts as a miss.
- On the other 96 inputs, the optimizer lowers its own energy. The mean energy falls from 22.4 to 12.5 with the start `maxrects-cp`, from 19.3 to 13.2 with `rows`, and from 19.4 to 13.3 with `select`.
- On these inputs, the drawings are less dense. The mean of `joint.fill` falls from 0.690 to 0.646 with `rows`.
- The two runs of each layout gave the same output.

The compare page of the site has a chip for each of the 6 pairs. It runs them in the browser, and it ranks them next to the named strategies.
