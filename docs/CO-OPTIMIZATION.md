# Co-optimization of the boxes and the routes

The sequential baseline packs the boxes and then routes the edges. The packer knows nothing about the routes. The arms of this document change that. Each arm starts from the layout of the packer, changes it, and gives it to the same router.

The terms are in `packages/joint/src/co-terms.ts`, and the arms are in `packages/joint/src/co-arms.ts`. The optimizer of [OPTIMIZER.md](OPTIMIZER.md) runs them. The bench does not run an arm, so its records and its epoch stay.

## The read

```sh
cd packages/joint
node scripts/co-arms.ts --seeds 1 --out data/co-arms.json
```

- The two bases are `rows+portfolio`, the default pair of the bench, and `maxrects-cp+corners`, the best named pair of its first run.
- The inputs are the inputs of `joint-v2` with edges, with 100 boxes or fewer and without an input rule that the optimizer refuses. The stress inputs do not count.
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

| Id | Confidence | Claim |
| --- | --- | --- |
| W1 | 0.65 | On `rows+portfolio`, the arm `wire` has a route length ratio of 0.90 or less. |
| W2 | 0.55 | On `maxrects-cp+corners`, the ratio of `wire` is from 0.80 to 0.97. |
| W3 | 0.4 | On `maxrects-cp+corners`, `wire-order` has a lower route length ratio than `wire`. |
| W4 | 0.35 | On `rows+portfolio`, `wire` wins by the pick rule with a corrected p below 0.05. |
| W5 | 0.45 | No arm of the two has more hard breaks than its base, summed over the inputs. |
| P1 | 0.6 | On the two bases, `ports` has a lower route length ratio than `wire`. |
| P2 | 0.4 | On `maxrects-cp+corners`, the route length ratio of `ports-turn` is lower than the ratio of `ports` by 0.02 or more. |
| P3 | 0.35 | On the two bases, `ports` has a lower crossings ratio than `wire`. |
| D1 | 0.5 | On `rows+portfolio`, `demand` has a lower crossings ratio than `wire`. |
| D2 | 0.55 | On the two bases, `demand` has a higher route length ratio than `wire`. |
| D3 | 0.4 | On the two bases, `demand` has fewer hard breaks than `wire`, because the edges above the cap are the edges with a way around boxes. |
| S1 | 0.75 | On the two bases, `search` wins by the pick rule with a corrected p below 0.05. It cannot lose, so this is a claim about the count of the wins. |
| S2 | 0.5 | On `maxrects-cp+corners`, `search` is better on 60 % or more of the inputs. |
| S3 | 0.5 | On `rows+portfolio`, the fill ratio of `search` is 1.02 or more. |
| S4 | 0.55 | `search-routers` is better on more inputs than `search`, summed over the two bases. |
| S5 | 0.45 | On `rows+portfolio`, the route length ratio of `search` is higher than the ratio of `wire`, because the fill comes before the routes in the pick rule. |
| R1 | 0.6 | On `rows+portfolio`, the route length ratio of `refine` is from 0.85 to 0.97. |
| R2 | 0.65 | On `maxrects-cp+corners`, the ratio of `refine` is higher than on `rows+portfolio`, because the boxes have less room. |
| R3 | 0.7 | On the two bases, the crossings ratio of `refine` is from 0.99 to 1.00. |
| R4 | 0.7 | `refine` is equal to its base by the pick rule on half of the inputs or more, because no level of the rule reads the route length. |
| L1 | 0.7 | On `rows+portfolio`, the route length ratio of `pull` is 0.95 or less. |
| L2 | 0.55 | On `maxrects-cp+corners`, `pull` wins on more inputs by the pick rule than it loses. |
| L3 | 0.6 | On the two bases, the route length ratio of `pull` is higher than the ratio of `wire`, because `pull` changes no order. |
| A1 | 0.6 | On the two bases, `align` has a lower `route.turn.mean` ratio than `wire`. |
| A2 | 0.4 | On the two bases, the `route.turn.mean` ratio of `align` is 0.95 or less. |
| A3 | 0.65 | On the two bases, `align` has a higher route length ratio than `wire`. |
| M1 | 0.75 | The held-out R² of the proxy is higher than the R² of `wire` alone. |
| M2 | 0.5 | On the two bases, `proxy` has a lower route length ratio than `wire`. |
| M3 | 0.55 | On the two bases, `proxy` has a lower crossings ratio than `wire`. |
| O1 | 0.5 | On `maxrects-cp+corners`, `objective` has a lower route length ratio than `wire`. |
| O2 | 0.4 | On the two bases, `objective` has a lower route length ratio than `proxy`. |
| O3 | 0.6 | The search gives an objective with three terms or fewer on all the families. |
| Y1 | 0.75 | On `maxrects-cp+corners`, the route length ratio of `physics-stress` is 0.85 or less. |
| Y2 | 0.5 | On `maxrects-cp+corners`, `physics-stress` has a lower route length ratio than `wire`. |
| Y3 | 0.35 | On `maxrects-cp+corners`, each of the six methods has a lower gap CV than its base on 80 % of the inputs. |
| Y4 | 0.6 | `physics-room` has a lower crossings ratio than `physics-stress` on the two bases. |
| Y5 | 0.45 | With the warm start of `stress`, the median move is under half of the median move with the cold start. |

The author of the predictions M and O saw a short training on 11 small inputs first. The author of the predictions L, A and Y saw the energy terms of the 40 inputs first, and the routes of one small input. The claims Y3 and Y5 are older than the code.

The author of the predictions of `refine` saw the route lengths of 26 small layouts before the predictions.
