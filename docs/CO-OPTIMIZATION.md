# Co-optimization of the boxes and the routes

The sequential baseline packs the boxes and then routes the edges. The packer knows nothing about the routes. The arms of this document change that. Each arm starts from the layout of the packer, changes it, and gives it to the same router.

The terms are in `packages/joint/src/co-terms.ts`, and the arms are in `packages/joint/src/co-arms.ts`. The optimizer of [OPTIMIZER.md](OPTIMIZER.md) runs them. The bench does not run an arm, so its records and its epoch stay.

## The read

```sh
cd packages/joint
node scripts/co-arms.ts --seeds 1 --out data/co-arms.json
```

- The two bases are `rows+portfolio`, the default pair of the bench, and `maxrects-cp+corners`, the best named pair of its first run.
- The inputs are the inputs of `joint-v2` with edges, with 100 boxes or fewer, in a plain container. An input with a container shape, obstacles, `pairGaps`, anchors or parents does not count (`plainMiss`). The stress inputs do not count.
- An arm wins on an input when its layout is better by the levels of the pick rule. The levels are the hard breaks, the overflow, the fill, the spill and the crossings.
- A family of inputs is the unit of the statistics. The p value is a sign test over the families, with the correction of Holm over all bases and arms.
- A ratio is the geometric mean over the families of the arm divided by its base, with a 95 % interval. Below 1 is shorter or fewer. For the fill, above 1 is better.

## The arms

### The estimate of the routes

The arms `wire` and `wire-order` put two terms in the energy: `wire` and `crossings`. The term `wire` is the mean Manhattan distance between the centers of the two ends of an edge. It is an estimate of the route length, and no router runs.

- `wire` moves the boxes of the packer with the local moves.
- `wire-order` changes the order of the boxes and packs again with `maxrects`. Thus each layout comes from the packer.

### The ports

The arm `ports` uses the term `ports` in place of `wire`. The term reads the way between the two plugs of an edge.

- A port with a point, or with a side and a place on it, gives its plug. A port with only a side gives the middle of that side. An edge without a port gives the center of the box.
- A plug on the side away from its goal adds the way around its own box. So a low value puts the ports in front of the boxes of their edges.
- `turnPass` turns a box around its center when the turn makes the term lower and breaks no hard rule. It does this before the moves and after them.
- No box of `joint-v2` can turn. So the arm `ports-turn` gives each box the permission to turn, and its base does not turn a box.

### The route demand map

The arm `demand` adds the term `demand` to the energy of `wire`. Each edge gives its wire, with one density, to the rectangle between the centers of its ends. This map is RUDY (Spindler and Johannes 2007). No router runs.

- Two edges with one area pay for the shared area. An edge over a box that is not one of its ends pays for the wire that must go around it.
- The value is a sum over pairs of edges and pairs of an edge and a box. So it needs no grid, and a move reads only the pairs of its boxes.

### The alignment

The arm `align` adds the term `align` to the energy of `wire`, and a move with the same name. An edge can be one straight line when its two boxes have a common part along one axis.

- The value of a link is the least distance that one box must move for a straight edge, in length units. It is at most 1. The value of a layout is the mean over the edges.
- The common part does not count the quarter of a side at each corner. A port with a place must be on the line, and its side must look at the other box.
- The move takes one end of an edge that is not straight, and moves it by that distance along one axis. The optimizer refuses a try with a new overlap.
- The term does not read the boxes between the two ends. The terms `crossings` and `demand` do that.

### The learned weights

The weights of `wire` are a guess. Two arms get their weights from the routes of a real router. The terms are `wire`, `ports`, `align`, `crossings`, `demand` and `stress`, so a person can read each energy.

The cost of a layout has one definition for the two arms. It is the mean route length in length units, plus 0.5 for each crossing of an edge.

