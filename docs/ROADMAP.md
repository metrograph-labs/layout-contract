# Roadmap

This file lists the items of the roadmap of this repository. The status page of the site reads it.

## Targets of the measures of the site

The file `kpi.json` of the site gives each measure. This table gives the target of three measures at each rung, with its date. A rung ends when the live `kpi.json` reads its target.

This plan is of 2026-11-06, and each of its dates is past. The current age limits and engine limits are in `docs/SITE.md`. The item L131 has the state of the targets.

The state of 2026-12-22, with the run 49388024197 of 2026-12-14:

- 90 of 90 keyed routers of `highways` 0.20.0 have a result. The live page read 85 until this date, because its cut of a pair id lost each router with a `+` in its id.
- The gate of rung 2 is `coverageFaults` in `packages/site/src/run-counts.ts`. A test starts it on the stored runs.
- `engines-current` is 2 of 2, because the run and npm have the version 0.20.0 of each engine.
- The run is 8 days old. The limit of 14 days in `docs/SITE.md` replaces the 3 days of this table, because a full run starts each week.

| Measure | 2026-11-06 | Rung 1 | Rung 2 | Rung 3 |
| --- | --- | --- | --- | --- |
| `routers-on-compare` of `routers-keyed` | 9 of 75 | 75 of 75 at `highways` 0.14.0, by 2026-11-07 12:00Z | A gate: the data of a run lands only with each keyed router on compare, or with an exception that names its roadmap item. With L129, by 2026-11-17 | Each keyed router of the pinned `highways` after the switch of 2026-11-17, by 2026-11-20 |
| The date of the newest joint run | 2026-10-28 | At most 3 days old, by 2026-11-07 12:00Z | At most 3 days old at each daily read, from 2026-11-07 | At most 3 days old after the switch of 2026-11-17, by 2026-11-20 |
| `engines-current` of 2 | 0 | 0, because the hold of L124 keeps `packing` 0.7.0 and `highways` 0.14.0 to 2026-11-17. The page says so next to the 0. `engines-behind-unheld` of #230 reads 0, by 2026-11-07 12:00Z | 2, by 2026-11-20 | 2: the newest release of each engine has a short run within 3 days, from 2026-11-20 |

The dates come from these facts:

- The joint run 41898523423 started on 2026-11-04 at 19:36Z on the held versions. At 01:24Z on 2026-11-06, 32 of its 64 shards were complete.
- In the last 7 hours, the shards ended at approximately 1.5 an hour. Over the whole run, the rate was 1.1 an hour. So the last shard ends between 2026-11-06 22:00Z and 2026-11-07 07:00Z.
- The job decide and the pull request of the data add approximately 3 hours.
- The freshness gate fails a run in flight after 3 days. For this run, that time is 2026-11-07 19:36Z.
- Shard 31 of this run has a row of each of the 75 keyed routers of `highways` 0.14.0.
- A full run on new engines has approximately 64 shards. At 1.1 to 1.5 shards an hour, it takes 43 to 58 hours. So a run that starts on 2026-11-17 ends by 2026-11-20.
- On the first night after the switch, the memory gate makes the refit of its limits (L81).

Rung 3 of `engines-current` uses a short run of chosen rows (L98) between the full runs of the epochs:

- Each engine gets at most one short run a day, on its newest release. Thus 4 releases in 2 days give 2 short runs.
- An engine is current when its newest release has a short run of at most 3 days ago.
- The full run of each epoch (L124) stays the source of the whole compare.
- The page marks each row as a row of a short run or of a full run, with its run id.
- The first short run gives its cost. L98 states that cost next to the 43 to 58 hours of a full run.

## In progress

A row with the status `later (parked to 11-11)` waits until 2026-11-11. Until that date, the work goes to the measures of the targets of the site.

