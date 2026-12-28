# The atlas of the joint space

The atlas joins the results of the joint sweep into one file for each epoch. It tells what each strategy does on each input region, which choice makes a difference, and which regions are solved. The module `packages/joint/src/atlas.ts` makes it, and the site shows it.

## The file

The command `summarize` of the sweep writes `epochs/<epoch>/atlas.json` on the branch `sweep-data` after each night. The schema is `joint-atlas/1`. `readAtlas` of `atlas-file.ts` reads it, also in a browser, and examines each proof again.

| Field | Content |
| --- | --- |
| `strategies` | Each option of each stage: its best config, the mean score, the response to each feature value, and the theory |
| `steps` | The change of the score when one choice of a config changes and all other choices stay |
| `sensitivity` | The share of the variance of the score that each stage explains alone |
| `regions` | Each region: the leader, the margin, the confidence, the bounds, the misses, the leader of each night and the proof |
| `solved` | The count of the solved regions, and the share of the specs in one or more of them |
| `brokenBounds` | The count of the inputs with a score above their bound. A count above 0 is a fault of the bound or of the measure |

Only a config with a value on each headline input is in the atlas. The mean of a region is the mean over its specs, so each spec has the same weight. Each interval is a bootstrap over the specs at 95 %. The intervals of the steps have no correction for many tests, so a step is a description and not a proof.

## The theory of a strategy

`packages/joint/data/theory.json` has one row for each pack entry and each router of the joint space. A test fails when an option has no row. An epoch of the engine spaces reads the same rows, by the name of its placement, routing or combine option. Many options of these spaces have no row, and then the atlas gives no theory. Each row has the method, its cost and its guarantee. Each claim has a basis:

- `engine`: the code or the text of the engine states it.
- `method`: the publication of the method states it. Nobody proved it for the code of the engine.
- `none`: no known fact.

## The bounds

| Measure | Bound | Limit |
| --- | --- | --- |
| `sweep.score` | The area of the boxes over the least area of their hull, from `objectiveBound` of `packing` | It is 1 for an input with groups, box shapes or an overflow |
| `joint.route.length` | The gap of the input, for each edge between two boxes | It is weak, and the state has lengths of the baseline arm only |
| misses | 0 | |

Only the score is part of the proof. The score is the fill, and 0 for a layout that does not reach the floor. So it holds the fill and the misses in one number.

## A solved region

The atlas uses the rule of `docs/SOLVED.md` with these limits:

- By a bound: the leader is within 0.005 of the bound of the score. This is the smallest effect that the race of the sweep can see.
- By weeks: the same config leads for 4 weeks, with a read on 7 days or less.

A region needs 12 specs or more for a leader. The reads go from one epoch to the next, because the id of a config does not change with an engine release. The sweep still measures a solved region. The mark tells where more search has little use, and it does not change the plan of a night.

The leader can win by a small margin. So read the confidence with the proof by weeks. It is the share of the bootstrap samples with the same leader.

## The first reading

The state of the night 2026-12-21 has 147 configs on 74 specs. `data/atlas-reads.json` has the leaders of 43 nights, from the history of the branch.

- No region of the 56 is solved, and 26 regions have fewer than 12 specs.
- The smallest distance to the bound is approximately 0.25, so no region is near a proof by a bound.
- The leader of all inputs leads since 2026-12-07. Its confidence is 48 %. With the same leader, a proof by weeks is possible from 2027-01-04.
- No score is above its bound.
- The router explains 28 % of the variance, the lanes 12 %, and the interval of the packer holds 0.
- From `corners` to `trunks`, the score falls by 0.10. From 1 round of iteration to 3 rounds, it increases by 0.017.

## Commands

```text
node scripts/atlas.ts <state.json> <out file> [atlas.json of the night before]
node scripts/atlas.ts --reads <out file> [ref]
```

The second command reads each night of the branch `sweep-data` from git. It made `data/atlas-reads.json`, and the first atlas of the sweep starts from this file.
