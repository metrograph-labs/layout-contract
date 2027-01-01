# The project site

The project site is at <https://metrograph-labs.github.io/layout-contract/>. It has four sections:

1. **Joint benchmark:** the headline cell of the latest result, the misses by router and by packer, the ranked pairs, the baselines and the stress cell.
2. **Strategy space:** the schema `strategy-space/1`, and an interactive view of a space. Until an engine publishes its space, the view shows an example space.
3. **Sweep coverage and efficacy maps:** the trend of the space coverage, from the branch `sweep-data`. Below it are the efficacy maps of the newest epoch with a map, and the atlas of the joint space.
4. **What's new:** a dated list of the work items, with their releases and pull requests.

Each section with data shows the date and the source of its data.

The navigation of each page links to the sites of [highways](https://metrograph-labs.github.io/highways/) and [packing](https://metrograph-labs.github.io/packing/). The two engine sites link back to this site.

- `ENGINE_SITES` in `packages/site/src/links.ts` holds the two addresses. No other file of the site holds them.
- Each page has the mark `<!-- engine-sites -->` in its navigation. The Vite plugin `engineSites` puts the links there, and a page without the mark stops the build.
- The test `src/links.test.ts` examines each page of the site.
- At phone width, the links of the navigation go onto a second row, so each link stays in view.

## How the site is built

- The package `packages/site` (`@layout-contract/site`) holds the site. It is a Vite site with TypeScript and no framework, from the preset `vite`.
- The workflow `.github/workflows/pages.yml` builds the site on each push to `main`. It uses `reusable-pages.yml` of the template (`CI.md`, section "Pages").
- The workflow sets `SITE_BASE` to `/layout-contract`. A local build uses the root `/`.
- The step `site-pages` of the shared workflow adds the Releases page (`releases/`), the Status page (`status/`), `data/releases.json` and `data/status.json`. Its inputs are `packages: "@mark1russell7/layout-contract"` and `site-name: layout-contract`.
- The repository has no `docs/ROADMAP.md`, so the input `roadmap` is empty. The Status page shows the open pull requests and the open issues.
- After the deployment, the job `served` of `pages.yml` reads the 4 paths from the public site. A missing path fails the job.
- The shared site bar has the links to the home page, the Releases page and the Status page. The Pages workflow adds the bar, because `.github/site.json` has `"site-bar": true`.
- A local build does not have the bar, the Releases page or the Status page.
- The build moves the theme button of each page into the bar (`data-site-bar-tool`). The bar is the only bar of a page: with `sitePages.oneBar` in `package.json`, a second one fails the site check.
- The build reads only the files in `packages/site/data`. Before the build, the script `data:weekly` puts the newest weekly run of the joint benchmark in this folder. The section "The weekly run" tells how.
- The sweep section is the one exception. The page reads the branch `sweep-data` when it opens. The section "The sweep maps" tells how.
- The prose of the site is in `packages/site/content/*.md`. `pnpm lint:ste` examines it.

The data folder has these files:

| Path | Schema | What it holds |
|---|---|---|
| `data/joint/<run>.json` | `site-joint/1` | One result of the joint benchmark, from the `report.json` of the CI run `<run>`. |
| `data/response/<run>.json` | `site-response/1` | The record of the response explorer, from the `response.json` of the same report, with the facts of its sample. |
| `data/spaces/<engine>.json` | `site-space/1` | The strategy space of an engine, with its source and its date. |
| `data/examples/<name>.json` | `site-space/1` | An example space. The site labels it as an example. |
| `data/news.json` | `site-news/1` | The news, from the newest item to the oldest. |
| `data/joint-exact.json` | `joint-exact/1` | The exact reference on small inputs, from `packages/joint/scripts/exact-reference.ts`. |
| `data/joint-compact.json` | `joint-compact/1` | The compaction after the route over the corpus, from `packages/joint/scripts/compact.ts --report`. |
| `data/staleness.json` | `staleness-verdict/1` | The verdict of the newest staleness read (`docs/JOINT-BENCH.md`). The script `data:weekly` writes it from the artifact of the read. |
| `data/stamps.json` | `data-stamp/1` | The runs of each measured page, with their dates and engine versions, and a run in flight. |

The time `at` of `kpi.json` is the date of the oldest pair that the page shows, and the age of the data reads it (L132). The page shows the newest full run, and each short run of its date or later. The date of a pair is the date of the newest shown run that has it. So a short run refreshes only its own pairs, and old pairs do not read as new. The measure `pairs-shown` counts the shown pairs, with the date of the median pair. The measure `pairs-in-run` counts the newest cover run, with the date of that run. When no run is a cover run, it counts the newest full run. The measures `packers-measured` and `routers-on-compare` count each run with the versions of `packing` and `highways` of that run. Thus a run of some pairs of the cover adds its strategies. The date of such a count is the oldest of the newest dates of its names. So a default run after a cover run does not lower the coverage, and a new date does not make old coverage look new.

A run can have rows of a packer and no result of it, because the run skipped each of its inputs. Such a packer does not count in `packers-measured`. The function `skippedPacks` of `src/data.ts` finds it: all its pairs are in one output group of different routers, with the score 0 on each input. The compare page gives it the tag "no input in the newest run". A list below the packers gives the reason and the last result.

The packers `hole-degree`, `circle-quasi-physical`, `circle-threshold`, `front-chain` and `exact-strip` have no input in `joint-v2`, and the weekly run uses `joint-v2`. The shape run gives them a result on `joint-v3`. Then the tag changes to "result on joint-v3", and the count includes them. The list is `PACK_NEEDS` of `src/catalog.ts`. A test packs the inputs of the two corpora with each packer, so the list follows the pinned `packing`.

The measure `packers-without-result` counts the strategies of the pinned `packing` with no result in the runs of `packers-measured`. Its target is 0. The number goes up when the lock file has a new release of `packing`, because the newest full run is then of older code. The next weekly run and its shape run bring it down again. The compare page lists each of these strategies by name, with its reason.

The measure `coverage-shown` of `kpi.json` is 1 when the page shows a week view with its engine steps, and 0 when it does not. The build reads `sweep-data` at its start, as the page does, and the daily build reads it again. Its time is the latest night of the trend. A failed read gives a warning and no measure.

The measure `engines-current` of `kpi.json` counts the engines of the newest run that have the newest stable version on npm. The measure `engine-releases-behind-<engine>` counts the stable versions after the run. The build reads npm, and the daily build reads it again, so these numbers fall when an engine has a release. This limit is stricter than the freshness gate, on purpose. If npm does not answer, the file has no such measures, and each stamped page says that the gap is unknown. So the reading ages, and the KPI rules see it. A scheduled build stops when the last deploy also has no read of npm.

The measure `engines-current-at-start` counts the engines that were at most 1 minor version behind npm at the start of the newest run. Its time is the start of the run, and a later release does not change it. It reads only runs that started on 2026-11-17 or later. An earlier run gives no measure, and no other value takes its place. The page shows the same count beside the count of minor versions between each engine and npm at the build. It also says that it does not know if those versions change the result, because a count of versions is not a size of error.

The measure `routers-on-compare` counts the routers with a row in the newest joint run. Each one is a router or highway entry of the registry of the pinned `highways`. A router in a list of the site with no row does not count, because a list is not a comparison. A row of a router outside the registry, for example a member form of the portfolio, does not count. The measure `routers-keyed` gives the count of these registry entries, so a reader sees the count beside its denominator. The other families of the registry are parts of a router, so neither measure counts them. A test refuses the stored runs when a strategy of the pinned engines has no result and no named exception (`coverageFaults`). The exceptions are the packers of `PACK_NEEDS` that still wait for a shape run (`shapeExceptions`), so the data of that run can land. It compares only an engine whose run has the pinned version.

The compare page shows the same counts below its routers, for the packers and the routers. It gives the count of pairs of the cover run, and each denominator from the registry of the pinned engine. It also gives the engine versions of the run and of the site. A strategy with no row in the run is in a list with its reason. `src/run-counts.ts` makes these counts at build time from the same names as `kpi-sources.json`.

The measure `pairs-covered` counts the pairs of a packing strategy and a keyed router with a result. It reads the same runs as `packers-measured`. Two bench entries of one strategy count one time, and a packer that skipped each input gives no pair. The measure `pairs-keyed` gives the count of all such pairs. The section "A cover that grows" of `docs/JOINT-BENCH.md` tells how the first measure reaches the second.

The measure `space-configs-<engine>` of `kpi.json` counts the configs of the stored space of an engine in `data/spaces/` (L148). It is the count `base` of `spaceSize` with 3 levels of each numeric param, so it has no meta option. The measure `space-configs-product` counts the pairs of the two spaces. Its time is the date of the older file. A new release of an engine changes the count only after `scripts/engine-spaces.ts` writes the new space.

A run changes `data/stamps.json`. Set `inFlight` when a run starts on newer engines. Move the run to `runs` in the pull request of its data file. While a run is in flight, a test refuses another version of `packing` or `highways` in the joint benchmark (`inFlightFaults`). So a raise of an engine lands between two runs. The `runs` of a page name only the newest joint run, because the figures of the page come from it. An older result shows its own date in the list of results. The build stops when the stamp does not agree with the newest joint run. The Pages workflow runs the freshness gate on this file at each build and each morning. The age limit is the field `limit` (14 days), or a newer run in flight. The engine limit is 1 minor version behind npm at the start of the run. A run in flight for more than 14 days fails the gate, also when it is complete. So move it to `runs`, remove it, or put a resume run in its place in `inFlight`. A slow run whose jobs still end can also get the field `hold` in the stamp of each page. An example is `{ "until": "2027-01-12T04:14:00Z", "stallHours": 6, "reason": "The CI queue is full." }`. The gate then reads the jobs of the run. The hold ends 6 hours after the last end of a job, at `until`, or when the run fails. The time `until` is at most 24 hours after the age limit. The page always shows the real age of the data. The script `data:weekly` removes the hold with the run in flight. The text `reason` of the limit states its arithmetic: 7 days between two starts, 2 days for the run, and 5 days for a repeat.

`src/data.ts` holds the formats and their checks:

- The Vite config examines each data file with `checkDataFile`. A bad file stops the build, so the old site stays on Pages.
- The tests examine each data file again, and they give each space to `checkSpace` of `layout-contract`.
- The page examines the files again, and it shows a bad file in a red box.

### The targets of the measures

Each measure of `kpi.json` has a target with its date, or the reason for no target. A test holds this rule. A missed date stays in the list, so the gap stays in view.

| Measure | Target | Reason of the date |
| --- | --- | --- |
| `packers-without-result` | 0 by 2027-01-15 | One short run on `joint-v3` closes the gap |
| `routers-on-compare` | Each keyed router by 2026-11-20 | The plan of L131 |
| `pairs-covered` | 1000 by 2027-01-31, then each keyed pair by 2027-03-31 | 370 pairs on 2026-12-22, and 300 more in each weekly run |
| `engines-current`, `engines-current-at-start` | Each engine of the run by 2026-11-20 | The plan of L131 |
| `coverage-shown` | 1 by 2026-12-31 | The page shows it at each read |
| `explorer-live` | 1 by 2026-12-31 | The records of the weekly run of 2026-12-21 gave the first file. Each later weekly run gives its own file |

The measures `pairs-in-run`, `pairs-shown`, `packers-measured`, `routers-keyed`, `pairs-keyed`, `engine-releases-behind-<engine>` and `space-configs-*` have no target. Each one gives its reason in the field `noTarget`. The file shows this field. The input of the writer sets `requireTargets`, so the build stops for a measure that has no target and no reason.

## How an item updates the site

### The weekly run

The Pages workflow and the site check start `pnpm --filter @layout-contract/site run data:weekly` before each build. The daily build also starts it, so a finished weekly run is on the site within a day, with no commit (L162).

1. The script reads the list of the successful runs of `joint-bench.yml` on `main`. It takes the newest weekly run or release run that started after the run of `data/stamps.json` (`isWeekly` of `src/weekly-data.ts`). The first run `one timed run` is also a weekly run.
2. It downloads the artifacts `joint-report` and `joint-carry-audit` of that run. The versions of the engines come from `carry.json`.
3. It writes `data/joint/<run>.json` with `scripts/joint-data.ts`, and puts the run in the stamp of each page. It removes a run in flight that started earlier.

A manual run can have the title of a weekly run and another plan. So the script reads its `carry.json`: a weekly run carries from the run of the stamps, on `joint-v2`, with the cover. For another plan or a run with no `joint-carry-audit`, the script gives a warning and takes the run before it. It reads at most 3 runs in one start. So a manual run does not hide the weekly run.

A failed read or a bad result gives a warning in the log, and the committed data stays. The freshness gate then judges the age of the committed data, so a site that does not refresh turns red after 14 days.

The files are in the checkout of the build only. The next weekly run carries from the committed stamps, and GitHub keeps the artifacts of that run for 90 days. So start the script on your computer and commit its two files from time to time. The script gives a warning when the committed run is 60 days old. The option `--run <id>` takes a given weekly run.

### A new result of the joint benchmark

The joint bench starts each Monday at 04:14 UTC (L160). The scheduled run is a carry run from the newest run of `data/stamps.json`, with the cover and a pair budget of 5. Give the input `weekly` to a manual run for the same run. The stamps of the measured pages have an age limit of 14 days, and the freshness gate reads this schedule against the limit.

#### The run after a release of an engine

An engine is current when its newest release has a run in 3 days. The weekly run alone does not give that. So the workflow `release-run.yml` reads npm each day, and it starts the same carry run after a release. The probes of the carry leave only the pairs whose output changed, so a release that changes few strategies gives a short run.

The rule is in `src/release-run.ts`, and `scripts/release-run.ts` reads its facts. A run starts when each of these facts is true:

- The newest release of an engine is in the lock file of main. A run measures the engines of the lock file.
- No data file has the release, and no run ended with success after the release came into the lock file.
- No full run is active, and no full run started in the last 24 hours. So 4 releases in 2 days give at most 2 runs.
- No first run has the turn of this check. The section "The first runs" tells the rule.

A run that failed also counts for the 24 hours. The next day gives the release a second try. The script prints the state of each engine, and it gives a warning for a release with no run after 3 days. A failed read of npm stops the script.

The home page marks each result as a short run or a full run, with its run id. The mark is in the list of the results, above the figures and at the ranked pairs. The list of the coverage counts gives the same mark for the run of each name. The file `kpi-sources.json` has the mark in the field `kind`.

The home page states the newest run that measured each of its records, next to the age of the data. A carry and a short run do not move that date.

#### The shape run

Some packers need a shape that the corpus of the weekly run does not have. The shape run is a short run on `joint-v3` with only these packers, each with the routers `corners` and `portfolio`. The workflow `release-run.yml` starts it when no release waits for a run. The rule is in `src/shape-run.ts`, and a run starts when each of these facts is true:

- A packer has no result at the engines of the lock file, and no shape run at these engines had it.
- No run is active, and no shape run started in the last 24 hours.
- No shape run ended with success on these engines. After 3 failed runs, the script gives a warning and starts no more runs.

The shape run does not wait for a full run on the same engines. The lock file changes often, and a run that waits then has no day to start. For engines with no full run, the list `PACK_NEEDS` names the packers. The result stays out of the site until the full run on these engines ends.

The list of the runs tells the kind of a run by its title. The field `run-name` of `joint-bench.yml` gives a run of some pairs the title "Joint bench, short run on" with its corpus. So a short run does not count as the run of a release.

The script `data:weekly` also takes a shape run that ended with success. It takes the newest one with the engines of the newest full run, and it looks at the 5 newest shape runs. It reads the engines from the lock file of the commit of the run, and writes the data file with `--short on`. The stamps do not change. A run of other engines gives no file.

The `corpus` of a shape run is `joint-v3`, and its `pair-budget` is `5`. A person can also start the workflow with these inputs. For the engines of packing 0.21.1, the pairs are:

```text
circle-quasi-physical+corners,circle-quasi-physical+portfolio,circle-threshold+corners,circle-threshold+portfolio,exact-strip+corners,exact-strip+portfolio,front-chain+corners,front-chain+portfolio,hole-degree+corners,hole-degree+portfolio
```

#### The first runs

Some code of the bench is ready, and only its first run in CI is open. Such a run needs one start of a workflow with fixed inputs. The list `FIRST_RUNS` of `src/first-runs.ts` has these runs as data, and the workflow `release-run.yml` starts them one after the other. So no person copies a list of pairs into a form.

| Run | Workflow | What it gives |
| --- | --- | --- |
| `skeletons` | `joint-bench.yml` | The claims K1 to K9 and their decision ([JOINT-BENCH.md](JOINT-BENCH.md)) |
| `optimizer on each input` | `joint-bench.yml` | The 6 optimizer pairs on `joint-v2`, with an optimizer that reads each kind of input ([OPTIMIZER.md](OPTIMIZER.md)) |
| `confirmation` | `joint-bench.yml` | The test of the first joint default on fresh seeds |
| `promotion` | `promotion.yml` | The test of the 9 configs of night 1 |
| `vectors` | `vectors.yml` | The large set of vectors for the page `objective.html` |
| `recorded sizes` | `joint-bench.yml` | The 6 base pairs on `joint-v4`, whose data goes to the site |
| `one timed run` | `joint-bench.yml` | A weekly run with one timed run over 60 s |

A run starts when each of these facts is true:

- No release run and no shape run is due, or the first runs have the turn.
- No full run, no run of some pairs and no other first run is active.
- No run with its title ended with success, and none started in the last 24 hours. After 3 failed runs, the script gives a warning, and the next run of the list can start.

The first runs take turns with the other runs (`checkPlan` of `src/first-runs.ts`). They have the turn when the newest run before the check was a weekly run, a release run or a shape run. With a release each day and no turns, no first run starts. A test has such days, and there each first run starts and a release waits one check at most. A first run that failed also used its turn.

The rule finds a run by its title. Two runs on one corpus have different titles, because the input `label` of `joint-bench.yml` goes into the title.

The script `data:weekly` writes the data file of the run `recorded sizes`, as it does for a shape run. No other result has the corpus `joint-v4`, so a run of older engines counts too. For the other runs, a person reads the report and writes the result in the docs. Then remove the run from `FIRST_RUNS`.

#### The check of the weekly run

The freshness gate reads only `data/stamps.json`. It does not see a weekly run that ended without success until the age limit passes. On 2026-11-18, GitHub cancelled one shard of the weekly run of 2026-11-16 after 184 minutes. The job limit did not stop the shard, and the other 63 shards and the job `analyze` passed. The run thus ended as cancelled, and its data did not go to the site. The gate went red 4 days later.

The workflow `weekly-check.yml` reads the runs of Joint bench on main from GitHub. It starts when a run of Joint bench on main ends, on a push that changes the stamps, and each day. The rule is in `src/weekly-check.ts`, and `scripts/weekly-check.ts` starts it. The check fails in these cases:

- The run in flight or the newest scheduled run ended without success. The message names each shard that ended badly. It also tells if the job `analyze` passed, because then the report of the run can still give the site data.
- A shard of one of these runs ended badly before the end of the run.
- The run in flight is not one of the 20 newest runs of Joint bench on main.
- The run in flight ended with success more than 3 days ago, and its stamp is still in `inFlight`. Until 3 days, the check gives a warning.

A later full run that ended with success replaces a failed scheduled run. A run of some pairs, an analysis and a confirmation are not full runs, because they give no data for the site. The check gives a warning when no scheduled or manual run started in 9 days.

#### The data file of a result

The steps below are for a manual run. The records of a run are CI artifacts, and the repository does not keep them. Thus each result adds one compact file, made from the `report.json` of the run.

1. Download the report of the run: `gh run download <run> -R metrograph-labs/layout-contract -n joint-report -D <dir>`. A later analysis of the records of `<run>` keeps its report as the artifact `joint-report-of-<run>` of the later run.
2. Make the data file. Use an absolute path for the report:

   ```sh
   pnpm --filter @layout-contract/site run data:joint -- <dir>/report.json --run <run> --date <YYYY-MM-DD> --item <id> --versions highways=<v>,packing=<v>
   ```

3. Commit `packages/site/data/joint/<run>.json`. The site shows the newest result first, and a list gives the other results. Give `--cover on` for a cover run. The site marks that result and tells that its floors do not compare with older runs. Give `--short on` for a short run of some chosen pairs (the workflow input `pairs`). The site marks it, and opens on the newest full run. A short run is not a cover run, so the script refuses both flags on one file. Until a cover run is in `data/joint/`, each covered entry has the tag "waiting for the first cover run". The next build removes the tag when that file lands.

The option `--response <dir>/response.json` also writes `data/response/<run>.json`, the record of the response explorer. `bench.ts analyze` puts `response.json` beside `report.json`. Keep only the newest file, because each file has approximately 3 MB. The weekly run gives this option itself, so the explorer shows the run of the home page. A bad or a too long `response.json` gives a warning, and the site then shows the run without a new record of the explorer. For a run whose report has no `response.json`, make the file with `packages/joint/scripts/response.ts --report on`. Then give its path to the script: `data:weekly -- --run <id> --response <file>`.

A run that kept records of an earlier run (a carry, L147) gives three more options:

- `--carry <dir>/carry.json`: the summary of the carry, from the artifact `joint-carry-audit` of the run.
- `--measured-run <id>`: the id of the earlier run that measured the kept records.
- `--measured-date <YYYY-MM-DD>`: the date of that run.

The script refuses one of these options without the other two. The page then shows the date of the measure run next to the date of the run, with the count of the kept records. A code bridge (rule B, `docs/JOINT-BENCH.md`) also shows its two commits and the size of its code audit. It also shows the 95 % upper bound of the rate of a difference. The age of the data reads the date of the run.

The script `scripts/joint-data.ts` keeps the headline cell (the rule `all` with the cap 1.25) and the same cell on the stress inputs. It also keeps the 6 cells of the headline inputs and the predictions of the run. The corpus is `joint-v2` by default. The option `--corpus` changes it.

### The strategy space of an engine

Each engine of `ENGINE_SPACES` has a file `packages/site/data/spaces/<engine>.json` with the schema `site-space/1`. Run `pnpm --filter @layout-contract/site run data:spaces -- <YYYY-MM-DD>` to write these files from the installed engines. A test fails if a file is missing, or if its space is not the space that the engine publishes. Thus a new engine version with a new space needs this script.

The release train starts the root script `release-train:update` after the install of each update. That script writes these files and `docs/measure-survey.json` with the date of the update. It also writes the strategy catalog of the joint bench. Thus the pull request of the train that updates an engine holds its new space file.

```json
{ "schema": "site-space/1", "source": "packing 0.3.0", "date": "2026-11-02", "space": { "schema": "strategy-space/1", "engine": "pack", "version": "1", "stages": [] } }
```

The field `space` is the value of `packSpace` or `routeSpace`, as JSON. The site shows an engine space before the example.

### A news item

Add the item at the top of `items` in `packages/site/data/news.json`. Take the date and the pull request numbers from `git log` of `main`. Do not type a version in an item. The release page has the versions, from the changelog and the tags, and the data check refuses a typed version.

### The sweep maps

The section shows the trend of the space coverage (`docs/SWEEP.md`, "The trend"). The nightly sweep writes the data, so the site needs no commit for a new night.

- The page reads `index.json` of the branch `sweep-data` from `raw.githubusercontent.com`. This host sends `Access-Control-Allow-Origin: *`.
- Then it reads `epochs/<latest>/surrogate-trend.jsonl`. It keeps the records of the latest epoch with the variant `blocks`, one for each night, in night order.
- A night with two records keeps the later line. A line with bad JSON or a bad record does not stop the page. The page counts and skips it.
- `src/coverage.ts` holds the checks and the week view, with no DOM. `src/sweep.ts` reads the files and draws the section. `src/coverage.test.ts` examines both.
- The page shows a loading state first. A failed read shows the reason and a link to the branch.

The section shows these parts:

- The tiles of the latest night: the held-out median skill, the overfit gap, the covered share, λ, the rows and the configs. A λ at the edge of its list gets a mark.
- A chart of the held-out median skill of each night, with its band from q10 to q90, and the in-sample median as a second line.
- A chart of the guard lines: the covered cells, the cells with 20 rows or more and the cells with rows.
- A table of the numbers of each night, and the links to the file and to the CI run of the latest record.

The week view compares the latest record with the newest record of at least `WEEK_DAYS` (7) days before it. A change of the held-out median skill below `FLAT_WEEK` (0.01) in absolute value is a flat week. The page labels it "flat week: a finding to explain". With one record, the page tells that the trend starts with the next night.

Each engine release starts a new epoch, and an epoch is often shorter than a week. So the week view reads across epochs (L52). The index gives a chain of the epochs through `step.from`, newest first, with at most `MAX_CHAIN` (8) epochs. The page reads back along the chain until the line covers a week, or until the chain ends. A failed read of an older epoch gives a shorter line, not a failed section.

The week view also has a line on the coverage of the whole space. It gives the covered cells over all cells of the space, at the two nights. When the skill did not rise, the line gives the cause from the counts (`coverageWeek`). The cause is new engines, no new rows, new covered cells, or more rows of the same cells.

The charts draw this line, with a mark at each engine step. When the two nights of the week are in different epochs, the note gives the move of the skill at each step. It also gives the sum of these moves, and the part of the change inside the epochs. Each step fits the surrogate on new data, so only the part inside the epochs is a change of the sweep.

### The efficacy maps

Below the trend, `src/efficacy.ts` shows the file `epochs/<epoch>/efficacy.json` of the branch `sweep-data`. `docs/SWEEP.md` has the method and the rule of a win. The part has these elements:

- The sentence of the result: the regions that win over the best single config, and those that win over the incumbent.
- Two charts of the gain of each region, one for each reference, with the corrected intervals. A table has the numbers, and a line gives the regions with no read.
- A chart of the score against the time, with the front, and a chart of the performance profiles.
- The tables of the configs, of the fronts of each kind and of the profiles.
- A chart of the effect of each feature value on one measure of one config. A list selects the fit.

### The atlas of the joint space

Below the maps, `src/atlas.ts` shows the file `epochs/<epoch>/atlas.json` of the branch `sweep-data`. `docs/ATLAS.md` has the method. The part has these elements:

- The sentence of the result: the count of the solved regions, their share of the specs, and the longest lead of an open region.
- The table of the regions. Each row has the leader, its margin, its confidence, the bound, the days of its lead and the proof of a solved region.
- A chart of the effect of one change, and a chart of the share of each stage in the variance of the score.
- The table of the strategies with their method, cost and guarantee. Each claim has its basis.
- The response of one strategy to each feature value, next to the leader of the region. A list selects the strategy.

The two lists come from `longSelect` in `src/ui.ts`. A name in these lists can be longer than the screen of a phone. The name wraps in the closed control, and the control stays inside the screen. The names come from the sweep of the night, so the site check sees a new name only after it lands. `src/select-width.test.ts` finds a list with no width limit before that.

The first nights of an epoch have no map. So the page looks back along the chain of the epochs, over at most `MAP_EPOCHS` (3) epochs. It tells when a map is of older engines. With no map in these epochs, the page tells that there is no map yet. A failed read or a file that the parser refuses shows its reason, and no older map hides it.

## The joint pages

The compare and the playground are the pages `compare.html` and `playground.html`. Both use the joint runner of the benchmark in a Web Worker, one pair at a time. The page stays responsive, and the button "Stop" ends the worker.

- **Compare all pairs:** pick one input, then the packers, the routers and the joint pairs. All are on by default. The page draws each pair, with its verdict of the floor, its score, `joint.fill`, the pass-through count, the overflow and the time. The order is the order of the benchmark: the fewest misses, then the highest score.
- **Playground:** pick any packer, any router and any joint option, and set each option. The page shows the config id of the joint config and the record of the pair.

A joint pair packs, routes, then packs again with more space for the lanes of the routes. The joint options are the stage `lanes.mode` of the joint space:

- `max` and `sides` are the lane pairs of L13. Their params are `passes`, `clearance`, `space` and `cap`.
- `iter` is the iteration of L11, with the param `rounds`.
- The box **Compact the layout** of the playground starts `compactRun` after the route. The page then shows the layout before and after, with one scale, and the address holds `compact=1`.
- The option `none` of the playground sets no lane pass. It is not an option of the space, because the stage is optional.

The control "Best by" of the compare page changes the objective of the order (`docs/OBJECTIVE.md`). The worker sends the record of each pair, so the page ranks the finished pairs again with no new run.

The compare takes inputs of up to 100 boxes. The playground takes each input, and it shows a warning above 100 boxes.

### Where the lists come from

The Vite plugin `jointCatalog` makes the module `virtual:joint-catalog` at build time. A new strategy or option of an engine shows up after the next build, with no change of the site.

| List | Source |
|---|---|
| The packers | `strategies`, `composites` and `shapeStrategies` of `@mark1russell7/packing`. The entries are `PACK_ENTRIES` of `@layout-contract/joint`. Each other strategy gets one entry. |
| The routers | `listStrategies(STRATEGIES, "router")` of `@mark1russell7/highways`, the highway strategies of `HIGHWAY_ROUTERS`, then `portfolio`. They are `ROUTERS` of the joint benchmark. The list then has the open routers of `OPEN_ROUTERS`. The benchmark does not race those routers, and only the playground uses them. |
| The options of a router | The strategy catalog of `highways` (`@mark1russell7/highways/strategy-catalog.json`): the line of each router, and the range, the default and the text of each option. A keyed router with no record stops the build. The member forms of the portfolio have no record, so the router objects give their options. |
| The options of a packer | The strategy catalog of `packing` (`@mark1russell7/packing/strategy-catalog`): the line of each strategy, and the range, the default and the text of each option. An option without a default starts on "default", so the engine keeps its own rule. `PACK_SPACE_OPTIONS` and `packSpace` give the members, the conditions, and the names of the tables of `select`, `portfolio`, `restarts` and `side-anchors`. |
| The joint pairs | `laneEntries()` and `iterEntries()` of `@layout-contract/joint`: 18 lane pairs and 18 iteration pairs. They are the named configs of `JOINT_SPACE` after the pairs of the product. `optimizeEntries()` gives 6 optimizer pairs more ([OPTIMIZER.md](OPTIMIZER.md)). They are on the compare page, and the joint benchmark has the rows of their first run. |
| The joint options | `laneSpace()` of `@layout-contract/joint`. |
| The inputs | `jointCorpus("joint-v2")`. The build compares each hash with the committed manifest. |

The site makes the two spaces from the lists, with one option for each strategy and each router. A record names a strategy and its options, so the first form does too.

The button **Each stage** of the playground opens a second form of a side. `src/stage-form.ts` makes it from the stages of `packSpace` or `routeSpace`:

- The state of the form is a config of the space. A choice that breaks a constraint also changes the other stages, and the form names them.
- A meta option, for example `portfolio`, hides the other stages and shows the stages of each member.
- The page reads the space from `data/spaces/` when a person opens the form, so the first load does not hold it.
- The worker makes the entry with `configEntry` or `routeConfigEntry`, the functions of the benchmark. The entry has the id `cfg-` and the config id.
- The address holds the config in `packStages` and `routeStages`.

Since `highways` 0.26.0, `routeSpace` has a point for each of the 188 routers of the page. Up to 0.24.2, 11 routers had no point.

The joint space is `jointSpace(pack, route)` of `@layout-contract/joint`, the function that also makes `JOINT_SPACE`. Thus the site and the benchmark have one joint space. Its named pairs are each pack entry of the site with each router of `ROUTERS`, then the joint pairs. The playground gives the current counts.

The worker gives the joint pairs to `pairRuns` as `lanes`, `iterate` and `optimized`. For a lane choice of the playground, `configRun` gives the lane entry or the iteration entry.

The test `src/completeness.test.ts` fails when a strategy, a router or an option has no place on the pages.

## Your objective

The page `objective.html` answers an objective of the reader from the stored vectors (`docs/OBJECTIVE.md`, "The answer from stored vectors"). It starts no layout.

- The reader takes a named objective, or gives a weight from 0 to 5 to each part of a mix. The page then shows the best pair for all inputs and for each region.
- A region with a leader other than the leader of all inputs has a tag. A button shows only these regions.
- For a new input, the reader gives its features. The page gives three predicted pairs, and tells how good such a prediction is on inputs that it did not see.
- One line tells in how many of the named objectives the prediction beats one pair for all inputs. The page calculates it from the file.
- The address holds the objective, the weights and the features. A link opens the same answer.
- The page loads the file of `data/vectors/` by address, so no other page loads it. A failed read shows its reason.
- `src/your-objective.ts` holds the parts without a browser. Its test examines the file, and fails when the file has no values for a measure of the page.

To make the file again, run `node scripts/vectors.ts --out ../site/data/vectors/joint-v2.json --date <date>` in `packages/joint`. It takes approximately 4 minutes on one core. The file holds no times, so the load of the computer does not change it. The larger set of `docs/OBJECTIVE.md` runs in CI. The build of the site takes its file (`docs/OBJECTIVE.md`, "The refresh of the site").

## The response explorer

The page `response.html` mounts the explorer of `site-pages` on the newest file of `data/response/`. A visitor chooses a measure, varies one or two dimensions, and sees the points, the fit and the held-out error.

- The page states the sample, the run and the versions of the engines above the explorer.
- The build examines each file, and a bad file stops the build. The limit of a file is 6 million characters.
- Only this page loads the file. The other pages have a link to the page, and the link comes with the first file.
- The site check of each pull request opens the page in a frame of 1280 px and in a frame of 390 px. It changes the dimension and the measure, and it examines the points, the fit, the band and the held-out error of each choice.
- The measure `explorer-live` of `kpi.json` is 1 when the first view has points, a fit and its held-out error. It is 0 before the first file.
- The first view shows the fill over the packers on one spec, because each packer of the sample ran on that spec.

## Local commands

From the root of the repository:

- `pnpm --filter @layout-contract/site run dev` starts the site on a local server.
- `pnpm --filter @layout-contract/site run build` writes the site to `packages/site/dist`.
- `pnpm --filter @layout-contract/site run test` examines the data files and the sections.

## The prediction for the first build

This prediction comes before the first Pages build (L42). The scores of the local claims come from the local build and tests. The CI claims stay open until the first CI results.

| Id | Confidence | Claim |
|---|---|---|
| W1 | 0.85 | The first Pages run, after the Pages source is "GitHub Actions", builds and deploys in less than 5 minutes. |
| W2 | 0.9 | The page weight is less than 300 KB: the HTML, the CSS and the JavaScript, before compression. |
| W3 | 0.9 | Each section with data shows the date of its data, and the sweep section tells that it has no data. |
| W4 | 0.95 | A data file that is not valid JSON, or that does not pass its check, makes the build fail. |
| W5 | 0.5 | At a width of 360 px, the page has no horizontal scroll, in the light theme and in the dark theme. |
| W6 | 0.45 | The CI of the pull request passes on the first push, with no fix commit. |

W5 and W6 are the risky claims. The tables, the long pair names and the strategy-space view are the risks of W5. The check `check:api` needs a build, so only CI starts it. It and the frozen install of CI are the risks of W6.

### The local scores

| Id | Score | Facts |
|---|---|---|
| W1 | open | The local build takes less than 1 second. The install and the deploy of CI are not in this time. |
| W2 | held (local) | The build is 143.6 KB: the HTML 3.4 KB, the CSS 10.7 KB and the JavaScript 129.5 KB. With gzip, the total is approximately 40 KB. |
| W3 | held (local) | The tests of the sections find the run date of the joint result, the date of the example space and the date of the news. |
| W4 | held (local) | A joint file without its fields and a file with broken JSON each stopped the build with exit code 1. |
| W5 | open | The local checks start no browser. |
| W6 | open | CI starts after the push. |

## The prediction for the joint compare and the playground

This prediction comes before the code of roadmap item L43. Before this prediction, we read the registries of the engines and timed 2 inputs in Node.

| Id | Confidence | Claim |
|---|---|---|
| J1 | 0.7 | The full compare of 130 pairs on a 100-box input of `joint-v2` finishes in less than 8 seconds in a desktop browser. |
| J2 | 0.5 | The new pages and their worker add less than 300 KB of JavaScript after gzip. |
| J3 | 0.9 | The joint runner operates in a browser bundle after one change: `runEnv` moves to a Node file. `packages/layout-contract` does not change. |
| J4 | 0.85 | The completeness test finds 3 strategies of `packing` that the bench does not use: `push`, `portfolio` and `aspect-fit`. It finds no such router. |
| J5 | 0.45 | The spaces that the site makes from the registries pass `checkSpace` at the first test run, with no fix. |
| J6 | 0.8 | Each declared option has a control. At least 85% of the controls set a value. The other controls show a fixed value, for example a function. |
| J7 | 0.6 | The records of the new pair-by-pair runner are the same as the records of `runInput`, so the parity tests pass with no change. |
| J8 | 0.4 | The CI of the pull request passes on the first push, with no fix commit. |

J2, J5 and J8 are the risky claims. The size of `highways` is the risk of J2: its build is 945 KB before minification. The special values of `highways` (for example `Infinity`) are the risk of J5.

### The local scores of the joint prediction

| Id | Score | Facts |
|---|---|---|
| J1 | open | The local checks start no browser. In Node, the built worker did 160 pairs on the preset "bundled" (100 boxes) in 7.7 seconds. The 130 bench pairs on a corpus input of 100 boxes took 2.4 seconds. |
| J2 | held (local) | After gzip, the worker is 143 KB, the catalog 16 KB, the compare page 4 KB and the playground 6 KB. A shared chunk is 21 KB. The total is less than 200 KB. |
| J3 | held | `runEnv` moved to `src/env.ts`. The new entry `@layout-contract/joint/browser` does not export it, `plan.ts` or `split.ts`. `packages/layout-contract` did not change. |
| J4 | held | The extra packers are `push`, `portfolio` and `aspect-fit(select)`. Each router of `highways` is a bench router. |
| J5 | held | The two spaces and the joint space passed `checkSpace` at the first probe, with no fix. |
| J6 | held | Each declared option has a control. 103 of the 117 controls set a value (88%): 101 params and the 2 controls of the wrapped strategy. 14 controls show a fixed value: a function, a list or an object. |
| J7 | held | The parity tests of `packages/joint` passed with no change. A new test compares `pairRuns` with `runInput`. |
| J8 | open | CI starts after the push. |

## Read a live page

The workflow `page-read.yml` reads pages of the live site in a browser, so a reader does not use a local browser.

- Start it with `gh workflow run page-read.yml -R metrograph-labs/layout-contract -f pages="index.html compare.html"`.
- The artifact `page-read` holds one full screenshot and one set of crops for each page, width and color scheme.
- Read the crops. A full screenshot of a long page scales down too far to read. A crop has the native scale and is at most 1,000 pixels tall.
- The name of a crop gives its page, width, scheme, section and number, for example `index-html-390-dark-spaces-01.png`.
- `tags.txt` gives the counts of the tags, the overflow, the errors and the crops of each read.
