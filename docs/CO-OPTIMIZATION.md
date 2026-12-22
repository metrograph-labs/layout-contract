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

### The pass over the boxes and the bends

The arm `refine` starts after the route. `refineLayout` moves the boxes and the bend points of the routed pair together, and no router runs again. It can refine the layout of any pair.

- The routes act as rubber bands: each move makes the sum of the route lengths smaller.
- The order rules are the rules of `compactLayout` ([JOINT-BENCH.md](JOINT-BENCH.md)). Each part of a route stays on its side of each box and of each other part. So the crossings of the route stay, and no route gets a new bend.
- The hull of the boxes does not grow. A part that touches its limit pushes the next part.
- `compactLayout` has a different goal: a small hull. The refinement moves a box away from the wall when its routes get shorter.
- A dense layout has no room for a move, so the pass then gives the layout of the pair.
- The pass does not take a container with a shape, a box in another box, or a layout above the limit of the compaction.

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

The author of the predictions of `refine` saw the route lengths of 26 small layouts before the predictions.

The result is yes for 12 of the 20 claims. The sum of the confidences is 10.6.

## The result

The data is `packages/joint/data/co-arms.json`. It has 30 inputs with one seed each, and 4,000 steps for each arm with local moves. The engines are `packing` 0.20.0 and `highways` 0.20.0.

| Base | Arm | Better, worse, equal | p, corrected | Hard breaks: base, arm | Fill ratio | Route length ratio | Crossings ratio |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `rows+portfolio` | `wire` | 16, 9, 5 | 1 | 516, 463 | 0.92 [0.86, 0.97] | 0.56 [0.45, 0.69] | 0.50 [0.36, 0.67] |
| `rows+portfolio` | `wire-order` | 9, 6, 15 | 1 | 516, 472 | 0.94 [0.84, 1.04] | 0.68 [0.55, 0.82] | 0.64 [0.51, 0.81] |
| `rows+portfolio` | `ports` | 15, 10, 5 | 1 | 516, 466 | 0.92 [0.86, 0.98] | 0.53 [0.42, 0.66] | 0.49 [0.34, 0.66] |
| `rows+portfolio` | `ports-turn` | 15, 11, 4 | 1 | 516, 475 | 0.91 [0.85, 0.97] | 0.52 [0.40, 0.65] | 0.49 [0.34, 0.68] |
| `rows+portfolio` | `demand` | 16, 10, 4 | 1 | 516, 429 | 0.93 [0.88, 0.97] | 0.52 [0.40, 0.67] | 0.48 [0.35, 0.64] |
| `rows+portfolio` | `search` | 26, 0, 4 | below 0.0001 | 516, 258 | 0.94 [0.86, 1.03] | 0.59 [0.41, 0.84] | 0.54 [0.38, 0.73] |
| `rows+portfolio` | `search-routers` | 27, 0, 3 | below 0.0001 | 516, 69 | 1.00 [0.93, 1.05] | 0.74 [0.58, 0.97] | 0.64 [0.46, 0.87] |
| `rows+portfolio` | `refine` | 4, 4, 22 | 1 | 516, 517 | 1.01 [1.00, 1.02] | 0.97 [0.93, 1.00] | 1.00 [1.00, 1.00] |
| `maxrects-cp+corners` | `wire` | 18, 7, 5 | 0.52 | 247, 262 | 0.97 [0.91, 1.02] | 0.50 [0.39, 0.62] | 0.48 [0.37, 0.60] |
| `maxrects-cp+corners` | `wire-order` | 13, 8, 9 | 1 | 247, 301 | 1.04 [0.95, 1.13] | 0.60 [0.49, 0.72] | 0.61 [0.50, 0.74] |
| `maxrects-cp+corners` | `ports` | 17, 9, 4 | 1 | 247, 240 | 0.97 [0.90, 1.02] | 0.47 [0.36, 0.59] | 0.49 [0.39, 0.61] |
| `maxrects-cp+corners` | `ports-turn` | 16, 11, 3 | 1 | 247, 240 | 0.95 [0.88, 1.00] | 0.46 [0.35, 0.59] | 0.50 [0.39, 0.63] |
| `maxrects-cp+corners` | `demand` | 18, 9, 3 | 1 | 247, 252 | 0.95 [0.90, 0.99] | 0.48 [0.36, 0.61] | 0.45 [0.34, 0.58] |
| `maxrects-cp+corners` | `search` | 29, 0, 1 | below 0.0001 | 247, 67 | 1.26 [1.12, 1.44] | 0.57 [0.39, 0.80] | 0.54 [0.38, 0.72] |
| `maxrects-cp+corners` | `search-routers` | 29, 0, 1 | below 0.0001 | 247, 62 | 1.26 [1.12, 1.43] | 0.70 [0.53, 0.92] | 0.70 [0.52, 0.94] |
| `maxrects-cp+corners` | `refine` | 6, 3, 21 | 1 | 247, 248 | 1.01 [1.00, 1.02] | 0.98 [0.95, 1.00] | 1.00 [1.00, 1.00] |

- **The terms of the routes give shorter routes, but no win by the pick rule.** The arms `wire`, `ports` and `demand` make the routes approximately half as long, with half of the crossings. The fill goes down 3 to 8 %. The pick rule reads the hard breaks and the fill before the crossings, and it does not read the route length.
- **The joint search wins on almost each input.** On `maxrects-cp+corners`, the fill is 26 % higher, and the routes are 43 % shorter. The hard breaks go from 247 to 67. A try stays only when the pick rule calls it better, so the search cannot lose.
- **The joint search uses 40 packs and 40 routes for each input, and its base uses one of each.** This read has no sequential arm with the same count of tries. So it does not tell how much of the gain comes from the tries alone.
- **The choice of the router helps one base.** On `rows+portfolio`, the hard breaks are 69 with the choice and 258 without it. On `maxrects-cp+corners`, the two arms are almost equal, and the routes are longer with the choice.
- **A turn of a box adds little to the ports.** The two arms with ports have almost the same ratios.
- **The refinement gives 2 to 3 % shorter routes with the same crossings.** Most layouts are too dense for a large move. In 4 results, one edge more is above the cap of the stretch. The cap compares the route length with the direct distance, and that distance gets shorter too.

A default does not change from this read. The read has one seed and 30 families, and the arms are not pairs of the bench.
