# The cost of sampled wrappers

A wrapper is an option of the stage `combine` of `packSpace`. It takes one packer or more as its members. Some wrappers choose between members, for example `portfolio`. Others change the layout or pack many times, for example `anneal`, `genetic` and `tabu`.

The bench runs wrappers only as named configs, for example `anneal-maxrects-bl-k16`. A sampled wrapper is a config that the sweep draws from the space, with its own members and params. This document reads the cost of such configs, and gives the plan for when they enter the sweep.

## The read

```sh
cd packages/joint
node scripts/wrapper-cost.ts --out data/wrapper-cost.json
```

- The sample has 12 configs for each of the 15 wrappers. `enumerateSpace` draws them with a seed.
- The inputs are 6 inputs of `joint-v2` with 100 boxes or fewer, with edges and with no obstacle.
- **Refused:** a config is refused on an input when `packConfig` throws.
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