| ID | Status | Priority | Title |
| --- | --- | --- | --- |
| L129 | done 12-24 | P1 | The joint bench and the site use `packing` 0.17.3 and `highways` 0.17.1 (L163), and read the routers of `KEYED_STRATEGIES` (90 names) |
| L5 | done 12-25 | P2 | highways reads the contract: it depends on `@mark1russell7/layout-contract`, and each gap G1 to G9 of `docs/LAYOUT-RECORDS.md` is closed |
| L34 | done | P1 | The strategy space as data. The nightly sweep searches the spaces of the engines, because `SWEEP_SPACE` is `engines`. Each name of the two spaces has the output hash of its strategy, and each router that a night does not draw has a reason (`docs/STRATEGY-SPACE.md`). The trial night and the switch are in `docs/SWEEP.md`, "The switch to the engine spaces" |
| L52 | done 12-22 | P1 | Measure joint space coverage, with a weekly trend that rises. The page gives the coverage of the whole space and its weekly change. The trend ends with the switch to the engine spaces, because the surrogate reads only the bench space. The page tells this. Next: a design night with the input `space` set to `bench`, for the total indices. It adds no record to the trend |
| L81 | done | P2 | Memory gate over each family of the bench, then the dense-hubs peak (3.4-4.3 GB) |
| L82 | done | P2 | The bench scripts in TypeScript (rule typed-scripts of conventions 0.5.0). Each workflow names the `.ts` file. The two files `bench.mjs` and `sweep.mjs` are gone, and a test fails when a file `.mjs` comes back |
| L132 | in progress | P1 | A short run of chosen rows on each engine release, at most one a day. The page marks each result and each counted name as a short run or a full run, with its run id. The rule gives at most one run a day (`packages/site/src/release-run.ts`). The workflow `release-run.yml` starts it each day. The data of a release run goes to the site as the data of a weekly run does. The release runs and the first runs take turns, so the queue also ends with a release each day. The lock file has `packing` 0.22.3 and `highways` 0.26.0. The run of 2026-12-28 lost 17 of 64 shards, because one pair in each shard filled the heap. Such a pair gets a record since 2027-01-01, and its shard goes on. The run of the skeleton pairs has its result. Next: the release run measures the engines, and the queue of the first runs ends |
| L96 | in progress | P2 | Two named tables of the family `recorded` in `rigor-generators`, with source, license and date, as joint inputs (`joint-v4`) and size choices of the site. The site drops the label "no bench result" when a run of `joint-v4` lands in its data. Left: that run. It is in the queue of the first runs (`docs/SITE.md`), and `release-run.yml` starts it |
| L98 | done | P2 | Bench: run only chosen rows of the cover |
| L94 | done | P1 | Circle items in the joint bench: one shared family and an exact hard rule in the contract (0.4.0), then the joint corpus. Part 1: the array `shapes` of `joint-v3` gives inputs to `hole-degree`, `circle-quasi-physical` and `exact-strip`. Part 2: the list of cover exceptions is empty, `joint.fill` reads the area of the true shape, and `route.through` counts the routes through the true circle. The run 42392708258 on `joint-v3` gave each of the three strategies its first result. Each point of the space gives the output of its named strategy, with no known difference. Routes go around the box until highways routes around the true shape |
| L158 | done 11-09 | P1 | A packer can give a box another size: `resize` bounds on a box, `w` and `h` on a placement, and the optional hard rule `size-kept` (0.9.6) |
| L108 | done | P2 | The news of the site holds no typed version. The release page is the one list of versions |
| L109 | done 12-03, in the contract. The copy in `highways` is work of that repository | P2 | The point where two segments cross has its home in the contract, beside `segmentsCross`, and gives a point exactly when that function is true |
| L105 | done 12-22 | P2 | State the key of the edges as a dimension (`edgeKey`), and do not read crossings alone across routers that share segments. `joint-v3` states the key (140 specs, 420 inputs), and the report reads the crossings with 2 partners, 2 control routers and by edge key ("The crossings with their partners" of `docs/JOINT-BENCH.md`) |
| L103 | done 12-22 | P2 | A load factor for each shard from the router `straight`, so a time limit does not depend on the runner. `analyze` writes `shard-load.json`: the factors, the pairs near the budget, and the factor to an earlier run or the reason that the times do not compare (`docs/JOINT-BENCH.md`, "The load of a shard"). Next: read the skip rule for a pack entry again with the factors of the next budgeted run |
| L104 | done | P1 | A response explorer on the site, from the records of a joint run. The page shows the points, the fit and the held-out error of the run 50792850490. Its file came from the records of that run, because its report is older than `response.json`. Each later weekly run fills the page at a site build. The measure `explorer-live` tells that the page shows them |
| L102 | in progress | P2 | The strategy catalog: each strategy and option of an engine as JSON (`docs/STRATEGY-CATALOG.md`). The contract, the catalog of `packing` and the catalog of the joint pairs are ready, with the optimizer pairs. The site reads the catalog of `packing` for its packers and options, and the catalog of `highways` for its 107 keyed routers. The member forms of the portfolio have no record, so their options come from the router objects. Next: the catalog of `ireko`, in its repository |
| L101 | done 11-08 | P0 | Bench: a shard with a deadline, a record for each pair, and a resume of a run |
| L147 | done 12-22 | P1 | After an engine release, the joint bench measures again only the pairs whose engine output fingerprint changed. Part 3: the carry in `joint-bench.yml` (the input `carry`). Part 4: the nightly sweep keeps its configs over a release that changes no output |
| L65 | done 12-25: the survey of `packing` 0.21.1 and `highways` 0.23.2 has 0 conflicts and 0 twins | P1 | One measure registry in layout-contract: the entries with source, noise, normalization and cost, and the survey of the measures of the engines (`docs/MEASURE-REGISTRY.md`). The survey keeps the range of each row of an engine |
| L66 | done 12-22 | P1 | An objective spec with one evaluator (`docs/OBJECTIVE.md`): tiers, weights, targets and tolerances over the registry, and a tier form that no good term can pay for. The compare page ranks by a chosen objective. The joint bench computes the two stability measures (`packages/joint/src/stability.ts`) |
| L148 | done 12-22 | P1 | The strategy space as a package of its own (`@mark1russell7/strategy-space`): operators, combinators, the count of the grammar, screening and racing |
| L159 | done 11-09 | P1 | A catalog route for a stage option that is one value of another strategy (`{ strategy, fixed }`), so the check examines its params (0.9.7) |
| L160 | in progress | P1 | The site data of the joint run of 2026-11-08 (42428038369, the cover), an age limit of 14 days for the measured pages, and a weekly carry run of the joint bench on a schedule (Monday 04:14 UTC, or the input `weekly`) |
| L163 | done 12-25, on newer engines: `highways` 0.23.2 and `packing` 0.21.1 | P1 | The joint bench and the site use `highways` 0.17 and `packing` 0.17, then a carry run from 42428038369 gives new site data. The data of 42428038369 stays in the age limit until 2026-11-22 00:03 UTC |
| L166 | done 12-06 | P2 | The site data of joint run 44992565150 (2026-11-22), and run 47658453700 on the 0.20 engines in flight, so the freshness gate passes |
| L162 | done | P2 | The data of a finished weekly run goes to the site without a person: before each build, the script `data:weekly` makes the data file and the stamps from the artifacts of the run. The shape run gives a result to each packer with no input in the weekly corpus. The weekly runs of 2026-12-07, 2026-12-14 and 2026-12-21 ended with success |
| L122 | done 12-25 | P2 | A floor per option for a walk sample: the count per option beside uniform, a floor with its reason, and a test that pins the smallest count. Part 1 is in version 0.5.4. Parts 3a and 3b give the floors (`option-floor.ts`), the stratum of a sample and its replay. A night does not use the stratum on the joint space, because the coverage need already keeps each option near its uniform count. Each night prints the nights to the floor of each stage, and what a stage reads when its epoch is too short (`floorReach`). Each row states its condition (`stageConditions`). Each night reads the spread and the difference again (`spreadRead`). The read of 12-25 on 21 nights gives 0.026 and 0.0339, so the floors are 20, 19 and 14 |
| L99 | done 11-04 | P2 | A night with no result shows: `night-check.yml`, a line on the site, retries on API reads, and no green skip after a failed gate |
| L131 | done 12-22 | P1 | Targets per rung for the routers on the compare view, the date of the run and the current engines. A test refuses stored runs where a strategy has no result and no named exception (`docs/SITE.md`) |