- The arm `proxy` uses a model of the route cost. The training has 20 placements of each input: four packers, and four runs of the optimizer from each. The router gives the cost of each placement.
- The model is a ridge regression with weights of 0 or more. It reads the differences inside an input, because the placer compares only the layouts of one input.
- A weighted sum of terms is an energy. So the optimizer reads only the parts of the boxes that move, and no router runs.
- The arm `objective` uses a search of the weights. The search is `evolve` of `strategy-search`. It gives each weight one of the values 0, 0.1, 0.3, 1 and 3.
- The score of an objective is the route cost of its layouts against the packed start. The search takes the fewest terms with a score inside one standard error of the best. It then takes out each term that has no effect above that error.

The families are in five folds. The weights of a fold do not see its families, and the arms use these weights. So each input of the read is new for its weights.

```sh
cd packages/joint
node scripts/placer-weights.ts --out data/placer-weights.json
```

### The joint search

`searchJoint` has the router in the loop. A try chooses the packer of the start, the moves with their weights, and the router. Then it routes the boxes and scores the drawn layout with the joint measures.

- The search is the genetic search `evolve` of `strategy-search`. Its objectives are the hard breaks, the fill and the route length.
- The budget is a count of tries, so the same input gives the same layout. `limitMs` adds a time budget for a caller with a clock. After it, no more try starts.
- The sequential pair is the first layout. A try replaces the best layout only when the pick rule calls it better, so the result is not worse at any time.
- The arm `search` keeps the router of its base. The arm `search-routers` also chooses between the routers `corners` and `streets`. Each arm has 40 tries.

### The pass over the boxes and the bends

The arm `refine` starts after the route. `refineLayout` moves the boxes and the bend points of the routed pair together, and no router runs again. It can refine the layout of any pair.

- The routes act as rubber bands: each move makes the sum of the route lengths smaller.
- The order rules are the rules of `compactLayout` ([JOINT-BENCH.md](JOINT-BENCH.md)). Each part of a route stays on its side of each box and of each other part. So the crossings of the route stay, and no route gets a new bend.
- The hull of the boxes does not grow. A part that touches its limit pushes the next part.
- `compactLayout` has a different goal: a small hull. The refinement moves a box away from the wall when its routes get shorter.
- A dense layout has no room for a move, so the pass then gives the layout of the pair.
- The pass does not take a container with a shape, a box in another box, or a layout above the limit of the compaction.

### The pull after the pack

The arm `pull` packs with the packer of its base. Then it moves each box along its free space toward the boxes that it links to. It is the strategy `relax` of `packing` with the option `pull` and no spread.

- A move makes no new overlap, and the frame of the packer stays. So the fill of the containers with a fixed frame does not change.
- The arm has no search and no random draw. It costs one pack and at most 16 rounds.
- The strategy needs a fixed side. So a container with two free sides gets the width of the packed layout.

### The placement by physics

`physicsLayout` in `packages/joint/src/physics.ts` places the boxes by the edges, and not only by the free space. A method gives a target for the center of each box. The arm `physics-<method>` uses one method:

| Method | What it does |
| --- | --- |
| `stress` | The distance of two boxes follows the count of the steps between them (Gansner, Koren and North 2004). |
| `constrained` | It is `stress`, and each sweep also pushes the overlaps apart (after Dwyer, Koren and Marriott 2006). |
| `kamada-kawai` | The box with the largest spring force moves first (Kamada and Kawai 1989). |
| `spring-electrical` | Each edge pulls, and each pair of boxes pushes (Fruchterman and Reingold 1991). |
| `forceatlas2` | The push of a box grows with the count of its edges (Jacomy and others 2014). |
| `multilevel` | It lays out a small graph of groups first, and then the groups open again (Walshaw 2003). |

- The start is spectral: the two largest directions of the graph distances. It reads no random number, so the same input gives the same layout.
- The targets go into the frame of the packer. An axis that is too long gets a smaller scale.
- Then the strategy `force` of `packing` pushes the overlaps apart. Most frames of a packer have no room for that. The boxes of the packed layout then move toward their targets with `optimizePack`.
- The trace stage `physics` has the measure `physics.force`. It is 1 when `force` removed the overlaps, and 0 when the moves did it.
- The option `room` makes each free side of the frame longer. The arm `physics-room` is `stress` with the room 1.25.
- The option `from` takes an earlier layout. This is the warm start for an input that changes a little.

