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

### The joint search

`searchJoint` has the router in the loop. A try chooses the packer of the start, the moves with their weights, and the router. Then it routes the boxes and scores the drawn layout with the joint measures.

- The search is the genetic search `evolve` of `strategy-search`. Its objectives are the hard breaks, the fill and the route length.
- The budget is a count of tries, so the same input gives the same layout. `limitMs` adds a time budget for a caller with a clock. After it, no more try starts.
- The sequential pair is the first layout. A try replaces the best layout only when the pick rule calls it better, so the result is not worse at any time.
- The arm `search` keeps the router of its base. The arm `search-routers` also chooses between the routers `corners` and `streets`. Each arm has 40 tries.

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
