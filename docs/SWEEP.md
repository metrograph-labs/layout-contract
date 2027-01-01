# The nightly sweep

The workflow `sweep.yml` searches the joint strategy space each night (roadmap item L35). Its records feed the efficacy maps (L36), the atlas (L44) and the measured gain of each joint idea.

- The sweep uses the runner of the joint benchmark. `docs/JOINT-BENCH.md` tells the runner, the measures and the cost model.
- The sweep runs only in CI. The times of a local computer are not correct.

## The prediction for the first night

The first night scores these claims. The summary of the night (`night.md`, and the summary of the job `summarize`) gives each fact.

| Id | Claim | Confidence |
|---|---|---|
| S1 | Each shard of the 2 rounds ends in less than 45 real minutes. | 0.85 |
| S2 | The 2 rounds screen from 220 to 350 new configs. | 0.8 |
| S3 | The verdict "worse" drops from 50% to 85% of the raced configs. | 0.55 |
| S4 | The incumbent misses the reference floor on 22 or fewer of the 222 headline inputs. | 0.85 |
| S5 | `rows+portfolio` misses the reference floor on 120 to 145 of the 222 headline inputs. | 0.45 |
| S6 | At least 1 raced config gets the label "better" against the incumbent. | 0.35 |
| S7 | The real minutes of all shards are within 25% of the planned minutes. | 0.7 |

S3, S5 and S6 are the risky claims.

- S1: the plan gives each shard approximately 30 minutes. L13 had 31.5 real minutes against 31.0 planned minutes for the most costly shard.
- S3: most random configs have a weak pack entry or a weak router. But the screen has only 1 seed of each spec, so the verdict can give "no verdict" to many of them.
- S4: the floor of 3 configs is not higher than the floor of the 148 pairs of L13. The incumbent missed that floor on 22 inputs.
- S5: `rows+portfolio` packs without a search. Thus its overflow is often larger than the overflow of the incumbent.
- S2: the local plan screens 144 new configs in each round. An iteration config costs up to 10 pairs, so the count changes with the sample.
- S6: the lane params of the sample differ from the defaults of L13. A larger clearance or cap can give more fill, but the screen is small.
- S7: a unit of the sweep has random configs. They share fewer packs than the pairs of the bench, so the real cost can be higher than the plan.

## The joint space

`packages/joint/src/space.ts` makes the joint space `JOINT_SPACE` from 3 parts:

1. `benchPackSpace()`: the engine `packing` with the stage `entry`. Its options are the 13 pack entries of the runner.
2. `benchRouteSpace()`: the engine `highways` with the stage `router`. Its options are the 15 routers of the runner (`ROUTERS`).
3. `laneSpace()`: the engine `lanes` with the optional stage `mode`. Its options are `max`, `sides` and `iter`.

The options `max` and `sides` are the lane pairs of L13. They have the params of `LANE_PARAMS`:

| Param | Values | Default | Use |
|---|---|---|---|
| `passes` | 1 to 3 | 1 | The count of the lane passes |
| `clearance` | 2 to 10 | 5 | The clearance of the lane need `clearance + space * (k - 1)` |
| `space` | 2 to 8 | 4 | The space of each more route in a lane |
| `cap` | 1 to 16 | 8 | The largest count of routes in one lane |

The option `iter` is the iteration of L11: place, route and place again. Its one param `rounds` is the round cap, from 1 to 3, with the default 3 (`ITER_PARAMS`). It uses the default lane options.

`jointSpace(pack, route, options)` joins the parts with `productSpace`, and adds the stage `lanes.mode`. The version of the space is `bench-3`.

- Version `bench-1` did not have the option `iter`.
- Version `bench-2` had 10 routers, 130 pairs and 166 named configs.
- Version `bench-3` adds the 5 highway strategies of wave 3 of `highways` 0.9.1 as routers (`HIGHWAY_ROUTERS`): `steiner`, `gaps`, `streets`, `search` and `interchanges`. Each strategy makes a plan of highways, and `follow` routes it.

The counts of version `bench-3`:

- The space has 231 named configs: the 195 pairs, the 18 lane pairs of L13 and the 18 iteration pairs of L11. A named config runs with the pair id of the bench.
- `spaceSize(JOINT_SPACE, { levels: 3 })` gives the base 32370 and the meta 0: 195 × (1 + 2 × 3⁴ + 3).
- `spaceSize(JOINT_SPACE, { levels: 1 })` gives 780, and the levels 2 give 6825.
- The full integer grid has approximately 1180000 configs: 195 × (1 + 2 × 3024 + 3).
- The lane pairs and the iteration pairs do not change. They use only the routers `corners` and `portfolio`.

`configRun(config, space, adapter)` gives the run of a config. The run has the pack entry, the router, a lane entry or an iteration entry, and the counts. A `JointAdapter` reads the pack entry and the router of a config. `BENCH_ADAPTER` reads the stages `packing.entry` and `highways.router`.

- A lane config with the default params gets the lane id of L13, for example `lanes-sides.maxrects-cp.corners`.
- A lane config with other params gets a lane id with the first 8 digits of its config id. Thus 2 configs of one unit do not share a lane id.

### The switch to the engine spaces

The bench parts are local copies of the bench options. Both engines publish their spaces, and a night can search them by name. Since the switch, each night searches the product of `packSpace`, `routeSpace` and the lane part.

1. Done: `engineJointSpace()` of `engine-space.ts` gives the joint space of the two engine spaces.
2. Done: `engineAdapter()` gives the pack entry and the router of a config of this space.
3. Done: `sweep-space.ts` gives a sweep its space by name. `bench` is `JOINT_SPACE`, and `engines` is the space of step 1 with the adapter of step 2.
4. Done: one night on the engines in CI, with the input `space` of `sweep.yml`. Such a run does not push to the branch `sweep-data`.
5. Done: `SWEEP_SPACE` is `engines`. This one value is the switch, and the next night starts a new epoch.

**The trial night.** The night of step 4 is run `52772926929` of 2026-12-30, on `packing` 0.22.1 and `highways` 0.24.2. It ended with success. The values of the scheduled night of the same date (`52732199531`) are beside it:

| Value | Engine spaces | Bench space |
| --- | --- | --- |
| Configs of round 1 and round 2 | 148 and 401 | 49 and 12 |
| Shards of round 1 and round 2 | 9 and 11 | 6 and 8 |
| Wall minutes of the two rounds | 181 | 112 |
| Pairs with a value | 53,906 | 4,141 |
| Skipped records in these values | 45,590 | 0 |
| Planned pairs with no record | 2,250 | 0 |

- 85% of the values are skips. In the probe below, most packers refuse a container of free area. A skip gives the score 0. A later draw reads what a config packs (section "The draw reads what a config packs").
- 4 shards stopped at their time limit. The 2,250 pairs with no record are all from round 2.
- The race dropped 144 of 145 configs.

The epoch of the switch gives no value for the gain of the space, because the space changed.

How a night knows its space:

- The name of the epoch ends with the version of its space: `BENCH_SPACE_VERSION` or `ENGINE_SPACE_VERSION`. `spaceOfState` reads it, so each later command and each page use the space of the epoch.
- An epoch of the engines takes no value from an epoch of the bench. The carry refuses it, because the two states have different fingerprints.
- `plan` refuses a space with no config for a name of the baseline arm. The arm has 2 pairs with the router `portfolio`. That router has a point in `routeSpace` from `highways` 0.23.2.
- A space with constraints uses the draw `walk` (`drawOf`), and it refuses a Saltelli design. A design mixes the stages of two configs, and a constraint does not permit each mix.
- The atlas, `scripts/sensitivity.ts` and `scripts/fit-config-cost.ts` read the space from the name of the epoch. On an epoch of the engines, the group of the packer is the stage `packing.combine` or `packing.placement`. The group of the router is the stage `highways.combine` or `highways.routing`.
- The coverage surrogate needs a Saltelli design, so it refuses an epoch of the engines. The page of the night and the coverage section of the site then give the reason, and the trend has no record of the night. `scripts/surrogate.ts` writes this reason to `surrogate.md` and an empty `surrogate.json`, and it ends with success. Thus the weekly workflow `surrogate-pairs.yml` does not fail on such an epoch.

The facts of the space:

- With `packing` 0.20.0 and `highways` 0.20.0, the space had 7,641 pack points, 1,016,275,071,962 route points and 166 lane options, with 3 levels for each number. The product is approximately 1.3e18.
- Each of the 336 named configs of `JOINT_SPACE` has a point. A test gives each of them the same pair id, lane options and rounds in the two spaces. Thus the old records stay valid for them.
- Before `highways` 0.23.2, the 38 configs with the router `portfolio` had no point. Since 0.23.2, the router is a point of the stage `combine`, with the routes and the node limit of the bench. `configsWithNoPoint()` gives an empty list.
- Most packers of `packSpace` refuse a container of free area. In a probe of 36 drawn configs, no config packed such an input.
- A config with no name in the bench gets the id `cfg-<config id>`. Its run holds its entries (`packEntry`, `routerEntry`), and `entriesOfRuns` gives them to the runner.
- The sampled wrappers of `packSpace` can enter after the switch. The sampler does not draw them, because the step that adds them is open (`docs/WRAPPERS.md`, step 5).
- Draw a sample of the space with `draw: "walk"`. The default draw refuses the space, because its constraints remove most of the points.

The runner has the pack side of step 2 (L148 step 7):

- `configEntry(config, id?)` gives a pack entry with a canonical config of `packSpace`. Its strategy is `CONFIG_PACK`, and it has no options. The default id is `cfg-` and the `configId` of the config.
- `packEntry` packs an entry with a config with `packConfig`, and each other entry with `packWith`. The pack stage of `pairRuns` and the pack probe of the carry use it.
- The record of a pair holds `packStrategy: "config"` and `packOptions: { config }`. Thus the carry compares the config.
- `packSpace` holds no cells. Thus an entry with a config has no cell check before the pack. A refusal of `packConfig` (`UnsupportedCell`, and `UnsupportedShape` with it) gives a skip.
- A test gives the config of 7 registry entries the records of their entry on 4 inputs of `joint-v1`.

The runner also has the router side of step 2:

- `routeConfigEntry(config, id?)` gives a router entry with a canonical config of `routeSpace`. Its router is `CONFIG_ROUTER`, and it has no options.
- `routerOf` routes an entry with a config with `routeConfig`. `routeConfig` does not examine the count of nodes. Thus the router has the node limit of the strategy of the stage `routing`.
- The record of a pair holds `routerStrategy: "config"` and `routerOptions: { config }`.

### The fingerprint of the space

The epoch key has the version of the space, not the space. Thus a change of the space under one version keeps the epoch, and the configs of two spaces go to one state (L133).

- `spaceFingerprint(space)` gives the `outputHash` of the space with the exact numbers. A test of `space.test.ts` pins the pair of `BENCH_SPACE_VERSION` and the fingerprint of `JOINT_SPACE`. A change of the space fails the test, until the version and the pin change together.
- The state of an epoch keeps the fingerprint of its space. Before each plan, `checkStateSpace` gives the fingerprint to a state from before the field. A state with another fingerprint stops the plan.
- PR 157 added the pack entries `rows-graph-bfs` and `maxrects-bl-graph-bfs` on 2026-11-03 and kept `bench-3`. The 3 nights of the epoch `joint-v2_packing-0.4.1_highways-0.10.0_space-bench-3` ran on the space before PR 157, with the fingerprint `730c0332fd30835c`. The epoch `joint-v2_packing-0.6.1_highways-0.13.0_space-bench-3` has only the new space. Thus no epoch has two spaces. But a replay of the epoch of 0.4.1 on the space of today gave only 12 of the 85 configs of its first round.

