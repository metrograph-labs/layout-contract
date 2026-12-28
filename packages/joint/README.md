# The joint corpus

This private package makes the joint corpora `joint-v1`, `joint-v2`, `joint-v3` and `joint-v4`: inputs with boxes and edges, but no positions. The packer places the boxes, and then the router routes the edges.

- The generators of `@mark1russell7/packing` give the base inputs. `edgeStep` of `@mark1russell7/layout-contract` adds the edges, the groups and the ports.
- `jointCorpus(set)` gives the manifest and the input files. The same versions of the packages give the same files, byte for byte.
- `spacingStep()` sets the margins and the gap of an input for the dimension `spacing` of `joint-v2`.
- `openSizesStep()` gives each box a new area from an open family, for the corpora `joint-v3` and `joint-v4`. In `joint-v4`, a recorded table can also give the areas.
- `checkCorpus()` examines the claims of a manifest against its input files.
- `coverage()` gives the pairs of values of a set of cells, the pairs that the cells cover and the share.
- `pairwise()` gives a pairwise covering array with a greedy algorithm and a seed.
- The manifests are `corpus/joint-v1/corpus.json`, `corpus/joint-v2/corpus.json`, `corpus/joint-v3/corpus.json` and `corpus/joint-v4/corpus.json`. The tests compare them with the corpora.

The rules of the corpus are in `docs/JOINT-CORPUS.md` of this repository.

## Write the manifest again

After a change of the corpus, write the manifest again and commit it:

```sh
pnpm --filter @layout-contract/joint corpus
```

## The strategy catalog

`strategy-catalog.json` gives the joint strategies as data, in the format of `docs/STRATEGY-CATALOG.md`. It has three steps:

- `pack` has each pack entry of `PACK_ENTRIES`, with the facts of its strategy from the catalog of `packing`.
- `route` has each router of `ROUTERS`, and each other opt-in router of `OPT_IN_STRATEGIES` of `highways`. An opt-in router has `optIn: true` and its typed options with their ranges.
- `pair` has `plain`, `lanes`, `iter` and `optimize`. Their options `pack` and `router` name an entry of the other two steps.

`catalogPairRun(id, options)` gives the lane entry, the iteration entry or the optimizer entry that the runner takes. `catalogRouterEntry(router, options)` checks the options of a router, and gives its entry of the runner. A bad value gives a fault with its path, for example `["options", "lane"]`.

The option `--pairs` of the bench takes these options in the id of a pair, for example `rows+springs?iterations=10&spring=0.5`. The pair with the default options also runs.

After a change of an entry or an engine, write the file again and commit it:

```sh
pnpm --filter @layout-contract/joint run catalog
```

## The joint benchmark

The package also holds the joint runner and its analysis. `docs/JOINT-BENCH.md` of this repository tells the rules.

The package also holds the nightly sweep over the joint strategy space: the space, the sampler, the planner and the race. `docs/SWEEP.md` tells the sweep.

- `runInput()` packs an input with each pack entry and routes it with each router. It gives one record for each pair.
- `analyze()` gives the report: the pack ranking, the best pair, the oracle and the greedy portfolios of each cell.
- The workflow `joint-bench.yml` runs the benchmark in CI. Do not run it on a local computer, because it measures times.

`compactLayout()` moves the boxes and the routes of a routed layout together, and `compactRun()` gives the record of a pair with this compaction. The script `scripts/compact.ts` runs them on a corpus.

`solveExact()` places and routes a small input together on a grid, with a proof that no layout on the grid is better. `exactReference()` compares the pairs with these layouts. The script `scripts/exact-reference.ts` writes the data file of the site.

The script `scripts/staleness.ts` runs the 300 cases of `data/staleness-sample.json` again after a new minor version of an engine. It tells if the last full run still stands for these cases.

The script `scripts/bench.ts` has the commands `check`, `smoke`, `plan`, `run` and `analyze`. The option `--corpus` selects the corpus, with the default `joint-v2`:

```sh
node scripts/bench.ts check --corpus joint-v2
node scripts/bench.ts smoke --corpus joint-v2
node scripts/bench.ts plan --shards 64
node scripts/bench.ts run --shards 64 --shard 0 --out records
node scripts/bench.ts analyze --records records --out report --subset data/joint-v2-recorded.txt
```

`analyze` fails when an input of the manifest has no measured record. It also fails when an input has no record of a pair of the run, or when a shard has missing pairs. The option `--allow-missing <file>` lists the inputs that can have no records. The option `--allow-partial on` permits missing pairs.

`plan` and `run` give the inputs to the shards by the cost model `data/cost-margins.json`. The script `scripts/fit-cost.ts` writes this file from the logs of the shard jobs of a full run:

```sh
node scripts/fit-cost.ts --logs <dir> --run <run id> --commit <sha>
```

The script `scripts/time-arms.ts` gives the Time row of a candidate pair against the default pair (`docs/JOINT-BENCH.md`, "The Time row"). The workflow `time-arms.yml` starts it in CI:

```sh
node scripts/time-arms.ts run --candidate select+portfolio --job 0 --out time
node scripts/time-arms.ts verdict --records time --out verdict
```

The script `scripts/select-rule.ts` learns the pick of the strategy `select` from the packer and the router together (`docs/JOINT-BENCH.md`, "The learned select rule"):

```sh
node scripts/select-rule.ts learn
```

The package is not on npm.