`physicsStability` compares the two starts. The input gets one box more, and the value is the move of the boxes that stay, after the best alignment (`procrustesOf`):

```sh
cd packages/joint
node scripts/physics-stability.ts --out data/physics-stability.json
```

## The predictions

Each prediction was in this file before the first run of its arm.

| Id | Confidence | Claim | Result |
| --- | --- | --- | --- |
| W1 | 0.65 | On `rows+portfolio`, the arm `wire` has a route length ratio of 0.90 or less. | yes, 0.56 |
| W2 | 0.55 | On `maxrects-cp+corners`, the ratio of `wire` is from 0.80 to 0.97. | no, 0.50: the gain is larger than the claim |
| W3 | 0.4 | On `maxrects-cp+corners`, `wire-order` has a lower route length ratio than `wire`. | no, 0.60 and 0.50 |
| W4 | 0.35 | On `rows+portfolio`, `wire` wins by the pick rule with a corrected p below 0.05. | no, the corrected p is 1 |
| W5 | 0.45 | No arm of the two has more hard breaks than its base, summed over the inputs. | no, on `maxrects-cp+corners` from 247 to 262 and to 301 |
| P1 | 0.6 | On the two bases, `ports` has a lower route length ratio than `wire`. | yes, 0.53 and 0.56, 0.47 and 0.50 |
| P2 | 0.4 | On `maxrects-cp+corners`, the route length ratio of `ports-turn` is lower than the ratio of `ports` by 0.02 or more. | no, the difference is 0.002 |
| P3 | 0.35 | On the two bases, `ports` has a lower crossings ratio than `wire`. | no, not on `maxrects-cp+corners` |
| D1 | 0.5 | On `rows+portfolio`, `demand` has a lower crossings ratio than `wire`. | yes, 0.480 and 0.497 |
| D2 | 0.55 | On the two bases, `demand` has a higher route length ratio than `wire`. | no, it is lower on the two bases |
| D3 | 0.4 | On the two bases, `demand` has fewer hard breaks than `wire`, because the edges above the cap are the edges with a way around boxes. | yes, 429 and 463, 252 and 262 |
| S1 | 0.75 | On the two bases, `search` wins by the pick rule with a corrected p below 0.05. It cannot lose, so this is a claim about the count of the wins. | yes |
| S2 | 0.5 | On `maxrects-cp+corners`, `search` is better on 60 % or more of the inputs. | yes, 29 of 30 |
| S3 | 0.5 | On `rows+portfolio`, the fill ratio of `search` is 1.02 or more. | no, 0.95 |
| S4 | 0.55 | `search-routers` is better on more inputs than `search`, summed over the two bases. | yes, 56 and 55 inputs |
| S5 | 0.45 | On `rows+portfolio`, the route length ratio of `search` is higher than the ratio of `wire`, because the fill comes before the routes in the pick rule. | yes, 0.59 and 0.56 |
| R1 | 0.6 | On `rows+portfolio`, the route length ratio of `refine` is from 0.85 to 0.97. | yes, 0.968 |
| R2 | 0.65 | On `maxrects-cp+corners`, the ratio of `refine` is higher than on `rows+portfolio`, because the boxes have less room. | yes, 0.980 and 0.968 |
| R3 | 0.7 | On the two bases, the crossings ratio of `refine` is from 0.99 to 1.00. | yes, 1.00 |
| R4 | 0.7 | `refine` is equal to its base by the pick rule on half of the inputs or more, because no level of the rule reads the route length. | yes, 22 and 21 of 30 |
| L1 | 0.7 | On `rows+portfolio`, the route length ratio of `pull` is 0.95 or less. | yes, 0.89 |
| L2 | 0.55 | On `maxrects-cp+corners`, `pull` wins on more inputs by the pick rule than it loses. | yes, 15 and 5 |
| L3 | 0.6 | On the two bases, the route length ratio of `pull` is higher than the ratio of `wire`, because `pull` changes no order. | yes, 0.89 and 0.56, 0.88 and 0.50 |
| A1 | 0.6 | On the two bases, `align` has a lower `route.turn.mean` ratio than `wire`. | no, not on `rows+portfolio`: 0.71 and 0.66 |
| A2 | 0.4 | On the two bases, the `route.turn.mean` ratio of `align` is 0.95 or less. | yes, 0.71 and 0.64 |
| A3 | 0.65 | On the two bases, `align` has a higher route length ratio than `wire`. | yes, 0.63 and 0.56, 0.52 and 0.50 |
| M1 | 0.75 | The held-out R² of the proxy is higher than the R² of `wire` alone. | yes, 0.93 and 0.80 |
| M2 | 0.5 | On the two bases, `proxy` has a lower route length ratio than `wire`. | yes, 0.52 and 0.56, 0.46 and 0.50 |
| M3 | 0.55 | On the two bases, `proxy` has a lower crossings ratio than `wire`. | no, not on `rows+portfolio`: 0.53 and 0.50 |
| O1 | 0.5 | On `maxrects-cp+corners`, `objective` has a lower route length ratio than `wire`. | yes, 0.495 and 0.502 |
| O2 | 0.4 | On the two bases, `objective` has a lower route length ratio than `proxy`. | no, it is higher on the two bases |
| O3 | 0.6 | The search gives an objective with three terms or fewer on all the families. | yes, two terms: the ports and the crossings |
| Y1 | 0.75 | On `maxrects-cp+corners`, the route length ratio of `physics-stress` is 0.85 or less. | yes, 0.55 |
| Y2 | 0.5 | On `maxrects-cp+corners`, `physics-stress` has a lower route length ratio than `wire`. | no, 0.55 and 0.50 |
| Y3 | 0.35 | On `maxrects-cp+corners`, each of the six methods has a lower gap CV than its base on 80 % of the inputs. | no, no input has a lower gap CV with any of the six |
| Y4 | 0.6 | `physics-room` has a lower crossings ratio than `physics-stress` on the two bases. | no, not on `rows+portfolio`: 0.91 and 0.89 |
| Y5 | 0.45 | With the warm start of `stress`, the median move is under half of the median move with the cold start. | no, 0.23 and 0.33: the ratio is 0.70 |