The stamp of a run of the joint bench also holds the fingerprint (`spaceStamp`). Thus a record of another space does not join a run, also when the two spaces have one version.

## The plan of a night

The date of the night in UTC gives the seed `YYYYMMDD`. Thus a rerun of a night has the same plan. A second run of a date that the state has already does nothing.

| Job | Work | Limit |
|---|---|---|
| `plan` | It reads the state from the branch `sweep-data`, and plans round 1. | 15 minutes |
| `round1` | Each shard runs its units. | 120 minutes |
| `race` | It adds the records of round 1, races the configs and plans round 2. | 20 minutes |
| `round2` | Each shard runs its units. | 120 minutes |
| `summarize` | It adds the records of round 2, and writes the new data tree. | 20 minutes |
| `publish` | It pushes the data tree to the branch `sweep-data`. | 10 minutes |

Round 1 has these jobs, in this order:

1. The baseline arm on each of the 303 inputs: `rows+portfolio`, `select+portfolio` and the incumbent `lanes-sides.maxrects-cp.corners+corners`.
2. The screened configs of earlier nights that do not have the full screen. The config with the oldest record goes first, while the budget lasts.
3. New configs on the screen, while the budget lasts.

The screen is seed 1 of each of the 101 specs. The budget of a round is `max-shards × target-minutes × 0.9` minutes. Round 1 subtracts the cost of the steps 1 and 2.

Round 2 has these jobs, in this order:

1. The configs that are alive after the race, on the inputs that they do not have. The config with the oldest record goes first, and then the config with the best mean.
2. New configs on the screen with the rest of the budget. Their seed is `2 × YYYYMMDD + 1`.

The plan of a round:

1. The cost of a job is `plannedCost(spec, boxes, edges, pairs, passes)` of the cost model. A plain config or a lane config has 1 pair.
2. An iteration config has 1 pair and the cost of its chain: `iterPlanPairs`, 3 pairs for each round. Thus `iter` with 3 rounds costs 10 pairs.
3. `unitsOf` joins the jobs of one input into units. The cost of a unit is at most a quarter of the target.
4. `planRound` takes `ceil(cost / target)` shards. While the most costly shard is above the target, it adds a shard, up to `max-shards`.
5. `planShards` gives the units to the shards.

The local plan of the first night (2026-10-29) with the defaults gives these numbers. Round 2 comes from fake records of round 1, so its numbers are approximate.

| Round | Configs | New configs | Jobs | Units | Shards | Planned minutes | Most costly shard |
|---|---|---|---|---|---|---|---|
| 1 | 147 | 144 | 15453 | 362 | 18 | 536.8 | 29.8 |
| 2 | 146 | 144 | 14948 | 362 | 19 | 538.0 | 28.6 |

- Round 1 has 26 plain configs, 91 lane configs and 30 iteration configs.
- Each night runs approximately 37 shards of less than 30 planned minutes, and screens approximately 290 new configs.
- The 2 rounds took approximately 180 minutes of wall time with 6 shards at the same time. Since 2026-10-30, `max-parallel` runs 3 shards at the same time. The account runs at most 20 jobs at once for all repos, and a rule gives a heavy workflow 3 of them.
- Since 2027-01-01, `joint-bench.yml` uses 3 slots or less at each time. Its jobs are one chain, and `plan` waits for `smoke` and for `stop-flip`.
- Prediction (p 0.6): a night with 3 shards at once takes 300 to 420 minutes of wall time. The night starts at 03:37 UTC.
- Result: the nights of 2026-10-31 and 2026-11-01 took 671 and 698 minutes, so the prediction is a miss. The real time of a shard was 50 to 55 minutes against a target of 30. One or two shards stopped at the limit of 120 minutes each night.
- 290 configs are approximately 1.3% of the grid of 3 levels. The integer grid is larger, so the coverage grows each night.

### The new configs

`sampleConfigs` gives the new configs of a round:

1. It takes a Latin hypercube sample of `enumerateSpace` with the seed of the night, 8 times larger than the need.
2. It removes the configs that the state has already.
3. It takes the configs with the largest coverage need, one at a time, and adds each to the counts.

The coverage need of a config is the sum of `1 / (1 + count)` over its strata. `strataOf` gives these strata:

- Each stage with its option, for example `packing.entry=rows`. A config without a lane mode has `lanes.mode=none`.
- Each pair of stages, for example `packing.entry=rows&highways.router=corners`.
- Each param in 3 bins of its range, for example `lanes.mode=sides.clearance#1`.

Thus the sample goes first to the options, the pairs and the param bins with the fewest configs.

### The draw reads what a config packs

A packer of the engine space can refuse an input. The runner then writes a skip, and the score is 0. In round 1 of the trial night, 71 of the 148 configs packed no input, and 6 packed each input.

- `plan` (round 1) and `race` (round 2) make a probe of each input of the screen (`packProbes` of `src/pack-accept.ts`). The probe has the container and the obstacles of the input, and its first 2 boxes.
- `acceptedShare` gives the share of the probes that a config packs. Only `UnsupportedCell` is a refusal. Another error counts as a pack, so the night records it.
- `sampleConfigs` takes this function as its option `accepts`. A config with the share 0 does not enter the sample.
- The coverage need of each other config is multiplied by its share. Thus a config that packs more inputs comes earlier.
- Each round prints the mean share of its new configs.

The probe was compared with the 14,645 pairs of that round (run `52772926929`). The check reads each config of the `state.json` of the night with `acceptedShare`, one input at a time. A record with no `skipped` is a pack:

| Night | Probe packs | Probe refuses |
| --- | --- | --- |
| Packed | 2,130 | 0 |
| Refused | 149 | 12,366 |

Thus the probe lost no config that gives a value. The night had `packing` 0.22.1. With 0.22.3, 140 of the 149 pairs pack the whole input. The other 9 are packers with a limit on the count of the items, and a probe of 2 boxes cannot see such a limit.

These plans of round 1 of a new epoch have 9 shards of 30 minutes and at most 400 configs, on `packing` 0.22.3 and `highways` 0.26.0. `planRound1` gave them two times, with and without `accepts`, and a target of 30 minutes with no scale. The shares come from the probe:

| Date of the seed | Draw | New configs | Mean share | Configs that pack no input | Configs that pack each input | Strata |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-30 | Before | 144 | 16% | 31 | 3 | 6,229 |
| 2026-12-30 | With the probe | 132 | 52% | 0 | 33 | 4,720 |
| 2027-01-01 | Before | 145 | 15% | 31 | 2 | 6,223 |
| 2027-01-01 | With the probe | 154 | 48% | 0 | 32 | 5,033 |

Round 2 can take the full 400 configs, as in the trial night. For such a sample with the seed of round 2 of 2026-12-30, the mean share goes from 15% to 37%. The configs that pack no input go from 80 to 0, and the strata from 9,215 to 7,134.

The 0 in the table is the count of the probe. A packer with a limit on the count of the items can still give skips.

An option whose packers refuse each input gets no config, for example a packer for circles. The table of the floors in `night.md` does not count such an option (`refusedOptions`), and the page names it.

The price is the coverage: the new configs of a round reach approximately 20% fewer strata. A config that packs takes more time than a skip, so the shards of such a night run longer. No night has run with this draw.

### The floor per option and the stratum

A walk sample balances only the largest stage. Thus an option of a small stage can get too few configs for a comparison. The joint package gives a floor for each stage, a count for each option and a stratum of the sample. `src/option-floor.ts` has the functions.

- `stageFloors` gives the floor of each stage: the smallest count of configs for each option. The count comes from `optionFloor` of `rigor-statistics`, by the Student t law, with power 0.8 and a family level of 0.05. The family of a stage has one test for each option of the stage.
- The spread is 0.026 and the smallest difference is 0.0339. The read of 2026-12-25 gave both values, on the 1,159 configs of the 21 nights of the epoch `packing-0.20.0_highways-0.20.0`.
- `spreadRead` of `src/option-spread.ts` gives both values. The spread is the residual standard deviation of the additive fit of the options. The difference is half of the range between the quarters of the router effects.
- The floors of the joint space are 20 for `packing.entry`, 19 for `highways.router` and 14 for `lanes.mode`.
- `optionCounts` gives the count of each option beside the uniform count and the floor of its stage. The uniform count is the count of each option if the configs that set the stage have each option equally often.
- With the option `stratum`, the first `round(share * n)` picks of `sampleConfigs` go to the options under their floor. The share of the strategist is 0.25 (`STRATUM_SHARE`).
- The stratum takes the stage nearest to full first: the stage with the smallest sum of `floor - count`. In that stage, the option with the smallest count is the target.
- When the pool has no config with the target option, the stratum draws new configs with the sample option `fixed` of the contract. It skips an option that the contract refuses, for example a meta option.

The same function on the stored epochs gives this table:

| Epoch | Nights | Configs | Spread | Difference | Floors: entry, router, lanes |
| --- | --- | --- | --- | --- | --- |
| `packing-0.4.1_highways-0.10.0` | 3 | 216 | 0.0243 | 0.0389 | 14, 14, 10 |
| `packing-0.20.0_highways-0.20.0`, first 3 nights | 3 | 109 | 0.0244 | 0.0395 | 14, 13, 10 |
| `packing-0.20.0_highways-0.20.0`, all nights | 21 | 1,159 | 0.0260 | 0.0339 | 20, 19, 14 |

A short epoch has few configs for each option. The noise of the effects then makes their range wider, and the floor too low. Thus the values in use come from the long epoch. Each night prints its own read below the table of the floors (`spreadLine`).

Each row of the floor table states its condition: the options of the other stages that its configs can have (`stageConditions`). The function reads the constraints of the space. In `routeSpace`, `levels` occurs only behind the router `sections`, and `plugs` only behind `corners`. The bench space has no constraint, so its rows have the condition "none".

Each night prints the way of each stage to its floor in `night.md` (`floorReach`). The count has the configs of the sample with a record in this epoch.

- The nights to the floor come from the rate of the option with the fewest configs. An option with no config gives no number.
- The expected length of an epoch is the median of the nights of the epochs before it in `index.json`. The configs of an epoch do not count in the next epoch.
- A stage that reaches its floor before that length reads each option. Until then, an option under its floor gives no comparison.
- A stage that does not reach its floor reads families of options. The night gives the size of a family that has the floor at the end of the epoch.
- When two such families do not fit in the stage, the stage reads no comparison in this epoch.

The pin of `src/option-floor.test.ts` reads a `routeDrawSpace` sample of 216 picks with the seed 20261105 and the walk draw, on `highways` 0.23.2:

| Stage | Floor | Smallest count, no stratum | Smallest count, stratum 0.25 |
| --- | --- | --- | --- |
| levels | 14 | 3 | 8 |
| grouping | 17 | 1 | 2 |

Thus 216 picks do not take `levels` to its floor. With 324 picks, the stratum gives each of its options 14 configs or more.

A night does not use the stratum on the joint space. A replay of the epoch `packing-0.4.1` gave this result on 2026-11-06.