## Order after L101

This order holds after L101 and L147. Each step gives the reason for its place.

1. L147: after an engine release, the bench measures again only the pairs whose engine output fingerprint changed. Without it, each release makes the whole joint record old, and a full bench of the joint corpus takes approximately 3 days.
2. L65, size M: one registry of the measures. L66 and each later step read the measures from it.
3. L66, size M: an objective spec with compactness first, in tiers, and a term for stability. The first consumer wants compactness first and a stable layout.
4. L50: refinement after the pack, a physical step. Its bench jobs go to CI beside L66.
5. L36: efficacy maps on the records after the catch-up. It unblocks L16 and L67.
6. L12, then L14: done on 2026-12-22 as terms of the optimizer (`docs/CO-OPTIMIZATION.md`). They halve the route length, and no arm wins by the pick rule. The code goes to `packing` when an arm wins.
7. L15: done on 2026-12-22 (`docs/CO-OPTIMIZATION.md`). The search wins on 55 of 60 reads. Next: a sequential arm with the same count of tries.
8. L62, then L68: the physical layout step, then one optimizer with energy terms. L62 is its first slice.

L67 has its first part: the stored vectors, the fit on the input features and the page of the site. L34 keeps the part of the contract that it has. The stages of each engine are the work of `packing` and `highways`.