The author of the predictions M and O saw a short training on 11 small inputs first. The author of the predictions L, A and Y saw the energy terms of the 40 inputs first, and the routes of one small input. The claims Y3 and Y5 are older than the code.

The author of the predictions of `refine` saw the route lengths of 26 small layouts before the predictions.

The result is yes for 22 of the 37 claims. The sum of the confidences is 20.05.

## The result

The data is `packages/joint/data/co-arms.json`. It has 30 inputs with one seed each, and 4,000 steps for each arm with local moves. The engines are `packing` 0.20.0 and `highways` 0.20.0.

| Base | Arm | Better, worse, equal | p, corrected | Hard breaks: base, arm | Fill ratio | Route length ratio | Crossings ratio | Turn ratio |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `rows+portfolio` | `wire` | 16, 9, 5 | 1 | 516, 463 | 0.92 [0.86, 0.97] | 0.56 [0.45, 0.69] | 0.50 [0.36, 0.67] | 0.66 [0.44, 0.86] |
| `rows+portfolio` | `wire-order` | 9, 6, 15 | 1 | 516, 472 | 0.94 [0.84, 1.04] | 0.68 [0.55, 0.82] | 0.64 [0.51, 0.81] | 0.85 [0.68, 0.98] |
| `rows+portfolio` | `ports` | 15, 10, 5 | 1 | 516, 466 | 0.92 [0.86, 0.98] | 0.53 [0.42, 0.66] | 0.49 [0.34, 0.66] | 0.62 [0.41, 0.83] |
| `rows+portfolio` | `ports-turn` | 15, 11, 4 | 1 | 516, 475 | 0.91 [0.85, 0.97] | 0.52 [0.40, 0.65] | 0.49 [0.34, 0.68] | 0.62 [0.40, 0.82] |
| `rows+portfolio` | `demand` | 16, 10, 4 | 1 | 516, 429 | 0.93 [0.88, 0.97] | 0.52 [0.40, 0.67] | 0.48 [0.35, 0.64] | 0.59 [0.37, 0.82] |
| `rows+portfolio` | `align` | 14, 12, 4 | 1 | 516, 452 | 0.93 [0.89, 0.97] | 0.63 [0.51, 0.75] | 0.63 [0.50, 0.79] | 0.71 [0.54, 0.85] |
| `rows+portfolio` | `proxy` | 17, 8, 5 | 1 | 516, 473 | 0.93 [0.86, 0.98] | 0.52 [0.40, 0.66] | 0.53 [0.41, 0.68] | 0.63 [0.41, 0.83] |
| `rows+portfolio` | `objective` | 16, 9, 5 | 1 | 516, 423 | 0.92 [0.86, 0.98] | 0.55 [0.44, 0.68] | 0.61 [0.51, 0.71] | 0.68 [0.48, 0.85] |
| `rows+portfolio` | `search` | 26, 0, 4 | below 0.0001 | 516, 258 | 0.94 [0.86, 1.03] | 0.59 [0.41, 0.84] | 0.54 [0.38, 0.73] | 0.85 [0.74, 0.98] |
| `rows+portfolio` | `search-routers` | 27, 0, 3 | below 0.0001 | 516, 69 | 1.00 [0.93, 1.05] | 0.74 [0.58, 0.97] | 0.64 [0.46, 0.87] | 0.94 [0.83, 1.07] |
| `rows+portfolio` | `refine` | 4, 4, 22 | 1 | 516, 517 | 1.01 [1.00, 1.02] | 0.97 [0.93, 1.00] | 1.00 [1.00, 1.00] | 1.00 [0.99, 1.02] |
| `rows+portfolio` | `pull` | 14, 7, 9 | 1 | 516, 439 | 0.99 [0.96, 1.01] | 0.89 [0.82, 0.95] | 0.94 [0.84, 1.03] | 0.97 [0.78, 1.12] |
| `rows+portfolio` | `physics-stress` | 11, 16, 3 | 1 | 516, 471 | 0.90 [0.83, 0.97] | 0.62 [0.49, 0.78] | 0.88 [0.75, 1.07] | 0.76 [0.57, 0.92] |
| `rows+portfolio` | `physics-constrained` | 13, 13, 4 | 1 | 516, 474 | 0.92 [0.84, 0.98] | 0.60 [0.44, 0.77] | 0.74 [0.60, 0.89] | 0.83 [0.74, 0.92] |
| `rows+portfolio` | `physics-kamada-kawai` | 14, 12, 4 | 1 | 516, 453 | 0.91 [0.83, 0.97] | 0.62 [0.49, 0.78] | 0.81 [0.68, 0.95] | 0.76 [0.60, 0.89] |
| `rows+portfolio` | `physics-spring-electrical` | 10, 17, 3 | 1 | 516, 455 | 0.83 [0.73, 0.92] | 0.66 [0.51, 0.82] | 0.80 [0.66, 0.94] | 0.80 [0.68, 0.92] |
| `rows+portfolio` | `physics-forceatlas2` | 9, 19, 2 | 1 | 516, 454 | 0.95 [0.91, 0.99] | 0.87 [0.72, 1.10] | 0.78 [0.53, 1.11] | 0.95 [0.85, 1.07] |
| `rows+portfolio` | `physics-multilevel` | 12, 15, 3 | 1 | 516, 453 | 0.86 [0.76, 0.94] | 0.64 [0.51, 0.78] | 0.82 [0.67, 1.03] | 0.71 [0.53, 0.87] |
| `rows+portfolio` | `physics-room` | 11, 16, 3 | 1 | 516, 470 | 0.90 [0.83, 0.97] | 0.62 [0.48, 0.78] | 0.91 [0.77, 1.10] | 0.75 [0.57, 0.91] |
| `maxrects-cp+corners` | `wire` | 18, 7, 5 | 1 | 247, 262 | 0.97 [0.91, 1.02] | 0.50 [0.39, 0.62] | 0.48 [0.37, 0.60] | 0.66 [0.50, 0.81] |
| `maxrects-cp+corners` | `wire-order` | 13, 8, 9 | 1 | 247, 301 | 1.04 [0.95, 1.13] | 0.60 [0.49, 0.72] | 0.61 [0.50, 0.74] | 0.83 [0.66, 0.98] |
| `maxrects-cp+corners` | `ports` | 17, 9, 4 | 1 | 247, 240 | 0.97 [0.90, 1.02] | 0.47 [0.36, 0.59] | 0.49 [0.39, 0.61] | 0.62 [0.47, 0.77] |
| `maxrects-cp+corners` | `ports-turn` | 16, 11, 3 | 1 | 247, 240 | 0.95 [0.88, 1.00] | 0.46 [0.35, 0.59] | 0.50 [0.39, 0.63] | 0.61 [0.46, 0.76] |
| `maxrects-cp+corners` | `demand` | 18, 9, 3 | 1 | 247, 252 | 0.95 [0.90, 0.99] | 0.48 [0.36, 0.61] | 0.45 [0.34, 0.58] | 0.59 [0.42, 0.77] |
| `maxrects-cp+corners` | `align` | 12, 14, 4 | 1 | 247, 272 | 0.95 [0.91, 0.99] | 0.52 [0.42, 0.64] | 0.46 [0.34, 0.60] | 0.64 [0.49, 0.78] |
| `maxrects-cp+corners` | `proxy` | 16, 10, 4 | 1 | 247, 256 | 0.96 [0.89, 1.01] | 0.46 [0.35, 0.59] | 0.44 [0.33, 0.59] | 0.63 [0.48, 0.77] |
| `maxrects-cp+corners` | `objective` | 17, 9, 4 | 1 | 247, 251 | 0.95 [0.88, 0.99] | 0.50 [0.38, 0.62] | 0.59 [0.47, 0.73] | 0.61 [0.40, 0.80] |
| `maxrects-cp+corners` | `search` | 29, 0, 1 | below 0.0001 | 247, 67 | 1.26 [1.12, 1.44] | 0.57 [0.39, 0.80] | 0.54 [0.38, 0.72] | 0.87 [0.75, 1.00] |
| `maxrects-cp+corners` | `search-routers` | 29, 0, 1 | below 0.0001 | 247, 62 | 1.26 [1.12, 1.43] | 0.70 [0.53, 0.92] | 0.70 [0.52, 0.94] | 0.97 [0.86, 1.10] |
| `maxrects-cp+corners` | `refine` | 6, 3, 21 | 1 | 247, 248 | 1.01 [1.00, 1.02] | 0.98 [0.95, 1.00] | 1.00 [1.00, 1.00] | 0.99 [0.99, 1.00] |
| `maxrects-cp+corners` | `pull` | 15, 5, 10 | 1 | 247, 210 | 1.03 [0.98, 1.09] | 0.88 [0.79, 0.97] | 0.99 [0.92, 1.06] | 1.05 [0.98, 1.13] |
| `maxrects-cp+corners` | `physics-stress` | 18, 10, 2 | 1 | 247, 228 | 0.95 [0.86, 1.02] | 0.55 [0.41, 0.70] | 0.76 [0.62, 0.94] | 0.73 [0.60, 0.85] |
| `maxrects-cp+corners` | `physics-constrained` | 18, 10, 2 | 1 | 247, 256 | 0.95 [0.87, 1.02] | 0.54 [0.39, 0.73] | 0.75 [0.57, 0.97] | 0.78 [0.67, 0.89] |
| `maxrects-cp+corners` | `physics-kamada-kawai` | 16, 12, 2 | 1 | 247, 243 | 0.95 [0.86, 1.02] | 0.56 [0.42, 0.72] | 0.79 [0.60, 1.02] | 0.71 [0.57, 0.84] |
| `maxrects-cp+corners` | `physics-spring-electrical` | 11, 15, 4 | 1 | 247, 255 | 0.88 [0.78, 0.97] | 0.56 [0.41, 0.75] | 0.71 [0.53, 0.95] | 0.73 [0.61, 0.85] |
| `maxrects-cp+corners` | `physics-forceatlas2` | 10, 17, 3 | 1 | 247, 226 | 0.98 [0.94, 1.02] | 0.74 [0.57, 0.98] | 0.63 [0.42, 0.91] | 0.84 [0.73, 0.97] |
| `maxrects-cp+corners` | `physics-multilevel` | 14, 14, 2 | 1 | 247, 255 | 0.88 [0.78, 0.96] | 0.53 [0.40, 0.68] | 0.62 [0.46, 0.80] | 0.67 [0.53, 0.81] |
| `maxrects-cp+corners` | `physics-room` | 15, 13, 2 | 1 | 247, 228 | 0.91 [0.82, 0.99] | 0.53 [0.41, 0.68] | 0.75 [0.61, 0.91] | 0.71 [0.58, 0.83] |