- `scripts/stratum-replay.ts` samples each round of each night again, with no stratum and with the stratum. Both arms start from the configs of the epoch before the round. The arm with the stratum takes the configs that fit the screen cost of the other arm.
- The option `picks` of the stratum gives the count of its picks. A night takes only a prefix of its sample, so the replay gives `round(share * taken)`.
- The replay is faithful only with the space before PR 157. That PR added two pack entries and kept the version `bench-3`. `--space-from` takes the file `space.ts` of a commit.
- With no stratum, the replay gave the 216 configs of the 3 nights. The coverage need kept each option near its uniform count. An entry had 11 to 13 configs and a router 12 to 15, with a floor of 14.
- With the stratum, the same budget took 183 configs, and the count of each option fell (7 to 13 for an entry). Only 2 of the 10 best alive configs stayed in the sample of their night.

Thus the stratum costs the race on the joint space and gives no gain. It stays for a walk sample, for example `routeSpace`. There, it lifts the smallest count of `levels` from 3 to 8.

| Arm | Configs | Same as the night | Smallest count, entry | Smallest count, router | Best 10 alive kept |
| --- | --- | --- | --- | --- | --- |
| No stratum | 216 | 216 | 11 | 12 | 10 |
| Stratum 0.25 | 183 | 50 | 7 | 10 | 2 |

### The budget of a night (L81)

Since L81, a night uses its measured cost, a budget of wall time, a rotation and a clean stop.

1. The scale is the median of real minutes over planned minutes of the shards of the last 5 nights. The plan divides the target by the scale, so a shard has `target-minutes` real minutes. A new epoch takes the scale of the epoch with the latest night. The scale of the shards of 2026-11-01 is 1.64.
2. The window of a scheduled night ends at 14:00 UTC. The budget is the time to the end of the window, minus the expected minutes of the gate. The gate counts only on a Sunday (UTC), and only when main changed since the last gate. It is weekly since 2026-12-03, and `gateRunsOn` has its day. A night of another day has the full window. Until 2026-12-22, each night gave the gate its minutes, also with no gate to run. Its expected minutes come from the jobs of the last 3 nightly gates (`gateEstimate`). Each gate gives the larger of its longest job and its job minutes over the lanes, and the estimate is the median. Until 2026-11-05, this number was the median wall time of these gates. Wall time mixes in the wait of a run in its concurrency group, and the old count of lanes. The hard end at 14:00 UTC has a stated cause, the PR hours, with no measure. A read of the queue of PR and release gates by hour decides if it stays.
3. Round 1 gets half of the budget. Round 2 gets the time that is left at the race. A round has at most `lanes × floor(budget / (target + overhead))` shards, with 3 lanes and 6 minutes of setup for each job.
4. A config with no record goes first, and then the config with the oldest record (`ran` of its entry). Thus each config gets a run in some nights. The field `ran` gives the age of each result for the atlas.
5. A shard stops before a unit that does not end 90 minutes after the start of the shard. It keeps the records of the units that it ran. The first unit does not get this stop. The shard file gives `stopped`, the count of the units that ran, and their planned minutes.
   - **The hard deadline (L115).** At 100 minutes, a parent process stops the child of the shard, also in its first unit. This time is 20 minutes under the limit of the job. Each record goes to the file when its pair ends, so the parent keeps each finished pair. It writes a censored row in the shard file. The row has the unit, the input, the configs with no record, a lower bound of the unit's time, and the reason. A child that fails gets the same row, with the reason `child failed`, and the job then fails.
   - **Why this form.** Over the 4 nights of 2026-11-01 to 2026-11-05, 3 of 85 shard jobs ran into the limit of the job with a live process. Each lost its whole shard, 1,057 pairs in all. No shard of those nights lost its work to a death of the runner. A deadline inside the shard ends the first unit too and writes a row. Uploads on an interval do neither. The child is one process for each shard, so a shard has one more process and no new start for each unit.
   - **The limit.** A death of the runner still loses the shard. A censored row is in no value at this time. A finished pair of a stopped unit gives its value.
   - **The flip.** The job `stop-flip` of `joint-bench.yml` starts `scripts/sweep-stop-flip.ts`. It runs a real slow pair as the first unit with a deadline of 2 minutes, and a no-fault copy.
6. The job `publish` runs when a shard was cancelled. Before L81, the implicit `success()` skipped it, so the nights from 2026-10-30 to 2026-11-01 did not reach the branch. The tree of 2026-11-01 came back from the artifact of its run.

The summary scores the cost claim of the plan (see "The cost claim"). The older claim stays beside it in the night record: each shard within 25% of its planned minutes times the scale, at p 0.6. A stopped shard is a miss of that claim. That older claim is no longer the target, because it held on 9 of 47 past shards.

The prediction for the first night with the budget:

| Id | Claim | Confidence |
|---|---|---|
| B1 | No shard of the night stops at the limit of its job. | 0.75 |
| B2 | The job `publish` pushes the night to the branch `sweep-data`. | 0.85 |
| B3 | The night ends before 14:00 UTC, with the gate after it. | 0.55 |
| B4 | At least half of the shards are within 25% of their planned minutes times the scale. | 0.5 |
| B5 | No shard stops at the deadline of 105 minutes. | 0.7 |

- B1 and B5: the scale makes a shard approximately 30 real minutes. The real time of the shards of 2026-11-01 was 0.36 to 3.66 times the plan, so a shard can still take 110 minutes.
- B3 is risky: the budget uses the median gate of 375 minutes, and the gate time also changes with the queue of the runners.
- B4 is risky: the spread of the ratio is large. One scale for all shards does not see which spec is slow.

