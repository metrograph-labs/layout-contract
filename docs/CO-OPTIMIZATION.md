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
- An arm wins on an input when its layout is better by the levels of the pick rule: the hard breaks, the overflow, the fill, the spill, then the crossings.
- A family of inputs is the unit of the statistics. The p value is a sign test over the families, with the correction of Holm over all bases and arms.
- A ratio is the geometric mean over the families of the arm divided by its base, with a 95 % interval. Below 1 is shorter or fewer. For the fill, above 1 is better.

## The arms

### The estimate of the routes

The arms `wire` and `wire-order` put two terms in the energy: `wire` and `crossings`. The term `wire` is the mean Manhattan distance between the centers of the two ends of an edge. It is an estimate of the route length, and no router runs.

- `wire` moves the boxes of the packer with the local moves.
- `wire-order` changes the order of the boxes and packs again with `maxrects`. Thus each layout comes from the packer.

## The predictions

Each prediction was in this file before the first run of its arm.

| Id | Confidence | Claim |
| --- | --- | --- |
| W1 | 0.65 | On `rows+portfolio`, the arm `wire` has a route length ratio of 0.90 or less. |
| W2 | 0.55 | On `maxrects-cp+corners`, the ratio of `wire` is from 0.80 to 0.97. |
| W3 | 0.4 | On `maxrects-cp+corners`, `wire-order` has a lower route length ratio than `wire`. |
| W4 | 0.35 | On `rows+portfolio`, `wire` wins by the pick rule with a corrected p below 0.05. |
| W5 | 0.45 | No arm of the two has more hard breaks than its base, summed over the inputs. |