- **The terms of the routes give shorter routes, but no win by the pick rule.** The arms `wire`, `ports` and `demand` make the routes approximately half as long, with half of the crossings. The fill goes down 3 to 8 %. The pick rule reads the hard breaks and the fill before the crossings, and it does not read the route length.
- **The joint search wins on almost each input.** On `maxrects-cp+corners`, the fill is 26 % higher, and the routes are 43 % shorter. The hard breaks go from 247 to 67. A try stays only when the pick rule calls it better, so the search cannot lose.
- **The joint search uses 40 packs and 40 routes for each input, and its base uses one of each.** This read has no sequential arm with the same count of tries. So it does not tell how much of the gain comes from the tries alone.
- **The choice of the router helps one base.** On `rows+portfolio`, the hard breaks are 69 with the choice and 258 without it. On `maxrects-cp+corners`, the two arms are almost equal, and the routes are longer with the choice.
- **A turn of a box adds little to the ports.** The two arms with ports have almost the same ratios.
- **The refinement gives 2 to 3 % shorter routes with the same crossings.** Most layouts are too dense for a large move. In 4 results, one edge more is above the cap of the stretch. The cap compares the route length with the direct distance, and that distance gets shorter too.

The next list compares two arms on the same inputs. These comparisons came after the read, and their p values have no correction.