The result of the night of 2026-11-02 (run [41384329446](https://github.com/metrograph-labs/layout-contract/actions/runs/41384329446)), Brier 0.286:

| Id | Result | Hit |
|---|---|---|
| B1 | All 32 shard jobs end. The longest job takes 112.2 of its 120 minutes. | yes |
| B2 | The job `summarize` fails, so `publish` does not run. | no |
| B3 | The sweep ends at 10:59 UTC. Its gate waits behind a limit run of `memory-probe.yml`, so it ends after 14:00 UTC. | no |
| B4 | 6 of 32 shards are within 25% of their planned minutes times the scale. The Brier score of the cost model is 0.323. | no |
| B5 | No shard stops at the deadline. | yes |

- B2: the cause is a fault in the code, not the budget. In `scripts/sweep.ts`, the constant `COST_CLAIM` came after the code of the commands. Thus `summarize` read it before its initialization. #130 moves it and adds a test of the order. The workflow `sweep-summarize.yml` puts the night on the branch again.
- B3: the gate and the limit run had one concurrency group. The key of the group has the event at this time.
- B4: one scale for all shards does not see which spec is slow. The next cost model gets a scale for each family of specs, from the 32 shards of this night. The next night scores it.
- B4, after the analysis: a scale for each spec did not help. The cost factor of each config helps, so the sweep uses it. "The cost factors of the configs" tells the data.

### The memory of a shard

The nights of 2026-12-25 to 2026-12-28 had 16 shards that ended with a full heap of 6 GB. Six were in round 1 and 10 were in round 2.

**The cause is one config, not the count of the configs.** The routers `sections` and `sections-tree` look for a way through the free cells between the boxes, with one shared search. Some cells have almost no width. In such a cell, the rounding of a sum made a step cost less than nothing. Two cells then named each other as the cell before. The walk back from the end of the way did not stop, and each step added a point to a list.

- A heap snapshot at 450 MB had 5.2 million points in one list, 411 MB with their numbers. Only the stack of the search holds the list.
- One config alone filled a heap of 2.5 GB in approximately 20 seconds. The heap was 73 MB at its start.
- In 15 of the 16 shards, the unit in progress had a config with `sections-tree` left. Shard 12 of round 2 on 2026-12-25 had none. Its last record is `lanes-iter3.maxrects-bssf.straight`, and the next config of the unit is `lanes-iter1.maxrects-blsf.sections`. That config ends with the repair, and it fills a heap of 1 GB without the one line.
- The fault came with the free cells of highways on 2026-12-23. The version 0.24.0 has it too.

The repair is one line: a step costs no less than the state that it comes from. It came first as a patch of the dependency. Since 2026-12-29 the lock file has `highways` 0.24.2, which has the same line, so the patch is gone. The repair changes a cost only where the rounding gave a step under zero. Such a step with no loop can change a route. A sample of 2,902 routes of inputs with 100 boxes or fewer had no change, so the epoch stays. No test repeats this comparison. The two failed units of 2026-12-28 then give all their 10 records, and their shards use 486 MB and 458 MB at most.

**The limit of a unit.** `pairRuns` keeps the packs, the graphs and the routes of an input until it ends. One call for a whole unit thus kept 12 MB to 40 MB more for each config, and a unit has up to 48 configs. `unitRuns` divides a unit into batches. A batch has one pack and 4 lane or iteration configs at most. Its state is free when it ends. The iteration configs of one router stay in one batch when they fit, because they read one chain of rounds.

| Configs of the unit | Growth of the live heap, one call | Growth of the live heap, batches |
| --- | --- | --- |
| 4 | 57.3 MB | 57.3 MB |
| 8 | 103.2 MB | 57.4 MB |

**The gates.** They are in `packages/joint/src/unit-run.test.ts` and `packages/joint/src/sweep-commands.test.ts`:

- The live heap after a collection does not grow when a unit has two times the configs. The test starts the command `run` of `sweep.ts`.
- The live heap of a shard after 100 configs is at most 3 MB more than after 10 configs. Each 10 configs have an input of their own. The growth is 1.1 MB, and it is 8.4 MB when the command keeps its runs.
- The two routers end on a small input that had the loop, in a heap of 256 MB. Without the one line, each of them fills that heap.
- A shard whose process fills its heap keeps each finished record, and its shard file names the unit in progress.

**The stopped shards.** Each row has the finished records and the planned records of a shard, and the units that ended.

| Night | Run | Stopped shards: finished records of planned records (units) |
| --- | --- | --- |
| 2026-12-25 | `51769364309` | Round 2: 0: 335 of 391 (7 of 10), 4: 273 of 298 (7 of 10), 7: 149 of 222 (4 of 8), 10: 335 of 446 (7 of 12), 11: 296 of 332 (7 of 11), 12: 404 of 450 (10 of 13) |
| 2026-12-26 | `51930173416` | Round 1: 0: 264 of 313 (37 of 39), 1: 241 of 336 (34 of 39), 2: 234 of 309 (39 of 43), 4: 229 of 236 (41 of 42), 7: 209 of 312 (35 of 40). Round 2: 2: 295 of 331 (20 of 23), 13: 307 of 348 (22 of 24) |
| 2026-12-27 | `52092445707` | Round 1: 0: 902 of 973 (300 of 303) |
| 2026-12-28 | `52283089008` | Round 2: 1: 401 of 455 (95 of 101), 2: 429 of 485 (93 of 102) |

**The replay of the stopped shards.** The 16 shards stopped on 6 inputs, each with 1000 boxes. All configs with one of the two routers that the stopped units had left ran again on 2026-12-30. The list also had the first config that each shard had left. With `highways` 0.24.2, each of the 51 pairs of a config and an input ends in a heap of 1 GB. The process used 504 MB at most.

To repeat it, download the artifacts `sweep-night-<round>` and `sweep-records-<round>-<shard>` of the run. The field `censored` of the shard file has the configs that were left. Write a plan with these configs, and give it to the command `run` with `--max-old-space-size=1000`. To see the fault, replace `Math.max(sum, cost[from])` with `sum` in `build/free-space.js` of `highways`.

**A shard of round 2.** This is the live heap of shard 2 of round 2 of 2026-12-28, with the plan of that night. From 20 to 60 configs, the compiled code of the engine is 3.6 MB of the growth.

| Configs | 20 | 60 | 100 | 200 |
| --- | --- | --- | --- | --- |
| Live heap | 81.3 MB | 85.2 MB | 83.9 MB | 86.0 MB |

**The records of the four nights are not lost.** Each failed shard kept its finished records, and each night is on the branch `sweep-data`. The nights lost the rest of the unit in progress and the units after it.

**The nights since the repair.** The night of 2026-12-29 (run `52504240194`) is the first with the repair. It ended with success: 6 shards in round 1 and 9 in round 2, the longest with 45 minutes. The 6 inputs that stopped the shards had 24 pairs with the two routers in that night. Each pair has its record. The nights of 2026-12-30 (`52732199531`) and 2026-12-31 (`52949664304`) also ended with success. Their longest shards had 37 and 101 minutes. Three scheduled nights in a row are thus green, and no shard filled its heap.

**A green night can have a stopped shard.** In the night of 2026-12-31, shard 2 of round 1 stopped at the hard deadline of 100 minutes. The cause is the time of one input with 1000 boxes, not the memory. The shard kept the records of 49 of its 54 units. The night has 3 censored rows, and 70 of its 3,740 planned pairs have no record. The two nights before it have no stopped shard and no lost pair.

**The weekly bench had the same fault.** The full run of 2026-12-28 (`52299665425`) started before the repair. By 2026-12-29 at 13:30 UTC, 8 of its 64 shards had failed with a full heap of 6 GB. In 6 of them, the pair before the stop used less than 900 MB. The other 2 stopped before their first pair ended on the input. The records of these shards are in the artifacts of the run. A new run has the repair.

## The score

The baseline arm of the night gives the reference of each input. The reference holds the pick values of the 3 configs.

1. `selectBest` of the reference and the config gives the floor after the level of the overflow: the hard breaks, then the overflow area.
2. A config reaches the floor when it is in this floor. Its score is then its `joint.fill`.
3. A config that does not reach the floor gets the score 0. A skipped record also gets 0.

The reference is fixed, so the scores of different nights compare. The floor of the reference is not higher than the floor of all pairs. Thus a config that reaches the floor of all pairs also reaches the floor of the reference.

The baseline arm runs again each night. When a baseline config gets another score on an input, the night counts the input as drift. The check compares the stored values, with 6 decimal places. The drift of 296 and 265 inputs in the nights 2026-11-02 and 2026-11-03 is not a change of the baseline. It came from a check of a rounded value against an unrounded value, and each raw value of these nights is equal.

## The race

The job `race` races the screened configs against the incumbent (`raceNight`):

1. Each screened config with at least 80% of the screen takes part.
2. `verdict` pairs the scores of the config and the incumbent by input, with the board kind as the family. The tie is 0.005 and the level is 0.05.
3. The race drops each config with the label "worse".
4. The race keeps each config with the label "better".
5. Successive halving keeps 1 of each 3 of the other configs (`SWEEP_ETA`), by the mean of the stratified difference. It halves the rest.
6. The alive configs with the full corpus race again without the halving. The race drops a config that becomes "worse".
7. `night.race.held` names each config that the race held out, with its count of inputs with no value and the reason. Round 2 plans the missing inputs. `night.md` prints this list, so `full: 0` with held configs reads differently from a night with nothing to race.
8. `labelFrom` of each config gives the origin of its label: `screen` or `race`, and the night. A label from the screen reads as that in `night.md`, and a held config reads `held, N inputs missing`. A state from before this field has no origin.

Each outcome has the gain under both weightings (L37). `mean` is the mean of the family means, and `pooled` is the mean of the inputs. The label "better" or "worse" needs both means on one side of 0 (`agree`). Means with opposite signs give the label "depends on the mix": then the mix of the families in the corpus decides the sign. `signs` has the counts of the families where the config wins, loses or ties, with the p of the two-sided sign test. The state keeps these fields for each raced config, and `night.md` shows them for the alive configs.

The dropped and halved configs lose their values in the state. Their rows stay in the summary. Round 2 gives the alive configs the other seeds, so the next race has more pairs for them.

`night.missing` counts each planned pair with no value by the end of the night. `night.lost` gives the counts of each round: no record, no reference, censored. Before 2026-11-06 this count was "Jobs without a record", a sum over the rounds of the pairs with no record. That form did not count a record with no reference. It also kept a pair of round 1 on the count when round 2 gave its value. A record of an input with no reference gives no value. It stays in `no-reference.jsonl` of the epoch on the data branch, with the tag `no reference`, and no value reads it.

### The bound on a hold (L116)

A config with a missing input stays out of the full race. Before this bound, an input with no record on each night could hold a config for ever. A plan could also leave a config out for ever. This section gives the rule for each fault.

1. **A censored row.** A planned pair with no value at the end of a night gets a miss (`noteMisses`). A pair with a miss on 2 nights gets a row (`MISS_BOUND`). The row has the input, the tag `censored`, the reason, the nights and the lower bound of a stopped shard. The reasons are `censored`, `no-record` and `no-reference`.
2. **What "2 nights" reads.** The count reads the nights that planned the pair. A night that did not plan the pair does not add to the count and does not clear it. The rotation of the budget could otherwise break each streak, and that holds the config past the bound. A value clears the miss and the row.
3. **The race.** A missing input with a row no longer holds its config. The config goes into the full race on its other inputs. `verdict` reads only pairs with values, so a config cannot win on a censored input, and that input does not count for it. The screen rule counts a row as an absent input, so its outcome does not move.
4. **The limit.** A config with more than 0.5 % of the inputs as rows reads "no read" (`CENSORED_SHARE`, at least 1 input, 2 of 303 at this time). It stays out of the full race, and `night.race.held` gives the reason.
5. **The plan in part.** Before this bound, `takeBudget` stopped at the first config that did not fit. A config that cost more than the whole budget then blocked each config behind it on each night. The bound did not start, because the count reads only planned pairs. At this time, the first config that does not fit runs in part, in input order (`takeOldest`), and `ran` moves. `night.waiting` counts the configs and pairs that wait, and `night.md` prints this count.
6. **A bound on waiting.** A night that did not plan a pair does not count for its miss, so a pair with no plan needs its own bound. Each config keeps the nights that a plan left it out while it had inputs to run (`waited`), and `night.md` prints this age. A pair in a plan clears the list. After 2 nights a config goes first in the next plan (`WAIT_BOUND`). A config that this plan also leaves out reads "no read". A pair that does not fit does not stop the pairs behind it (`takeFitting`). A config with no pair that fits gets no plan, and the next config takes its place. Among configs past the limit, the longest wait comes first and then the config id. Thus the order does not depend on the order of the input list. The limit is 2 rotations, because each alive config with missing inputs had a plan on 3 of the 4 saved nights. At the rate of 2026-11-03, a rotation is 10 nights, so going first cannot serve each config, and the others read "no read" until their turn. This label is true, and it is no verdict on the config.
7. **Kept records.** A record with no reference stays in `no-reference.jsonl` of the epoch (L115). The job `plan` copies this file to the artifact of the night, so the job `race` needs no data branch. Once the reference of the input returns, `applyKept` gives the record its value. The stamp is the name of the epoch, with the engine and space versions. A time measure does not read a kept record. A kept record adds no summary row, no `ms` and no `ran`. A `no-reference` row clears when its reference returns, so the plan has the pair again.

The share comes from a read on the 23 alive configs with each value of the state of 2026-11-03 (303 inputs, 101 families). For each share, the read takes the worst inputs of each config out, and this is the case that flatters the config most. It compares the move of the stratified mean with the tie of 0.005.

| Share | Inputs | Median move | Largest move | Configs whose sign moved | Families lost, over all configs | Same share at random, q95 of the move |
| --- | --- | --- | --- | --- | --- | --- |
| 0.5 % | 2 | 0.0015 | 0.0076 | 2 of 23 | 0 | 0.0025 |
| 1 % | 3 | 0.0052 | 0.0100 | 3 of 23 | 4 | 0.0025 |
| 2 % | 6 | 0.0143 | 0.0197 | 7 of 23 | 17 | 0.0037 |
| 3 % | 9 | 0.0236 | 0.0290 | 8 of 23 | 22 | 0.0047 |
| 5 % | 15 | 0.0370 | 0.0471 | 8 of 23 | 22 | 0.0055 |

0.5 % is the largest tested share with a median move under the tie and with no family lost. Its largest move is over the tie, and 2 of 23 signs moved, so 2 rows in this flattering case can move a verdict. That is the price of the rule, and `night.md` names each row.

The limits of the bound:

- A row is not tried again inside an epoch, unless its reason is `no-reference`. An input that starts to work in the same epoch stays a row for that config.
- A missing reference counts toward the limit, and it is no fault of the config.
- A pair that costs more than the whole budget gets no plan and no miss. The budget is `maxShards` x `target` x 0.9. `night.md` prints the count of these pairs and inputs for each round. A config with only such pairs left reads "no read" by its age.
- The plan in part runs before the fresh sample, so a backlog over the budget gives no fresh configs on that round. `night.md` prints the count of these rounds in the epoch.
- The age counts the config, and not each pair. A config in part clears its age. Its other pairs come in input order, and each pair leaves the queue after at most 2 plans.
- Only one config runs in part in each round, so a config in part can leave some budget with no use.
- With no carry of the epoch ("The carry of an epoch"), the age does not go into a new epoch, because that epoch starts with the baseline arm only. No config of the old epoch goes on, with an age or with none, so a carried age has no config to read it. The first night of an epoch prints the open configs of the epoch before it, and the configs that a plan left out. The first read of this line on real data is the next change of epoch.
- The stamp of a kept record is the name of the epoch. The stamp of L114 is not on the sweep at this time.

**The replay.** The 4 saved nights of 2026-11-01 to 2026-11-05 ran with the saved plans, once with no kept records and once with them. Both passes read 0 rows and 0 differences from the saved races and labels. The outcomes were 85, 67, 86 and 13. No pair got a miss on 2 nights. Round 2 of 2026-11-02 gave a value to each miss of 2026-11-01. The 66 misses of 2026-11-03 had no later night in that epoch. Of the 188 kept records, 176 are distinct pairs, and 39 pairs gave a value on 2026-11-02. Each of the 39 equals the value of the later run of the pair. The other records belong to configs that the race dropped by then (63) or to pairs with a value by then (74). The replay does not read the plan in part or the bound on waiting. A saved plan has no records for the pairs that it left out.

## The records

- The raw records of each shard are the artifacts `sweep-records-<round>-<shard>`. Each record has the config id as its strategy and the pair id in `options.pair`.
- The artifact `sweep-data` holds the new data tree of the night.
- The job `publish` pushes the data tree to the branch `sweep-data`. Only this job has `contents: write`.
- The job `publish` runs only for a run from `main` without `dry-run`. It does not push to `main`.
- The workflow `sweep-summarize.yml` summarizes the night of an earlier run again, and pushes it to the branch `sweep-data`. Use it when the job `summarize` failed after the rounds ended.
- `sweep-summarize.yml` refuses a night that is not the next night of the branch. Thus it does not write over the data of a later night.
- Each job that pushes to `sweep-data` starts `scripts/next-night.ts` before the push. The job stops when the branch got another night after the run read it.
- The check reads each epoch of the branch. Two runs with different engines write two epochs, and a push of one tree removes a night that only the branch has.
- The concurrency group of `sweep.yml` has the event in its key. Thus a dispatched sweep does not cancel a pending scheduled night. `sweep-summarize.yml` has a group of its own.
- The test `src/sweep-commands.test.ts` starts each command of `sweep.ts` with the flags of `sweep.yml`, each in its own process (L85). Thus a crash in a command fails the pull request, not the night.
- The test runs two nights on the 3 inputs of each round that have the most configs. The second night starts from the tree of the first. Then the test starts `next-night.ts` and `sensitivity.ts`.
- The test also starts the commands of `bench.ts` that the nightly memory gate uses: `families`, `jobs`, `plan`, `probe` and `gate`. It takes approximately 20 seconds.

### The branch `sweep-data`

```text
index.json                         the epochs, with the latest epoch, its nights, the missing jobs of its last night and its status counts
epochs/<epoch>/state.json          the configs, their status, and the values and the times of each input
epochs/<epoch>/efficacy.json       the efficacy maps after the last night with a map
epochs/<epoch>/atlas.json          the atlas after the last night with an atlas (`docs/ATLAS.md`)
epochs/<epoch>/selector.json       the read of the learned selector after the last night with a read (`docs/SELECTOR.md`)
epochs/<epoch>/summary.json        the cumulative summary as a table
epochs/<epoch>/nights/<date>.json  the facts of each night: the rounds, the race, the shards and the drift
epochs/<epoch>/surrogate-trend.jsonl  the trend of the coverage surrogate: one record of each night
```

The epoch is `<corpus>_packing-<version>_highways-<version>_space-<version>`, for example `joint-v2_packing-0.2.17_highways-0.9.1_space-bench-3`. A new version of an engine or of the space starts a new epoch. The data of the old epochs stays.

- The epoch `joint-v2_packing-0.2.17_highways-0.8.1_space-bench-2` ends with `highways` 0.9.1 and the space `bench-3`. Its data stays on the branch `sweep-data`.
- The first night of `bench-3` starts a new state with the baseline arm. The random sample of a night can then pick the 5 new routers.

`summary.json` has one row for each config, cell and board kind:

| Column | Value |
|---|---|
| `config`, `cell`, `family` | The config id, `headline` or `stress`, and the board kind |
| `n`, `misses`, `skipped` | The count of the inputs, of the misses of the floor and of the skipped records |
| `score`, `fill`, `hard`, `excess`, `ms` | The sums over the inputs |
| `<baseline>.wins`, `.losses`, `.ties`, `.diff` | The paired counts and the sum of the score differences against each baseline config |

`summaryRows` reads the table, and `summaryTable` writes it. The dropped configs keep their rows, so the atlas sees each config of each night.

### The step between two epochs

A new engine version starts a new epoch, and the trend of each epoch starts again. The first night of an epoch thus measures the step from the epoch before it. That step goes to `index.json`, and the site marks it on the charts.

- The step needs no extra run. Round 1 of each night runs the baseline arm on each input.
- The bench adds no noise to the step. With the same engines, each raw value of the 909 pairs was equal in the nights 2026-11-02 and 2026-11-03. Thus each ratio that is not 1 comes from the engines.
- The step compares raw values: the fill, the hard constraints and the crossings of the baseline pick. A `sweep.score` does not pair across epochs, because it depends on the reference of its epoch.
- A pair with an old value of 0 gives no ratio. The field `zeros` counts these pairs for each metric, and the pairs of them with a new value above 0. Read it beside the ratio of the hard constraints, because a board with no fault can get one.
- A pair counts only when the input id, the input hash, the config id and `BENCH_SPACE_VERSION` are equal. Each other pair drops, and the step states the count.
- The field `inputHashes` of a state has the hash of each input. An older state has no such field, so `LEGACY_INPUT_LISTS` has the hash of its list, from the manifest at its last night.
- The step is a measure of the engines. It does not extend the skill line, and the charts stop that line at the step.
- The step also reads route values: `route.detour.mean`, `route.detour.q95`, `joint.route.length`, `route.crossings` and `route.crossings.pairs`. The field `stepValues` of a state keeps them apart from the pick values. The 5 levels of the pick stay as they are, so no verdict moves.
- A pair with no old value reads "no old value", and it does not read as a pass. Old nights are not filled, so a state from before the field reads this on each pair. The step then states that it reads routes only by violation and cap counts.
- A pack change also moves a detour, because the straight length is its denominator. A move in a detour alone does not read as a change of a router.
- A router that shares segments cuts `route.crossings`, so that count alone is no win. Its partner `route.crossings.pairs` counts the crossings between two routes, also at a shared stretch. Read the two values together.
- `joint.route.length` is a mean over the routes. The length of `highways` is a sum over the routes. In each of them, a shared stretch counts one time for each route.
- A ratio of `route.crossings` or `route.crossings.pairs` needs the same method on both sides. A sample on one side and a full count on the other side gives no ratio, and the step counts the pair.

`docs/BEHAVIOUR-VERSIONS.md` reads these steps over 10 changes of epoch. Its first recommendation is the carry of the next section.

### The carry of an epoch

A new engine version starts a new epoch, and most of the new versions change no output. A carry keeps the configs of the epoch before it, so the sweep does not measure them again.

1. **The plan of the first night opens the carry.** The two epochs must have the same corpus, inputs, baseline arm and fingerprint of the space.
2. Round 1 runs the baseline arm, as on each night. It also runs an audit of 300 pairs of the old epoch.
3. The audit has one pair or more for each pack entry, router, lane variant and board kind. A seeded sample gives the other pairs. The audit takes half of the free budget of the round at most.
4. **The race closes the carry before it races.** It compares each raw value and each route value of the baseline arm, and each score of the audit. The compare has no tolerance.
5. The night has one of the results of the table, and its page states the counts.

| Result | When | Then |
|---|---|---|
| `carried` | No value moved | Each old config goes on with its status, label, values, times and rows of the summary |
| `moved` | One value or more moved | The new epoch starts alone, as before |
| `no read` | Fewer than 30 audit pairs, or less than 90 % of the arm, gave a value | The next night tries again, on the first 3 nights of the epoch |

- A config that went on has the field `carried` with the epoch that measured it. The name of that epoch has its engine versions, and its `state.json` has the values. Each other value of the config is from the new epoch.
- New configs of the first night are not configs of the old epoch. Thus a carry repeats no work.
- The state has scores only, so the audit compares scores. A pair with the score 0 is not in the audit, because each config that misses the floor has this score.
- With 300 reads and no difference, the upper bound of the rate of a difference is 1.3 % (Wilson, 95 %).
- A design night opens no carry.

A replay on the branch `sweep-data` of 2026-12-22 gives the first part of the rule for the 10 changes of epoch:

- In 4 changes the space has another fingerprint, or the old state has none. No carry opens.
- In 5 of the other 6 changes, 0 of 909 pairs of the arm moved, so the audit decides. Those 5 old epochs have 32,537 values.
- In the change to `highways` 0.19.3, 37 pairs moved, and the carry stops.
- The planned time of the audit is 29 to 65 real minutes. The replay cannot read the audit, because no night ran it.

**The prediction, before the first carry:** the first engine release after 2026-12-22 that keeps the space gives the result `carried` (p 0.7).

### The check of each night

A night with no result is a failure that shows. From 2026-10-30 to 2026-11-04, six nights did not complete, and no check on main showed it.

| Night | Run | Cause | Data |
|---|---|---|---|
| 2026-10-30 | 40997519572 | 4 shards passed the job limit of 2 hours | Lost: `publish` was skipped |
| 2026-10-31 | 41165311993 | 1 shard passed the job limit | Lost: `publish` was skipped |
| 2026-11-01 | 41270043640 | 2 shards passed the job limit | Published later by hand, 516 jobs missing |
| 2026-11-02 | 41384329446 | `summarize` read a constant before its definition | Published by `sweep-summarize.yml` |
| 2026-11-03 | 41573500756 | 1 shard passed the job limit | Published, 541 jobs missing |
| 2026-11-04 | 41768478121 | One HTTP 502 in the budget step | Lost: no round ran |

The check has three parts:

- `night-check.yml` runs when a sweep on main ends, on each push to main and each day at 16:17 UTC. It fails when a due night is absent from the branch `sweep-data`. A night is due at 16:00 UTC of its date, or at the end of its scheduled sweep. A partial night gives a warning.
- The section "Sweep coverage" of the site reads `index.json` when the page opens, and applies the same rule. It states the date of the last night, and a late or partial night has its own badge.
- A failed read of the GitHub API in the plan of the sweep or the memory probe has 4 tries with a backoff. Then the plan states the failure and goes on. The budget uses a gate of 360 minutes, and the gate of the probe runs.

The night also counts the check "same twice" (`docs/JOINT-BENCH.md`, "The check same twice"):

- `applyRecords` adds the counts of the records of each round to the field `sameTwice` of the night.
- The summary of the night states them in one line, with the first pairs that differ.
- The entry of the epoch in `index.json` holds the count `differ` of the last night.
- `night-check.yml` fails when that count is above 0. A night from before this check has no count, and the check does not fail on it.
- The night does not stop on a record that differs, so the data of the night stays.
- With `--one-run-over`, a slow pack or a slow route has one timed run. These records carry no read of the check. The sentinels come from the planned times, so a round with no planned time over the limit has none. The summary then says that it has no read of the second run. Else it states the times of the sentinels ("One timed run for a slow stage" of `docs/JOINT-BENCH.md`).
- The cost model plans two runs for each stage. A night with one run for the slow stages thus ends earlier than its plan, and its cost claim reads too high.

A skipped gate is green only after a pass on the same commit. When the last nightly gate failed and main did not change, the plan of the memory probe fails at no heavy cost. A new commit or a rerun of the failed run ends it.

## The sensitivity

`firstOrder(state, groups)` gives the first-order index of each group of the space on the sweep score. `pnpm --filter @layout-contract/joint sensitivity --state <state.json>` writes the table.

- The groups of `JOINT_GROUPS` are the router, the lane mode (`none` without lanes) and the pack entry.
- The response of a config is its mean score over the inputs where each config has a value. The race drops a config before it has each input, so only the shared inputs count. Thus the race gives no bias.
- The index is the bias-corrected correlation ratio (`eps2`). A group with many levels gets a part of the noise in `eta2`, and `eps2` removes that part.
- `correlationRatio` and `saltelliIndices` of `@mark1russell7/rigor-statistics` give the indices. They stop with an error when a score is not a finite number.
- A bootstrap over the shared inputs gives the intervals, and the interval of the difference of each pair of groups. It is `bootstrap` of `@mark1russell7/rigor-statistics`, with its linear quantile rule.
- The configs are a sample of the space, not a full design. A group that the sample confounds with another group shares its index. The total indices need the design of Saltelli.

The first night (L52) gives these values. The sample has 124 configs on 101 shared inputs, with 2000 draws. An earlier bootstrap with another stream of draws gave these intervals, so a new table of the same state can differ in the last digit.

| Group | Levels | `eps2` | 95% interval |
|---|---|---|---|
| router | 10 | 0.865 | 0.769 to 0.908 |
| lane mode | 4 | 0.020 | -0.007 to 0.068 |
| pack entry | 13 | -0.013 | -0.039 to 0.028 |

- The router sets most of the variance of the score.
- The intervals of the lane mode and of the pack entry overlap, so the first order does not tell which matters more. Claim V1 failed.
- In the configs of one router, the lane mode matters. With `portfolio` (14 configs), its `eps2` is 0.649 (0.279 to 0.819). With `corners` (22 configs), it is 0.203.
- Thus the effect of the lanes comes from the router and the lanes together. The next step is a Saltelli design, which gives the total indices.

### The total indices

The first-order table cannot show the share of an interaction. A design night gives the total indices.

- Start the workflow with two inputs: `design` is a count of rows `n`, and `space` is `bench`.
- The engine spaces refuse a design.
- A run with the input `space` does not push. Its state is in the artifact `sweep-data` of the run, at `epochs/<epoch>/state.json`.
- Round 1 then runs a Saltelli design (`planDesign`) instead of a new sample.
- `saltelliDesign` takes `2n` configs of the space. The matrix `A` is the first half, and `B` is the second half. `AB_i` is the row of `A` with the choice of stage `i` from `B`.
- `totalOrder` gives the first index of Saltelli (2010) and the total index of Jansen (1999) for each stage. A bootstrap over the rows gives the intervals.
- A total index above the first index shows an interaction of that stage. Night 1 showed such an interaction of the lanes with the router.
- A design can have a config that the race dropped or halved before. That config starts again, with no values, no censored rows and no rows in the summary.
- The state keeps each design in `designs`. The race keeps the values of the configs of a design, so the rows stay full.
- `node scripts/sensitivity.ts --state <state.json> --total [<date>]` gives the table of the design of that date, or of the last design.

## Space coverage

The space coverage is the share of the cells of the joint space with a measured response and a stated error. `fitSurrogate(state)` gives it, and `surrogateMarkdown` writes the report.

- A row is one config on one input with a score. A cell is one router, one pack entry, one lane mode and one board kind.
- The count of the cells comes from `JOINT_SPACE` and the board kinds of the inputs. It includes the cells with no rows.
- The surrogate is a ridge regression. Its features are a one-hot of each group and of the board kind, and the product of each pair of these.
- Each numeric param gives one more feature: its z value.
- The penalty is on each feature but the intercept. The fit chooses λ from 0.01, 0.1, 1, 10, 100, 1000 and 10000 by the held-out error. The field `lambdaAtEdge` tells when the choice is the smallest or the largest value.
- The held-out error uses 5 folds by config. A seeded hash of the config id gives its fold, so all rows of a config are in one fold.
- With `foldBy: "input"`, the folds are by input. Then the error is on inputs that the fit did not see. The trend uses these folds.
- The field `cells.inSampleSkill` gives the skill of the same cells from the fit on all rows. The gap to `cells.skill` is the overfit.
- The floor of a cell is the RMSE of its rows around their own mean, and at least 0.01. No model on the features of the cell has a smaller error.
- A cell is covered when it has 20 rows or more, and the RMSE of its out-of-fold predictions is at most 1.25 times its floor. These values are options.
- A cell with a constant score has the floor 0. Thus the floor has the smallest value 0.01.
- The Sobol indices of the surrogate come from a Saltelli design of 4096 rows over the space. A seeded draw gives the board kind of each row.
- Each group index includes the params of its stage. The factor `kind` is the board kind.

The first numbers come from `epochs/joint-v2_packing-0.4.1_highways-0.10.0_space-bench-3/state.json` of the branch `sweep-data`, after the night 2026-11-02. The run date is 2026-11-02, with seed 1.

| Measure | Value |
|---|---|
| Rows | 10706, of 56 configs on 303 inputs |
| Features | 677, with the intercept |
| λ | 10 |
| Held-out R² | 0.243 |
| Held-out RMSE | 0.280 |
| Cells with rows | 336 of 6480 |
| Cells with 20 rows or more | 156 |
| Covered cells | 150 of the 336 cells with rows (44.6%) |
| Median ratio of RMSE to floor | 1.010, over the 156 cells with 20 rows or more |
| Skill inside the cells | median -0.020, q10 -0.176, q90 -0.000, over the same 156 cells |

The cells are 15 routers × 18 pack entries × 4 lane modes × 6 board kinds. The quantiles 0.1, 0.5 and 0.9 of the ratio are 1.000, 1.010 and 1.083. 150 of the 156 cells with 20 rows or more are covered. Thus the count of rows limits the share, not the fit.

| Factor | First | Total |
|---|---|---|
| router | 0.128 | 0.218 |
| lane mode | 0.047 | 0.085 |
| pack entry | 0.017 | 0.050 |
| board kind | 0.641 | 0.785 |

- The board kind sets most of the variance of the surrogate. Of the groups, the router sets the most.
- The fit chose the largest λ of the list. A larger λ can give a smaller error.
- The fit error is near its floor. The RMSE of each cell around its own mean is 0.272, so most of the error is in the cells.
- An absolute bound of 0.05 is below the floor of 319 of the 336 cells with rows. Thus the bound is relative to the floor.
- A ratio near 1 means that the fit gives the mean of the cell, and no more. Input features let the fit tell the rows of a cell apart. The next section has their numbers.
- 41% of the rows have the score 0.

The main line of the weekly trend is the skill inside the cells: `1 - (RMSE / floor)²`. It covers the cells with 20 rows or more, as the median, q10 and q90. A fit that gives only the mean of each cell has the skill 0, so input features make it rise. The guard lines are the covered share of the cells with rows, and the count of the cells with rows.

### Input features

Each cell has one row for each input of its kind. Thus all the spread inside a cell is the spread between its inputs. The option `features` gives the fit the dimensions of each input.

- `manifestFeatures(manifest)` gives the cell of each input of `corpus.json`: its container, its obstacles, its sizes, its count, its edges and its spacing.
- The fit adds a block for each dimension with 2 values or more. The bench-3 state has 11 such dimensions.
- With `featurePairs: true`, the fit also has the product of each group block with each feature block. The default is `false`.
- The cells of the coverage stay the groups and the board kind. Thus the floors and the trend do not change.
- With features, the last Sobol factor is `input`. A seeded draw gives one measured input, with its kind and its features.

Before the run, the mean score of each input over all configs explained a median of 0.539 of the variance inside a cell. That value is in-sample, with one value for each input, so it is a ceiling. The prediction `layout-stack-L52-input-features` came before the run.

| Variant | Features | Held-out R² | Skill: median, q10, q90 | Covered cells | Time |
|---|---|---|---|---|---|
| No features | 677 | 0.243 | -0.020, -0.176, -0.000 | 150 (44.6%) | 1.8 s |
| Feature blocks | 727 | 0.485 | 0.189, -0.504, 0.480 | 143 (42.6%) | 2.4 s |
| Feature blocks and pairs | 2577 | 0.531 | 0.274, -0.449, 0.525 | 144 (42.9%) | 369 s |

| Factor | First, feature blocks | Total, feature blocks | First, with pairs | Total, with pairs |
|---|---|---|---|---|
| router | 0.048 | 0.082 | 0.066 | 0.185 |
| lane mode | 0.030 | 0.039 | 0.024 | 0.089 |
| pack entry | 0.022 | 0.026 | 0.022 | 0.082 |
| input | 0.875 | 0.885 | 0.647 | 0.872 |

- The feature blocks raise the median skill from -0.020 to 0.189. The pairs raise it to 0.274.
- The q10 of the skill drops to approximately -0.5. In these cells, the fit is worse than the mean of the cell. The features move the predictions, and a part of these moves is wrong for the cell.
- The share of covered cells drops by approximately 2 points. It is a guard line. The next section names the 7 cells that left it.
- With pairs, the fit has 3.5 times the features, and it takes 150 times as long. Its peak memory is approximately 550 MB, against 236 MB for the feature blocks.
- In this first run, each variant chose λ = 10, the largest value of the old list. The next section has the run on the wider list.

### Folds by input and the wider λ list

The maintainer set 3 conditions before the trend starts. The prediction `layout-stack-L52-input-folds` came before this run.

1. The chosen λ is inside the list.
2. The skill of the trend is out of sample, with folds by input. The record gives the in-sample skill beside it.
3. The record names the cells that left the coverage.

| Variant | Folds | λ | Held-out R² | Held-out skill: median, q10, q90 | In-sample skill: median, q10, q90 | Covered cells |
|---|---|---|---|---|---|---|
| No features | config | 10 | 0.243 | -0.020, -0.176, -0.000 | -0.001, -0.019, 0.000 | 150 (44.6%) |
| Feature blocks | config | 10 | 0.485 | 0.189, -0.504, 0.480 | 0.213, -0.344, 0.509 | 143 (42.6%) |
| No features | input | 100 | 0.238 | -0.038, -0.132, -0.012 | -0.004, -0.065, 0.000 | 154 (45.8%) |
| Feature blocks | input | 10 | 0.462 | 0.141, -0.502, 0.432 | 0.213, -0.344, 0.509 | 141 (42.0%) |

- The chosen λ is inside the list for each variant. The held-out R² drops for each λ above 100.
- With folds by input, the median skill of the feature blocks is 0.141. The in-sample median is 0.213, so the overfit is approximately 0.07. The gain is real, and it is smaller than in the first run.
- The ceiling of 0.539 is the in-sample fit of one mean for each input. The feature blocks reach 0.213 in sample. Thus the blocks explain less than half of the spread between the inputs.
- The fit with pairs takes approximately 6 minutes and 550 MB. It runs in CI only, with folds by input.

7 cells left the coverage from no features to the feature blocks, with folds by config. No cell joined it.

| Cell: router · lane mode · pack entry · kind | Rows | Floor | Ratio before | Ratio after |
|---|---|---|---|---|
| search · iter · shelf-first-input · cards | 30 | 0.314 | 1.058 | 1.261 |
| corners · none · pack · word-cloud | 24 | 0.230 | 1.033 | 1.252 |
| corners · sides · shelf-first · word-cloud | 24 | 0.211 | 1.033 | 1.307 |
| search · sides · shelf · word-cloud | 24 | 0.161 | 1.071 | 1.330 |
| search · sides · select · word-cloud | 24 | 0.148 | 1.004 | 1.313 |
| corners · iter · rows · word-cloud | 24 | 0.144 | 1.016 | 1.312 |
| corners · sides · maxrects-cp · word-cloud | 24 | 0.079 | 1.097 | 1.420 |

- The floor of a cell comes from its rows only. The features do not change it, so the fit causes each loss.
- 6 of the 7 cells are word-cloud cells. Each was near the bound before, with a ratio from 1.004 to 1.097.
- The feature blocks are additive. A feature has one effect for all kinds, so the effect on the word-cloud inputs can be wrong. A product of the kind block with each feature block is a candidate fix.

### The products of the kind with the features

With `featureKindPairs: true`, the fit also has the product of the kind block with each feature block. Then a feature has its own effect on each board kind. The option is measured, and the trend does not use it.

| Variant, folds by input | Held-out skill: median, q10, q90 | In-sample median | Covered cells |
|---|---|---|---|
| No features | -0.038, -0.132, -0.012 | -0.004 | 154 |
| Feature blocks | 0.141, -0.502, 0.432 | 0.213 | 141 |
| Feature blocks and kind pairs | 0.250, -0.412, 0.596 | 0.375 | 142 |

| Board kind | Covered cells, feature blocks | Covered cells, kind pairs |
|---|---|---|
| word-cloud | 15 of 25 | 22 of 25 |
| dashboard | 23 of 25 | 19 of 25 |
| cards | 25 of 25 | 23 of 25 |

- The kind pairs raise the held-out median skill from 0.141 to 0.250. The overfit grows from approximately 0.07 to approximately 0.13.
- The word-cloud cells come back, but the dashboard and cards cells drop. Thus the count of covered cells stays at 142, against 154 without features.
- The accept rule has 2 conditions: the held-out skill rises, and the coverage comes back. The kind pairs meet only the first, so the trend does not use them.

### A larger penalty on the products

The option `productPenalties` gives the candidates of a factor of the penalty on the product columns of the input features. Each product column has the penalty `productPenalty * λ`, and each other column keeps λ. The folds choose λ and `productPenalty` together. The default `[1]` gives the fit of before.

The fit does not use a new solver. The values of each product column are multiplied by `1 / sqrt(productPenalty)`. This scale gives the same fit as the larger penalty on the coefficients of the column. The prediction `layout-stack-L52-product-penalty` came before this run.

| Variant, folds by input | Held-out skill: median, q10, q90 | In-sample median | Covered cells |
|---|---|---|---|
| No features | -0.038, -0.132, -0.012 | -0.004 | 154 |
| Feature blocks | 0.141, -0.502, 0.432 | 0.213 | 141 |
| Feature blocks and kind pairs | 0.250, -0.412, 0.596 | 0.375 | 142 |
| Kind pairs, `productPenalties` 1, 10, 100, 1000 | 0.250, -0.412, 0.596 | 0.375 | 142 |

| Board kind | No features | Feature blocks | Kind pairs | Kind pairs, chosen product penalty |
|---|---|---|---|---|
| word-cloud | 23 of 25 | 15 of 25 | 22 of 25 | 22 of 25 |
| dashboard | 25 of 25 | 23 of 25 | 19 of 25 | 19 of 25 |
| cards | 25 of 25 | 25 of 25 | 23 of 25 | 23 of 25 |
| rect-grid | 56 of 56 | 53 of 56 | 53 of 56 | 53 of 56 |
| gallery | 25 of 25 | 25 of 25 | 25 of 25 | 25 of 25 |

- The folds choose `productPenalty` 1 and λ 10. Thus the fit is the fit of the kind pairs. `lambdaAtEdge` is `false`, and `productPenaltyAtEdge` is `true`.
- 1 is the smallest candidate. A fit with the factor 0.1 gives a larger held-out RMSE (0.21731 against 0.21697), so 1 is the best value near the edge.
- The best λ of each factor: 10 for 1 and 10, 0.1 for 100, and 0.01 for 1000. Thus the penalty on the products stays near 10, and the penalty on the other columns becomes smaller.
- Each fixed factor gives 142 to 144 covered cells. The factor 10 gives 144, with a held-out median skill of 0.286, and dashboard 20 of 25.
- No factor brings the dashboard and cards cells back. The feature blocks without products also lose 13 cells. Thus a larger penalty on the products alone does not give the coverage back.
- The grid of 4 factors takes approximately 27 s and 222 MB locally.

The accept rule: the held-out median skill is above 0.141, and the count of covered cells is 154 or more. The candidate meets only the first condition, with 142 covered cells. Thus the candidate is not adopted. The option stays, with the default `[1]`, and the trend does not use it.

### The trend

The trend has one record `surrogate-trend/1` for each fit. `surrogateTrendRecord(result, meta)` gives the record, and `scripts/surrogate.ts` writes it.

```text
node scripts/surrogate.ts <state.json> <corpus.json> <blocks|pairs> <out dir>
```

The script writes `surrogate.json`, the record on one line, and `surrogate.md`, the report of `surrogateMarkdown`. `surrogateTrendOptions(variant, manifest)` gives the options of the fit.

| Field | Value |
|---|---|
| `schema`, `epoch`, `night`, `run` | The schema, the epoch of the state, the date of its last night and the id of the CI run |
| `variant`, `foldBy` | `blocks` or `pairs`, and `input` |
| `rows`, `configs` | The count of the rows and of their configs |
| `skill` | The main line: the held-out skill inside the cells, as q10, median and q90 |
| `inSampleSkill` | The in-sample skill of the same cells. The gap to `skill` is the overfit. |
| `covered`, `share`, `withRows`, `eligible` | The guard lines: the covered cells, their share of the cells with rows, the cells with rows and the cells with 20 rows or more |
| `total` | The count of all cells of the space, with the cells that have no rows. Records from before this field have none. |
| `lambda`, `lambdaAtEdge` | The chosen penalty, and `true` when it is the smallest or the largest value of the list |

A skill is `null` when no cell has 20 rows or more.

- The variant `blocks` has the feature blocks of the manifest and folds by input, with no pairs. It gives the main line.
- The job summarize of `sweep.yml` fits the variant `blocks` after the night writes its state. The fit takes approximately 5 s and 300 MB.
- The job appends the record to `epochs/<epoch>/surrogate-trend.jsonl` of the new tree. The job publish pushes the file to the branch `sweep-data` with the night.
- A failure of the fit does not stop the night. The night summary gets the error, and the trend gets no record of that night.
- `sweep-summarize.yml` has the same step. Thus a night that it summarizes again also gets its record.
- The variant `pairs` also has the products of the groups with the input features. Its fit takes approximately 6 to 10 minutes and 550 MB.
- The workflow `surrogate-pairs.yml` fits the variant `pairs` each Sunday at 15:20 UTC, and on a manual dispatch. It reads the latest epoch of `sweep-data`.
- That workflow uploads `surrogate.json` and `surrogate.md` as the artifact `surrogate-pairs`, and writes the report to the job summary. It writes nothing to the repository.

The record of the variant `blocks` on the state after the night 2026-11-02 has the held-out skill 0.141 (q10 -0.502, q90 0.432) and 141 covered cells. These are the values of the section "Folds by input and the wider λ list".

The project site shows the trend in its section "Sweep coverage and efficacy maps". The page reads the file from the branch `sweep-data` when it opens. A change of the held-out median skill below 0.01 in one week is a flat week, and the site labels it as a finding to explain. `docs/SITE.md` tells the details.

The space coverage is `covered` over `total`: the share of the whole space with a stated error. The site shows its change over the week next to the skill. It also gives the cause when the skill did not rise.

## Efficacy maps

An efficacy map tells which config is good on which inputs. `src/efficacy.ts` makes the maps from the state of an epoch, and `scripts/efficacy.ts` writes them. The input features are the cell of each input in the corpus manifest and its board kind.

### The method

The maps read the headline inputs. The stress inputs stay apart, as in the verdict of the sweep. A config is in the map when it has a value on each headline input. The unit of each statistic is the spec: the seeds of one spec are not independent, so the function takes their mean first.

- **Fits.** For each config of the report and each measure, a ridge fit gives the effect of each feature value. The effect of a value is the mean difference from the config over its inputs. Folds by spec choose the penalty. A bootstrap over the specs gives the 95 % interval of each effect. These intervals have no correction, so an effect is a description and not a claim.
- **Performance profiles** (Dolan and Moré, 2002). The ratio of a config on an input is the best score divided by its score. The profile at the factor `t` is the share of the inputs with a ratio of at most `t`. A score of 0 is an input that the config does not solve.
- **Pareto fronts.** The objectives are the score, the time and the stability. `paretoRanks` of `@mark1russell7/strategy-search` gives the front. The bootstrap gives the share of the samples with the config on the front.
- **Win regions.** A region is one value of one feature. The next section has its rule.

### The rule of a win region

The config with the best mean in a region is always a little lucky, because the same inputs choose it and measure it. So the rule corrects for the choice of the config, and also for the count of the regions:

1. The config of a region is the config with the best mean on its specs. The two references are the best single config of all inputs and the incumbent.
2. `bestOfMany` (`src/best-of-many.ts`) gives the p. Each draw flips the sign of all differences of a spec together, and it reads the largest standardized mean over all configs. The p is the share of the draws where this value is at or above the standardized mean of the config of the region. Thus the p is also correct for a config that the same specs choose.
3. `holm` corrects the p over the whole family of the read regions and the 2 references.
4. The bootstrap over the specs gives the interval at the level `1 - 0.05 / m`, for the `m` tests of the family. Its width comes from the largest standardized distance over all configs. Thus the interval holds for each config at the same time.
5. The specs also go into 5 folds. For each fold, the other 4 folds choose a config again. This gives the held-out gain, which is what a selector gets on new inputs.

A region is a win when three conditions are true. Its corrected p is below 0.05, and its corrected interval is above 0. Also, more than half of the folds choose the config of the region. A gain with no such agreement reads "no one config". A region with fewer than 12 specs reads "no read". The smallest p on `n` specs is `2^-n`, so a much smaller region cannot pass the correction. Each win has its interval, and the parser of the file refuses a win with none.

The family also has one test over all inputs: the best single config against the incumbent.

#### A correction before the first run

The first form of this rule was in the commit before the code. It tested the held-out differences of the folds, with a plain sign-flip test. A test on noise showed that the form is wrong. When the folds agree on one config, the held-out differences are together the same differences that chose the config. So the luck comes back.

A simulation gave the size of the fault. Each of its families had 60 configs of noise, 72 specs, 13 regions and one fixed reference. The rate of a false win for each family was 7 of 100 with normal noise, and 16 of 100 with 15 % zeros. The rule above had 0 of 100 in the two cases. The 95 % interval on 24 specs held the true value in 95.3 % of the reads. The prediction below did not change, because no map of the sweep existed at that time.

### The prediction

These claims are from before the first run, on the epoch `joint-v2_packing-0.20.0_highways-0.20.0_space-bench-3` after the night of 2026-12-21. At that time, the counts of the inputs, values and configs were known, and also the coverage trend.

| Claim | Confidence |
|---|---|
| 1. No region is a win over the best single config. | 65 % |
| 2. At most 3 regions are a win over the best single config. | 90 % |
| 3. At least 5 regions are a win over the incumbent. | 60 % |
| 4. The median held-out R² of the fits of the score is 0.3 or more. | 60 % |
| 5. The count of the boxes or the density of the edges has the largest spread of effects on the score, for the best single config. | 60 % |
| 6. The front of the score and the time has 12 configs or fewer. | 70 % |
| 7. The incumbent is not on that front. | 60 % |
| 8. A config with a better mean score has a larger move after a change: the rank correlation of the two is above 0. | 60 % |

### The first result

The first maps read the epoch of the prediction, after the night of 2026-12-21: 147 configs on 222 headline inputs of 74 specs. 16 more configs miss an input, so they are not in the maps. The family has 59 tests, and 26 regions have no read.

**No region is a win over the best single config.** That config is `tabu-maxrects-bl-k16+corners sides p1 c2 s4 k9`, with the mean score 0.4159. A selector on these features thus has no proven gain over one config.

**Four regions are a win over the incumbent:**

| Region | Specs | Config | Gain and corrected interval | Held-out gain | Corrected p |
|---|---|---|---|---|---|
| `ports = sides` | 23 | `tabu-maxrects-bl-k16+corners sides p1 c2 s4 k9` | 0.172 [0.028, 0.317] | 0.127 | 0.016 |
| `sizes = bimodal` | 14 | `genetic-maxrects-bl-k16+corners max p1 c4 s6 k2` | 0.226 [0.088, 0.363] | 0.226 | 0.042 |
| `sizes = heavyTail` | 15 | `select+corners` | 0.226 [0.066, 0.387] | 0.226 | 0.003 |
| `spacing = both` | 26 | `tabu-maxrects-bl-k16+corners sides p1 c2 s4 k9` | 0.139 [0.015, 0.263] | 0.110 | 0.006 |

Two more regions gain over the incumbent, but their folds do not agree on one config: `kind = rect-grid` and `obstacleMove = fixed`. Over all inputs, the best single config gains 0.087 [-0.026, 0.200] over the incumbent. This is a tie.

The front of the score and the time has 6 configs. `select+corners` has 94 % of the best mean score in 15 % of its time (128 ms against 844 ms).

The score of the prediction:

| Claim | Result |
|---|---|
| 1. No win over the best single config. | True: 0. |
| 2. At most 3 wins over the best single config. | True: 0. |
| 3. At least 5 wins over the incumbent. | False: 4. |
| 4. The median held-out R² of the score fits is 0.3 or more. | True: 0.33, over 12 configs. |
| 5. The count or the edge density has the largest spread of effects. | True: the count, 0.168. The board kind is second, 0.134. |
| 6. The front has 12 configs or fewer. | True: 6. |
| 7. The incumbent is not on the front. | True. |
| 8. A better mean score goes with a larger move. | Not decided. See below. |

Claim 8 did not name its configs, and that is a fault of the claim. The rank correlation is 0.37 over the 13 configs of the stability read, and those configs are not a random sample. Over all 147 configs, on the 21 change pairs with 10 boxes or fewer, it is 0.00. So there is no sign of a relation.

### The limits of the maps

- **The features overlap.** `obstacles = none` and `obstacleMove = -` are the same specs, and they count as two regions. This makes Holm more careful, and not less careful. The rule keeps them, because a change of the family after the result is not honest.
- **A region is one value of one feature.** The maps do not read a pair of features. 26 regions of one feature have too few specs, and a pair has fewer.
- **The time is the milliseconds of the CI runners.** The summary has one sum for each board kind, so the bootstrap of a front does not draw the time. The state keeps the time of each input in the field `times`, from the first night after this change. The fits of the time start when each config of the report has its times.
- **The fits of the stability explain almost nothing.** Their held-out R² is between -0.005 and 0.069. So the features do not tell which inputs move much.

### The stability read

`scripts/stability.ts` makes the read, and `packages/joint/data/stability.json` keeps it. The read has the 58 headline inputs of seed 1 with 100 boxes or fewer. Each input gives one change pair: the input without one box, and the input. The configs are those of the report and of the front of all inputs. The two measures are `joint.stability.mean` and `joint.stability.moved` of the measure registry.

The read took 215 s on one core. By this rate, all 147 configs on the same inputs take approximately 40 minutes, so the read has the short list. A read counts only for its own epoch. In a new epoch, the maps have no stability until a person makes the read again:

```sh
node scripts/efficacy.ts <state.json> <summary.json> corpus/joint-v2/corpus.json <out>
node scripts/stability.ts <state.json> data/stability.json --configs=<out>/efficacy.json
```

### The maps of each night

The command `summarize` makes the maps after each night, in approximately 8 s. It writes them to `epochs/<epoch>/efficacy.json` on the branch `sweep-data`, and the page of the night has one line about them. When the state cannot give a map, the line has the reason. The night does not stop, and the file of the last map stays. On the first nights of an epoch, no config has each value, so there is no map.

The same command makes the atlas in less than 1 s. `docs/ATLAS.md` has its parts and its rule of a solved region.

## The cost model

The plan uses the model of `packages/joint/data/cost-margins.json`. `docs/JOINT-BENCH.md` tells the model and its fit.

- The time of an input is `pairs × pair(boxes, edges) + passes × lane(boxes, edges)` milliseconds, times the margin of its spec.
- The lane term is `8.75 + 0.853 × boxes² / 1000 + 0.782 × boxes × edges / 1000`. It comes from the run `40757153151` of L13.
- Each unit of the sweep prints its pairs and its lane passes. `fit-cost.ts` adds the units of one input, and fits both terms from a night. The pairs of a unit count each round of an iteration chain as 3 pairs.

### The cost factors of the configs

The model above gives each pair the same time. The records of the night of 2026-11-02 show that the pack entry and the router of a config change the time much more.

- In the records of that night, the router `search` takes approximately 8 times the median record of the same input. The pack entries with a search (`anneal`, `genetic`, `tabu`) take approximately 2 to 4 times.
- Since this change, `jobCost` multiplies the cost of a job by the factor of its pack entry and the factor of its router (`configFactor`).
- A sampled wrapper has no factor in the file. `wrapperFactor` gives it one from its count of packs (`docs/WRAPPERS.md`).
- `scripts/fit-config-cost.ts` fits the factors from the records of one night, and writes `packages/joint/data/config-cost.json`. The fit uses medians, so a few slow records do not change it much.
- The fit has the form `log(ms) = input + pack + router`. Thus the factors come from the comparison of configs on the same input.
- `level` keeps the planned minutes of the jobs of the night of the fit. `scale` is the median of real over planned minutes of its 32 shards with the factors: 1.504.
- Each plan and each shard entry keeps the id of the cost model (`costModel`). `costScale` uses only the shards of the current model. Before such a shard, it uses `scale`.

The test of the models on the night of 2026-11-02 (run [41384329446](https://github.com/metrograph-labs/layout-contract/actions/runs/41384329446)). Each model gets its fit and its scale from one round. The table gives the count of the shards of the other round within 25%:

| Model | Fit on round 1, shards of round 2 | Fit on round 2, shards of round 1 |
|---|---|---|
| One scale | 1 of 18 | 3 of 14 |
| A scale for each family of specs | 1 of 18 | 3 of 14 |
| A scale for each spec (3 forms of the fit) | 4 of 18 | 2 to 6 of 14 |
| A factor for each pack entry and router | 6 of 18 | 7 of 14 |

- On all 32 shards of the night, each model with its median scale, 6 shards are within 25% without the factors and 8 with them.
- In round 2, real over planned minutes of a shard is 0.36 to 3.77 without the factors. With the factors, it is 0.46 to 2.50.
- The scale of the old model does not fit the new model. Thus the old shards do not count for `costScale`.
- The spread that is left comes in part from sizes. At 1000 boxes, the factor of a router can be half or 1.5 times its value over all inputs. A factor for each class of size is a next step.
- The first night after this change scores the factors (the prediction `layout-stack-L81-cost-factors`).

### The cost claim

The Brier score of the older claim was over 0.25 on 3 of 3 scored nights: 0.3225, 0.36 and 0.26. The best fit of a scale reads 17 of 47 shards within 25%, and a Brier score of 0.25 at p 0.6 asks for 26. The misses are on both sides, so no fixed change of the scale repairs them.

The claim is an interval at p 0.8. The real value is between the q10 and the q90 of past ratios of real over planned. A plan decides by the night, so the night comes first.

1. **The night.** The claim covers the job minutes and the wall time of the whole night. This claim tells if a night fits its budget, and when the page gets data.
2. **Each shard.** The second claim uses the shard ratios. A stopped shard is a miss on the high side.

The rules of the claim:

- The history is the last 5 earlier nights of the same cost model (`costModel`), from all epochs. The plan of round 1 reads it once, and the night record keeps it. So a later fact does not move the band.
- The ratio of a round reads the minutes that each job held, also for a stopped shard. The score of a night reads the same minutes.
- A band has at least 3 ratios. With fewer, the claim reads "no history" and has no score.
- Each miss states its side, high or low, for each night. A miss on one side is a bias that a change can repair.
- The wall of a round is the first start to the last end of its jobs. The wall of a night is the sum of its rounds, so it does not count the jobs between two rounds. If the read of the jobs fails, the wall reads "not read" and has no score.
- A night with no wall in its record gives no ratio for the wall band.
- A shard that left no file has no real minutes. The job minutes of such a night read "not read" and have no score.
- The planned value of round 2 comes after the race. So the night claim is known in full only after the plan of round 2.
- The night record keeps the facts of its budget (`budget`): the gate minutes, the gates that it read, a failed read and the fallback. The page shows a thin budget with a warning.

The limits of the claim, stated before the first scored night:

- **The back-test is under the line.** Over the 47 shards of 11-02, 11-03 and 11-05, the interval held on 29 (62%). The mean width is x3.92, with 9 low and 9 high. These shards mix two cost models. A Brier score of 0.25 at p 0.8 asks for 65%, so the prediction for the next 3 scored nights is not a pass.
- **The cap of the width came after the data.** The cap x5 is provisional, because the back-test had read widths of x3.7 to x4.8. So it tests nothing yet. The first same-model read is x5.16 over 15 shards, already over the cap.
- **A wider interval buys hits.** So each night reports the width and the hits together. The partner of the width is a control: the q10 to the q90 of real shard minutes with the plan ignored. The control held on 28 of 47, at a mean width of x4.43, with 16 low and 3 high.
- **The control tests the fill, not the model.** The planner fills each shard to the target, so the plan varies little inside a night. On units, the Spearman correlation of plan cost and real time reads 0.84 to 0.92. The model ranks units well, and does not tell one shard's time.
- **Three nights are few.** The back-test of the night claim holds on 2 of 3 nights for job minutes (931 to 1,219 against 1,125, 211 to 320 against 354, 69 to 169 against 108). The first of these has a history of 2 rounds, so it proves almost nothing. A pass on the next 3 nights is reported as read.

The reading of the first 46 scored nights, from 2026-11-06 to 2026-12-21, with `costClaimScore` on the records of `sweep-data`:

| Claim | In the interval | Low | High |
|---|---|---|---|
| Job minutes of the night | 36 of 46 (78%) | 3 | 7 |
| Wall of the night | 34 of 46 (74%) | 4 | 8 |

- The first 3 scored nights have a Brier score of 0.04 on the job minutes. Their shard scores are 0.229, 0.100 and 0.095. So the claim passes the line of 0.25 that the change set.
- The claim of the job minutes holds at 78%, close to its p of 0.8. The misses are more on the high side, so a night takes longer than its plan more often than shorter.
- The width of the shard interval is over the provisional cap x5 on 44 of the 46 nights, and it goes up to x31.5. The night is the claim to plan with. The shard interval is too wide to plan one shard.

## The settings of the repository

The workflow needs no change of a setting in the default state of a public repository. These settings can stop it:

- A ruleset or a branch protection on all branches blocks the push to `sweep-data`. Exclude `sweep-data`, or give `github-actions` a bypass.
- The workflow permissions of the organization can limit the `GITHUB_TOKEN` to read. Then the job `publish` cannot push.
- GitHub runs a schedule only from the default branch. It stops the schedule after 60 days without activity in the repository.

## The next steps

1. A surrogate model: a random forest from the config params to the score, fit on `summary.json`. It picks the new configs with the largest expected gain, and the coverage need breaks ties.
2. The Sobol indices and the response curves of the atlas (L44) from `summary.json`.
3. The share of skips of the first scheduled night on the engine spaces, with the draw that reads what a config packs. The trial night had 85%.
4. A limit on the size of `state.json`, when the alive configs grow.