Of 21 items of size M that shipped, the median took less than 1 day from start to ship, and the longest took 4 days. So L65 and L66 take 1 to 8 days together, from the end of the catch-up.

## Next

| ID | Status | Priority | Title |
| --- | --- | --- | --- |
| L36 | done 12-23 | P1 | Efficacy maps. The report of the sweep has them. Next: a read after more nights |
| L40 | in progress (the code, the plan and the predictions are data, and the queue of the first runs starts its run, `docs/SITE.md`) | P2 | Confirm the first joint default |
| L44 | done 12-22 | P2 | The atlas of the joint space (`docs/ATLAS.md`): one file for each epoch, with the theory, the response and the regions, and its part of the site |
| L61 | in progress (the code is ready, and the queue of the first runs starts `promotion.yml`, `docs/SITE.md`) | P2 | Promotion test of the 9 night-1 configs against the default lanes-sides |
| L62 | code done 12-22, waits for the pairs of the bench on a new epoch | P1 | Node layout by physics as a joint step |
| L72 | done 12-22 | P2 | Neat is a family of objectives, not one (`docs/OBJECTIVE-FAMILIES.md`): three definitions as data, and their leaders on the compare page |
| L73 | done 12-22 | P2 | Clarity of structure: 3 macro and 4 micro measures in the registry, the objective `clarity`, and a choice on the compare page |
| L127 | done | P1 | The page says that the data is current at the start of a run, and what it does not know |
| L156 | code done 12-22, waits for the CI read of its cost | P1 | Custom terms of the objective spec as Vex formulas over the measure record of one layout (`docs/OBJECTIVE.md`, "A term as a formula"). The limit is 10 µs for each record |
| L157 | done 12-22 | P1 | A distribution axis for the shared layout families: a `DistributionSpec` for each size and aspect dimension, drawn with `sampler()` of `rigor-generators` (11-20) |

## Later

