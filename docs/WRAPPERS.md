# The cost of sampled wrappers

A wrapper is an option of the stage `combine` of `packSpace`. It takes one packer or more as its members. Some wrappers choose between members, for example `portfolio`. Others change the layout or pack many times, for example `anneal`, `genetic` and `tabu`.

The bench runs wrappers only as named configs, for example `anneal-maxrects-bl-k16`. A sampled wrapper is a config that the sweep draws from the space, with its own members and params. This document reads the cost of such configs, and gives the plan for when they enter the sweep.

## The read

```sh
cd packages/joint
node scripts/wrapper-cost.ts --out data/wrapper-cost.json
node scripts/wrapper-cost.ts --out data/wrapper-cost-k16.json --packs 16
node scripts/wrapper-cost.ts --out data/wrapper-cost-limits.json --limits
```

- The sample has 12 configs for each of the 15 wrappers. `enumerateSpace` draws them with a seed.
- The inputs are 6 inputs of `joint-v2` with 100 boxes or fewer, with edges and with no obstacle.
- **Refused:** a config is refused on an input when `packConfig` throws. It is also refused when its first member alone throws, because the factor then has no base.
- **Packs:** the count of the packs of the member, from the trace of the output. It does not depend on the computer.
- **Pack factor:** the time of the wrapper divided by the time of its first member alone. Each time is the smallest of 3 runs.
- **Pair factor:** the same quotient, with the time of one route and its measures added to both parts. The route is the router `corners` on the layout of `rows`. The plan of a night pays this factor.

The times come from one computer with other work on it, so a factor is approximate. The counts of the refusals and of the packs are exact.

## The predictions

Git has these predictions in a commit before the read. The author saw one run of 45 configs on one input before the predictions. It refused more than half of them. After the predictions, a test of the script ran 30 configs on the 6 inputs. No prediction changed after it.

| Id | Confidence | Claim |
| --- | --- | --- |
| C1 | 0.75 | From 40 to 65 % of the sampled configs run on no input. |
| C2 | 0.7 | The median count of the packs of the wrappers with a pack loop is 32 or less. |
| C3 | 0.6 | The mean pack factor of the wrappers with a pack loop is 15 or more. |
| C4 | 0.6 | The median pair factor over all configs that run is 2 or less. |
| C5 | 0.55 | The most expensive tenth of the configs has half of the sum of the pair factors, or more. |
| C6 | 0.5 | With a cap of 16 packs, the mean pair factor is 3 or less. |

The wrappers with a pack loop are `restarts`, `ruin-recreate`, `anneal`, `genetic` and `tabu`.

Since `packing` 0.21, the space has 8 more pack loops: `climb`, `threshold`, `record`, `late`, `grasp`, `reactive-grasp`, `ils` and `vns`. The cap of 16 packs holds for them too. A test fails when a new wrapper with `iterations` has no cap. The read below does not have them.

## The result

The read of 2026-12-22 has `packing` 0.20.0 and `highways` 0.20.0. The columns with two numbers give the median and the largest value over the configs that run.

| Wrapper | Configs that run | Packs | Pack factor | Pair factor | Pair factor with the limits |
| --- | --- | --- | --- | --- | --- |
| `portfolio` | 0 of 12 |  |  |  |  |
| `cell-portfolio` | 12 of 12 |  | 18.51, 27.69 | 1.385, 1.473 | 1.167, 1.274 |
| `select` | 1 of 12 |  | 1.169, 1.169 | 1.023, 1.023 | 1.008, 1.008 |
| `aspect-fit` | 6 of 12 |  | 2.203, 3.83 | 1.034, 1.061 | 1.01, 1.046 |
| `restarts` | 4 of 12 | 2, 85 | 6.889, 184.4 | 1.12, 3.52 | 1.014, 1.117 |
| `bbox` | 5 of 12 |  | 1.415, 1.866 | 1.007, 1.014 | 1.002, 1.016 |
| `ruin-recreate` | 2 of 12 | 26.5, 44 | 24.45, 37.94 | 1.397, 1.641 | 1.14, 1.226 |
| `overlap-min` | 8 of 12 |  | 162.3, 3755 | 2.22, 21.15 | 1.151, 1.393 |
| `anneal` | 2 of 12 | 5.5, 9 | 9.721, 14.34 | 1.069, 1.125 | 1.025, 1.039 |
| `genetic` | 3 of 12 | 2, 20 | 5.979, 20.96 | 1.027, 1.041 | 1.007, 1.026 |
| `tabu` | 4 of 12 | 100, 234 | 111.1, 450.6 | 1.794, 3.136 | 1.072, 1.112 |
| `relax` | 4 of 12 |  | 5.466, 5.925 | 1.099, 1.125 | 1.005, 1.008 |
| `relax-pull` | 3 of 12 |  | 3.767, 5.802 | 1.025, 1.034 | 1.005, 1.005 |
| `force` | 5 of 12 |  | 27.29, 41.53 | 1.089, 1.202 | 1.038, 1.069 |
| `side-anchors` | 8 of 12 |  | 9.423, 12.39 | 1.012, 1.022 | 1.005, 1.01 |

