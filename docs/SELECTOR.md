# The learned selector over the pair

The selector picks one config of the joint space for each input, before the pack. A config is a packer, a router and a lane mode. The selector learns from the scores of the sweep. The module is `packages/joint/src/selector.ts`.

The learned select rule of `docs/JOINT-BENCH.md` is a different step: it picks one of two packers inside the strategy `select`. The selector here picks from each config with a score on each headline input.

## The method

1. `selectorFeatures` reads 12 numbers from the input. They tell the counts, the sizes, the gap, the container, the groups, the ports and the shape of the graph. It needs no pack and no route.
2. A greedy step picks the members: each step adds the config that raises the mean of the best score of each training input most.
3. For a new input, the selector takes the `k` nearest training inputs. The estimate of a member is its mean score there, with the mean of all training inputs as `shrink` more inputs. The member with the best estimate is the pick.
4. The count of members, `k` and `shrink` come from folds inside the training data. A selector with 1 member is the best single config, so the learner can refuse to select.

## The read

The folds hold out whole specs, so no seed of a test spec is in the training data. There are 5 folds, and 10 different splits. The score of an input is the mean over the splits. The read compares the selector with these references:

- The sequential baseline: `rows+portfolio`, the pack and then the route with no lanes.
- The incumbent of the race of the sweep.
- The best single config of the same training data.
- The best config of each input. No selector can be better on these configs.

The intervals sample the specs at 95 %. The p values are a sign-flip test over the specs with the correction of Holm for the 3 comparisons.

## The predictions

The author wrote these predictions before the first run on the state of 2026-12-21. Git has the predictions and the results in one commit, so its history does not prove the order. The efficacy maps were known: no region of one feature wins over the best single config there.

| Id | Prediction | p | Result |
| --- | --- | --- | --- |
| X1 | The interval of the gain over the best single config is above 0 | 0.25 | yes, 0.028 [0.003, 0.057] |
| X2 | The selector closes less than 25 % of the distance from the best single config to the best config of each input | 0.80 | yes, 21 % |
| X3 | The interval of the gain over the sequential baseline is above 0 | 0.65 | yes, 0.208 [0.156, 0.264] |
| X4 | The selector has fewer misses than the best single config | 0.55 | yes, 14.9 % and 16.1 % |

## The result

The state of 2026-12-21 has 147 configs on 222 inputs of 74 specs. The engines are `packing` 0.20.0 and `highways` 0.20.0.

| Reference | Its score | Gain of the selector | p, corrected |
| --- | --- | --- | --- |
| Sequential baseline | 0.233 | 0.208 [0.156, 0.264] | 0.0003 |
| Incumbent | 0.329 | 0.111 [0.068, 0.155] | 0.0003 |
| Best single config of the training data | 0.413 | 0.028 [0.003, 0.057] | 0.052 |
| Best config of each input | 0.542 | -0.102 | |

- The held-out score of the selector is 0.441. Most of its gain over the first two references comes from a better single config, and not from the choice for each input.
- The gain over the best single config is small. Its interval is above 0, but its corrected p is 0.052. Two other seeds of the folds give 0.033 and 0.036, with p 0.025 and 0.005.
- A control moves the features to other specs. Then the gain is -0.005 in each of 3 runs, so the gain comes from the features and not from the method.
- The selector of all data has 8 members, 40 neighbors and a `shrink` of 5. It picks `maxrects-blsf+corners` for 104 of 222 inputs, and the best single config for 54.
- 98 % of the training runs chose a selector with more than one member.

So the choice for each input has a small value on this corpus. The efficacy maps found no win in a region of one feature, because each region needs its own proof. The selector uses 12 features together and has one test.

## Each night

The command `summarize` of the sweep reads the selector again after each night. It writes `epochs/<epoch>/selector.json` on the branch `sweep-data` and one line on the page of the night. A new epoch starts with few configs, so its first nights have no read.

```text
node scripts/selector.ts <state.json> <out file>
```

The corpus has 74 specs. The read does not tell the gain on inputs that are not like the corpus. A default changes only after a read on new specs, for example on `joint-v3`.