| ID | Status | Priority | Title |
| --- | --- | --- | --- |
| L12 | done | P1 | Routing-aware placement costs |
| L14 | done | P1 | Port-aware placement |
| L15 | done | P1 | Joint search |
| L16 | done 12-22 | P1 | A learned selector over the pair (`docs/SELECTOR.md`): 0.028 over the best single config on held-out specs, 0.208 over the sequential baseline. The sweep reads it again each night |
| L25 | done 12-22 | P3 | A cooperative time budget for portfolio() members |
| L38 | done 12-22 | P2 | A select rule learned on the joint records |
| L48 | done | P2 | Route-first skeleton. Run 52119624943 has the 14 pairs. No skeleton pair has a gain over its base pair, so the pairs stay out of the default plan (`docs/JOINT-BENCH.md`, "The result of the skeleton pairs") |
| L50 | code done 12-22, waits for the pairs of the bench on a new epoch | P1 | Force-directed refinement after pack |
| L53 | done 12-22 | P1 | Mark solved regions in the atlas (`docs/ATLAS.md`): a proof by a bound of the score, or by 4 weeks of one leader. No region is solved yet |
| L67 | in progress | P2 | Any objective, answered post hoc by the atlas (`docs/OBJECTIVE.md`, "The answer from stored vectors"): the stored vectors, the best pair for each region and the page `objective.html`. The page counts from the file in how many of the 10 named objectives the prediction beats one pair for all inputs. The set `large` of `scripts/vectors.ts` has 180 pairs and the inputs with 1,000 boxes. With the first file, the count is 2 of 10. The build of the site takes the file of a newer run and prints its count. Next: the queue of the first runs starts the workflow `vectors.yml` (`docs/SITE.md`), and the count of the set `large` follows |
| L68 | done | P2 | One optimizer with pluggable energy terms (`docs/OPTIMIZER.md`): 8 terms, 4 moves and the named strategies as its starts. The bench and the compare page have 6 optimizer pairs. Run 51956584157 has their records, and the site shows the rows next to the named strategies. No optimizer pair wins the ranking: the ranks are 7 to 12 of 12 |
| L146 | done 12-22 | P2 | `layoutText` gives the visual order of each line from the UAX #9 levels of `@mark1russell7/typeset`. The CI job `Bidi conformance of the layout` compares the lines of `BidiCharacterTest.txt` |
| L69 | done 12-22 | P1 | Learned preferences from pairwise choices (`docs/OBJECTIVE.md`, "Weights from choices"): the weights with intervals, the next question and the panel of the compare page |
| L74 | done 12-25 | P2 | Forces you compose from queries (`docs/OBJECTIVE-FAMILIES.md`): rules as data, ghost edges for the packer and the optimizer, a group on each edge for the bundling routers of `highways`, and the ablation of each one. No rule pays as a default, so each one is a choice of the reader |
| L75 | done 12-22 | P2 | Objectives under an interaction (`docs/OBJECTIVE.md`): the state `highlight`, and the rank of each neat leader in it on the compare page |
| L76 | done 01-01 | P2 | The orbit of a node (`docs/OBJECTIVE-FAMILIES.md`): the box field `orbit`, its two measures and its cost in an objective are in the contract. `maxrects` of `packing` and the router `around` of `highways` read the field. An orbit of half the gap costs no area and clears the lines |
| L80 | done 12-22 | P3 | Site forms for packSpace of packing and routeSpace of highways, then drop PACK_EXTRAS |
| L87 | done | P3 | Move the boxes and the bend points in one pass |
| L88 | done 12-22 | P3 | Compact the layout after the route |
| L89 | done | P3 | A route demand map in the cost of the packer |
| L90 | done | P3 | Search the objective against real routes |
| L91 | done | P3 | Align linked boxes so that the edges are straight |
| L92 | done | P3 | A learned route proxy for the placer |
| L121 | done 12-22 | P3 | The local `permutation` of the strategy space uses `Random.shuffle` of `@mark1russell7/rigor-generators`, after a byte-equal read. |
| L106 | done 12-22 | P2 | One name for routes through a shape: `route.through` takes the true shape (rule version 2, `THROUGH_RULE`), and the extra key is retired. A test holds the count of `highways` equal to `countLinksThroughShapes` of the contract, on each circle board of `joint-v3` with three routers. The page states the rule version |
| L107 | done 12-22 | P2 | An exact rule for a circle beside another shape kind, an obstacle or a polygon container (`docs/SHAPES.md`, "The rule on a circle beside another shape"). Version 5 of the hard rules has it. Next: `packing` reads `signedRegionDistance` after a release |
| L117 | in progress | P2 | One timed run over 60 s on the joint runner, with a same-twice check that can go red and its flip. The check, the plan and the sentinels are ready. The home page states how many layouts have two timed runs and how many have one. The workflow has the options. Next: the queue of the first runs starts the first run with a plan (`docs/SITE.md`) |
| L126 | in progress | P2 | A staleness read: a small fixed sample of 300 cases runs again on each new engine minor (`docs/JOINT-BENCH.md`, "The staleness read"). The sample, the two runs, the compare and the verdict are ready, and `rigor-bench` 0.5.1 gives the verdict. The workflow `staleness.yml` starts it, and the site build takes the newest verdict. The first reads give `changed` for `packing` 0.22.1 and `highways` 0.24.2 |
| L133 | done | P2 | The epoch key changes when the joint space changes |

