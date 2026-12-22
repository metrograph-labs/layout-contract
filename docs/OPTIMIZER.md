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

- The start is the output of a named strategy. `optimizeFrom(input, entries)` tries many of them, and the lowest energy wins.
- `swap` changes the places of two boxes. `shift` moves a box to the mean center of its neighbours. `nudge` moves a box by a random step that gets smaller.
- `repackMove(entry)` makes a move from a named strategy. It changes two boxes in the reading order and packs again.
- A move is a plug-in too: an object with an `id` and `prepare(problem, input)`.

## Which terms stay

`ablateTerm(inputs, term, options)` runs the optimizer with the term and without it, from one start and with one seed. A router draws the two layouts. Each objective then votes on each input: `clarity` and the three neat objectives by default.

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

The bench does not run the optimizer yet, so its records and its epoch stay.