- **The learned proxy gives 8 % shorter routes than the term `wire`.** It is shorter on 17 and 18 inputs, and longer on 7 and 8 (p 0.03 and 0.04). Its crossings are not more: the ratio to `wire` is 0.95 and 0.92.
- **The searched objective is not better than `wire`.** The route lengths differ by 1 to 2 %, with a p of 0.5 or more. The search stops with the ports and the crossings.
- **The alignment costs route length and does not make the routes straighter.** Its routes are 4 to 12 % longer than the routes of `wire`. The turns differ by 3 to 7 %, one time up and one time down.
- **The pull is a safe small step.** It makes the routes 11 to 12 % shorter than the base. The fill changes by 3 % or less, and the hard breaks go down. It moves the boxes only in the free room.
- **The placement by physics does not beat the local moves.** `physics-stress` makes the routes approximately half as long as the base on `maxrects-cp+corners`. But its routes are 9 to 11 % longer than the routes of `wire`, with 42 to 43 % more crossings.
- **More room does not help the physics.** `physics-room` gives the layout of `physics-stress` on most inputs.
- **No arm makes the gaps more even.** The gaps are less even on 9 to 23 inputs for each physics method.

The read of the warm start is `packages/joint/data/physics-stability.json`, with 30 inputs and one box more. The value is the median move of the boxes that stay.

| Method | Cold start | Warm start | p, uncorrected |
| --- | ---: | ---: | ---: |
| `stress` | 0.33 | 0.23 | 0.0006 |
| `constrained` | 0.35 | 0.24 | 0.06 |
| `kamada-kawai` | 0.32 | 0.28 | 0.06 |
| `spring-electrical` | 0.34 | 0.22 | 0.001 |
| `forceatlas2` | 0.32 | 0.28 | 0.10 |
| `multilevel` | 0.37 | 0.22 | 0.02 |

A default does not change from this read. The read has one seed and 30 families, and the arms are not pairs of the bench.