## Done

| ID | Status | Priority | Title |
| --- | --- | --- | --- |
| L93 | done | P3 | An exact joint reference for small inputs |
| L111 | done | P2 | The cost claim of the sweep is an interval for the whole night, then for each shard. The reading of 46 scored nights is in `docs/SWEEP.md` |
| L110 | done | P2 | The step between two sweep nights and between two epochs reads the route length of the contract (`joint.route.length`), the detour and the crossings between routes |
| L100 | done | P2 | The step between two epochs: raw values of the baseline arm, with a marked step on the charts (#187) |
| L112 | done | P2 | A flip test for each gate check of a measure: an injected fault turns the check red, with a clean copy green in the same job (`gate-flip.test.ts`) |
| L116 | done | P2 | A held config cannot stay out of the full race for ever (#228) |
| L113 | done | P2 | A CI read of the wait of each pull request gate and release gate, by UTC hour. Ended on 2026-11-17, past its end date of 2026-11-14: the queue record of the CI slots reads each owner |
| L161 | done | P1 | Voronoi treemap cells: a shape on a placement (part 1, #312), the cell measures `cell.areaError` and `cell.compactness` (part 2, #316), and exact counts of a convex polygon in the hard rules, `HARD_RULE_VERSION` 3 (part 3, #313) |
| L154 | done | P1 | A start frame and the frames of a run in `packing`: a fixed-point start gives the move 0 (`packing` 0.15.0) |
| L152 | done | P1 | One manifest type and one writer of `layout-corpus/1` in the contract, pinned to the bytes of the corpus files of `packing` and of the joint bench (0.9.2) |
| L155 | done | P2 | Coverage in CI: `@vitest/coverage-v8` in each package with Vitest (layout-contract 0.9.1, strategy-space#6) |
| L153 | done | P1 | A frame record (`layout-frame/1`) and the frames between two layouts, with the laws as property tests (`docs/FRAMES.md`, 0.9.1) |
| L144 | done | P1 | `layoutText` breaks lines at the break places of UAX #14 from `@mark1russell7/typeset` 0.1.8, with the test of `LineBreakTest.txt` |
| L136 | done | P1 | The publish of a sweep night builds on the commit that its check read, so a night that runs at the same time is not lost |
| L95 | done | P1 | Open size families in the joint corpus (`joint-v3`) |
| L140 | done | P2 | The coverage counts name the corpus and the run of each counted name: `kpi-sources.json` and the joint section |
| L134 | done | P1 | Each measure of `kpi.json` has its own date: the age reads the newest run, and the coverage reads the newest cover run |
| L1 | done | P0 | Answer the 5 open questions of the Packer draft |
| L2 | done | P0 | s47: the home of the shared contract |
| L3 | done | P1 | npm bootstrap of the contract package |
| L4 | done | P1 | packing builds the Packer on the contract |
| L7 | done | P1 | s49: the joint measures (joint.*) |
| L8 | done | P1 | The joint corpus |
| L9 | done | P1 | The joint benchmark in CI |
| L10 | done | P1 | The sequential baseline: pack, then route |
| L11 | done | P1 | Iterate place, route, place |
| L13 | done | P1 | Routing-aware gaps |
| L17 | done | P1 | One compare helper: compareMeasure and minEffect (contract 0.2.2) |
| L18 | done | P2 | An exact container test in packHard |
| L19 | done | P1 | Output hash and output groups for the promotion guards |
| L20 | done | P1 | One portfolio combinator for packing, highways and the joint runner |
| L21 | done | P1 | joint-v2: every input gets margin + gap above 0 (d7), with a gap-0 stress cell |
| L22 | done | P2 | A shared corpus claims check in the contract, for packing, highways and the joint corpus |
| L23 | done | P1 | Ties on the record grid: compareMeasure without float noise (0.2.7) |
| L24 | done | P1 | Shared PROMOTION.md blocks with pinned hashes in all three repos |
| L26 | done | P2 | Caller profiles: guards per profile in the shared promotion rule |
| L27 | done | P1 | portfolio(): option hashes "pick" skips the hash of members that do not decide picked |
| L28 | done | P2 | Joint runner on highways 0.6.0 (exactStretches) and packing 0.2.10 |
| L29 | done | P2 | Refit the shard cost plan from measured times |
| L30 | done | P2 | Profile and speed up the joint measures and facts |
| L31 | done | P2 | Move the joint bench to highways 0.8.0 |
| L32 | done | P2 | Add the select packer and measure the new default pair |
| L33 | done | P2 | Move the joint bench to highways 0.8.1 (ROUTE-SCALE) |
| L35 | done | P1 | A nightly sweep over the strategy space in CI |
| L37 | done | P2 | Joint verdicts under both weightings (SCREEN-WEIGHT) |
| L39 | done | P1 | A pool of fixed member sets in strategy-space |
| L41 | done | P2 | A pack() default entry in the joint bench |
| L42 | done | P1 | The layout-contract site on GitHub Pages |
| L43 | done | P1 | Joint compare page and playground with every strategy |
| L45 | done | P1 | One shared corpus generator in layout-contract |
| L46 | done | P1 | Shape kind as a contract dimension |
| L47 | done | P1 | Graph-aware item order: the joint entries rows-graph-bfs and maxrects-bl-graph-bfs |
| L49 | done | P1 | Spacing per channel |
| L51 | done | P2 | Close the 3 corpus API gaps that packing found in k73 |
| L54 | done | P1 | Grow the joint input families every week |
| L55 | done | P2 | Survey joint place-and-route methods as data |
| L56 | done | P2 | A port position relative to its side (Port.along) |
| L57 | done | P2 | Close the 3 shape gaps that packing found in k91 |
| L59 | done | P1 | Measure the 5 wave-3 highway routers in the joint bench |
| L60 | done | P1 | Text measuring and line breaking as a layout step |
| L63 | done | P1 | Bound the memory of the joint runner before bench-4 |
| L64 | done | P1 | Balance and stability measures in the contract (0.2.19) |
| L70 | done | P2 | A layout cache per text and options in /text |
| L71 | done | P2 | A bound-first fast path for labels from a declared character set |
| L77 | done | P1 | Find and bound what fills 6 GB on the 1000-box inputs |
| L78 | done | P2 | An open playground |
| L79 | done | P2 | bench-4: the next version of the joint space |
| L83 | done | P2 | Record fields for highways: env.mode and env.context, and no deterministic claim on a skipped record |
| L84 | done | P1 | A paired-time A/A arm in the joint bench, for the new Time row |
| L85 | done | P2 | CI runs each command of the sweep script on a small fixture |
| L86 | done | P3 | Move the random generators and the joint statistics to the rigor packages |
| L118 | done | P1 | A sample of a space whose constraints reject most draws: the option `draw: "walk"` of `enumerateSpace`. Version 0.5.2. |
| L119 | done | P1 | A meta option that chooses its members from the input: the member rule with `min` and `max` 0. Version 0.5.3. |
| L115 | done | P1 | A deadline inside each shard with a censored row and a flip, the held configs and the origin of a label in the report, and a count of each planned pair with no value |
| L130 | done | P1 | The routers measure of kpi.json reads the rows of the run |
| L145 | done | P1 | Each gate of the joint bench prints a case with no read as a warning annotation on its check |
| L135 | done | P1 | One form of the output fingerprint of an engine entry in the contract: `skip`, `packOutputForm`, `probeHash`, `REFUSED_PROBE` and `fingerprintOf` (0.5.5), and the catalog field `fingerprint` of the schema `strategy-catalog/3` (0.5.6). The engines give the fingerprints. |