The three reads over all configs that run:

| Read | Mean pack factor, pack loops | Median pair factor | Mean pair factor | 90 % quantile | Largest | Share of the top tenth |
| --- | --- | --- | --- | --- | --- | --- |
| As sampled | 65.17 | 1.105 | 1.685 | 2.199 | 21.15 | 38 % |
| Cap of 16 packs | 15.83 | 1.073 | 1.413 | 1.404 | 13.23 | 30 % |
| All limits of the sweep | 15.35 | 1.026 | 1.066 | 1.183 | 1.393 | 12 % |

- **The refusals are the problem, not the time.** 113 of the 180 configs (63 %) run on no input.
- 85 of these 113 have a member that is not in the registry of `packing`, for example `near-rects` or `treemap`. The space permits such a member, and the composite refuses it.
- 24 have a member that packs only circles, and 4 have a member with an unsupported dimension.
- No sampled `portfolio` runs. Each of them has a member with one of these faults.
- **`overlap-min` is the expensive wrapper.** Its param `iterations` counts steps, to 65,536. One config took 3,755 times the time of its member.
- The mean pack factor of the pack loops is 65.17, but their mean pair factor is 1.511. On these small inputs, the route takes most of the time.

### The score of the predictions

| Id | Confidence | Read | Result |
| --- | --- | --- | --- |
| C1 | 0.75 | 63 % refused | Yes |
| C2 | 0.7 | 9 packs | Yes |
| C3 | 0.6 | 65.17 | Yes |
| C4 | 0.6 | 1.105 | Yes |
| C5 | 0.55 | 38 % | No |
| C6 | 0.5 | 1.413 | Yes |

5 of 6 are yes, and the sum of the confidences is 3.7.

### The limits of the read

- The largest input has 100 boxes. At 1,000 boxes, the share of the pack in a pair is different.
- The named configs with 16 packs show this. In the records of a night, their factor is 2.7 to 3.7 (`data/config-cost.json`), and here the pair factor stays below 1.7.
- Thus the plan of a night uses the factors of the night (`wrapperFactor`), not the factors of this read.
- The read gives the cost only. It has no score, so it does not tell if a sampled wrapper is better than a named one.

## The plan for when they enter

**They can enter after the switch to the engine spaces** ("The switch to the engine spaces" of `docs/SWEEP.md`). `JOINT_SPACE` has no stage `combine`, so a wrapper had no point before the switch. The cost does not hold them back.

| Step | State |
| --- | --- |
| 1. The limits: 16 packs, 1,024 steps of `overlap-min`, no limit of the time | Done: `limitWrapper` |
| 2. The probe: a config that refuses a small input does not enter | Done: `enteringWrappers` |
| 3. The planned cost of a sampled wrapper | Done: `jobCost` multiplies by `wrapperFactor` |
| 4. The switch of the sweep to the engine spaces | Done: `SWEEP_SPACE` is `engines` |
| 5. The first round of the new epoch takes `enteringWrappers` with 1 config for each wrapper | Open: no command calls `enteringWrappers`, so no night has a sampled wrapper |
| 6. The composites of `packing` accept each member that the space permits | Open: a change in `packing` |

- Step 5 adds 15 configs or fewer to one round. The race then holds or drops them as each other config.
- From the second night, the sample takes a wrapper only when it passes the steps 1 and 2.
- **The stop rule:** compare the real minutes with the planned minutes of the wrapper configs after 3 nights. When the ratio is above 2, no new wrapper enters until a fit of the factors has their records.
- Step 6 does not hold the entry. It removes 85 of the 113 refusals, so the sample then covers the members that it does not reach at this time.
- The limit of the time (`limitTime`) stays off. With it, the output depends on the computer, and the check "same twice" can fail.
