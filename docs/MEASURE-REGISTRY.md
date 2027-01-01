# The measure registry

The registry gives one entry for each measure. An entry is a `MeasureSpec` with four more facts:

- `source`: the npm name of the package that computes the measure.
- `noise`: the cause of a change of the value when the layout does not change.
- `normalize`: the rule that maps a value to a loss from 0 to 1.
- `cost`: the order of growth of one read. This fact is optional.
- `planned`: the reason that no code computes the measure yet. This fact is optional.

`MEASURE_REGISTRY` holds the entries of the joint measures. Each engine keeps the specs of its own measures. An engine adopts the registry with `measureEntry(spec, facts)` when it adds a measure. `checkRegistry` gives the faults of a list of entries.

## Units

Each source uses one word for one quantity. `unitFault(spec)` gives the fault of a unit, and `checkRegistry` gives it for each entry.

- A value from 0 to 1 has the unit `share` (`SHARE_UNIT`). A flag of 0 or 1 also has the unit `share`, because a record averages the flags.
- The unit `share` needs `min` 0 and `max` 1.
- A unit text that names a range, for example `0 to 1`, `0 or 1` or `-1 to 1`, is a fault. The range goes in `min` and `max`.
- The words `boolean`, `fraction` and `proportion` are faults. The unit is `share`.
- A value with a range and no other unit, for example a correlation from -1 to 1, has the unit `no unit` (`NO_UNIT`).
- `readUnit(text)` gives the word of the registry for a unit text of an engine, and the range that the text names. It changes a word only when the value stays the same.
- A length of a stability measure has the unit `W`: the width of the container. A stage with no container uses the width of the bounding box of the boxes.

## Planned measures

A planned measure has a spec, but no code computes it. Its entry has the field `planned` with the reason. A planned entry has no cost. `normalizeMeasure` gives an `Error` for a planned measure, so an objective cannot use it. The measure stops being planned when its code ships.

## Noise

| Kind | Meaning |
| --- | --- |
| `exact` | The value is a function of the layout. Two reads of one layout give the same value. |
| `sampled` | The value is an estimate from a seeded sample. Another seed gives another value. |
| `timed` | The value is a time of the machine. Each read gives another value. |

`measureEntry` gives the kind `exact` when the facts have no noise.

## Normalization

`normalizeMeasure(value, entry)` gives the loss of a value. The loss 0 is the best value. The value must be in the range `min` to `max` of the spec. A value outside the range gives a `RangeError`. The `min` of a spec can be `-Infinity`.

| Rule | Loss for `lower` | Loss for `higher` | Use |
| --- | --- | --- | --- |
| `range` | `(v - min) / (max - min)` | `1 - (v - min) / (max - min)` | a measure with a finite `min` and `max` |
| `scale` | `d / (d + half)` | `half / (d + half)` | a measure with a finite `min` and no upper limit. `d` is `v - min`. |
| `none` | no loss | no loss | a measure with no agreed scale |

- The loss of the rule `scale` is 0.5 at `min + half`. Each `scale` entry gives the reason of its `half`.
- Each `none` entry gives the reason that the measure has no scale. The registry gives no guess.
- An objective compares two values of a `none` measure with `compareMeasure`, or ranks the values of a set.
- Without a rule in the facts, `measureEntry` gives `range` for a finite range. For the other ranges, it gives `none` with the reason `NO_FINITE_RANGE`.

## Cost

The cost is a sum of terms, for example `n + e^2` or `n + p + e log e`. The variables are:

- `n`: the boxes.
- `e`: the edges.
- `p`: the points of the routes.

A term is `1`, a variable, a variable with `^2` or `^3`, or one of these with `log` and a variable. An entry without a cost has a cost that is not known.

## The joint entries

| Measure | Cost | Normalization | Reason |
| --- | --- | --- | --- |
| `joint.fill` | `n + p` | `range` | The hull holds the boxes and the points of the routes. |
| `joint.aspectError` | `n + p` | `scale`, half ln 2 | An aspect at a factor of 2 from the target has the loss 0.5. |
| `joint.spill` | `n + p` | `range` | Each segment of a route meets the box hull one time. |
| `joint.straight.crossings` | `n + e^2` | `none` | The count examines each pair of straight edges. A count of crossings has no agreed scale. |
| `joint.straight.length` | `n + e` | `scale`, half 1 | An edge as long as the side `S` of the square of the box area has the loss 0.5. |
| `joint.stability.mean` | `n + p^2` | `none` | `jointStability` compares each kept box one time, and each kept route with the Fréchet distance. The move of a box has no upper limit. |
| `joint.stability.moved` | `n + p^2` | `range` | The comparison of the boxes and the routes is the same. |
| `joint.proxy.rank` | `n + p + e log e` | `range` | The rank correlation sorts the lengths of the edges. |
| `joint.route.length` | `p` | `none` | A length in layout units has no agreed scale. |
| `joint.ms` | `1` | `none` | The noise is `timed`. A time of the machine has no agreed scale. |

## The structure entries

`STRUCTURE_MEASURES` holds the entries of the measures that the contract computes. `docs/OBJECTIVE-FAMILIES.md` gives the reason of each measure.

| Measure | Cost | Normalization | Reason |
| --- | --- | --- | --- |
| `structure.groups.silhouette` | `n^2` | `range` | It reads the distance of each pair of boxes. |
| `structure.neighbors.kept` | `e + n^2 log n` | `range` | It sorts the boxes by their gap to each node. |
| `structure.bundle.purity` | `p log p` | `range` | It sorts the ends of the segments on each infinite line. |
| `structure.node.crossings` | `p^2` | `none` | A count of crossings has no agreed scale. |
| `structure.node.ink` | `p log p` | `none` | A length in layout units has no agreed scale. |
| `structure.node.angle` | `p + e log e` | `range` | It sorts the directions of the lines at each node. |
| `structure.node.shared` | `p^2` | `range` | On each stretch it reads each line that is there. |

## The survey

`docs/measure-survey.json` lists the measures of each package that the joint bench installs. The schema is `measure-survey/1`. `node scripts/measure-survey.ts <YYYY-MM-DD>` in `packages/joint` writes the file. A test compares the file with the installed packages, so an engine update makes the test fail until the survey is written again. The root script `release-train:update` writes the survey after the install of each update of the release train.

- `checkSurvey` gives the faults of a survey.
- `surveyEntries` gives the registry entries of a survey. A test runs `checkRegistry` on them, so the one registry holds the measures of the three packages.
- `surveyFindings` gives the facts for the idea queue.

A row has the unit in the words of the registry. The field `declaredUnit` keeps the text of the engine when it is another word. The row also has the noise, the cost and the scale of the measure.

The engines do not declare a noise or a cost. `packages/joint/src/measure-facts.ts` gives these facts for each family of measures:

- The cost of a `highways` family is the cost class of its measure notes. The cost does not include a second run of the engine.
- The cost of a `packing` family comes from the code of its measures.
- A family is `sampled` when a seed decides a part of its value. The seed selects a sample above a size, an order, an edit or a second run.
- A new measure of an engine without facts fails a test.

The findings are:

- The count of the distinct ids, and the count of each source.
- The ids that two sources declare with another unit or direction.
- The twins: two measures of two sources with one name after the stage, for example `pack.fill` and `joint.fill`, and another unit or direction.
- The ids without a range, which an objective cannot normalize.
- The count of each unit.
- The ids without a cost.

### The survey of 2026-11-09

The survey reads the contract of this repository, `packing` 0.10.2 and `highways` 0.15.0. These are the versions of the joint bench. On this day, npm has `packing` 0.15.2 and `highways` 0.16.1.

The first survey read the contract 0.9.5:

- The survey has 160 distinct ids: 10 of the contract, 34 of `packing` and 116 of `highways`.
- No id has two units or two directions.
- Three twin names have another unit word:
  - `fill`: `joint.fill` is "0 to 1", and `pack.fill` is "share".
  - `stability.mean`: `joint.stability.mean` is "W", `pack.stability.mean` is "container widths", and `route.stability.mean` is "units of the board".
  - `stability.moved`: `pack.stability.moved` is "share", and the other two are "0 to 1".
- The 116 measures of `highways` have no range. The rows of `MEASURES` have no `min` and no `max`.

After the unit rules of L65 part 2, the contract uses `share`, and the twin `fill` has no conflict. Two twins stay, with 6 of 160 ids: `stability.mean` and `stability.moved`. The units of `packing` and `highways` change in the next version of each. The main branches have the change since 2026-12-22, and 0.20.0 of each engine does not have it:

- `highways`: `min` and `max` on each row of `MEASURES`. The unit `share` for each share and flag, `no unit` for a signed range, and `W` for the lengths of stability.
- `packing`: the unit `share` for the rows `0 to 1` and `boolean`, and `W` for the lengths of stability.

The L65 predictions:

- R1 (p 0.8, 60 or more distinct ids) holds: 160.
- R2 (p 0.4, 15 % or more of the measures with a missing or conflicting unit or direction between two sources) does not hold. The twins hold 8 of 160 ids (5 %), and each conflict is a unit word.

The ideas of the survey, and their state:

- One word for a share from 0 to 1 in each source: the unit rules above. The contract follows them, and `packing` and `highways` change in their next versions.
- A range for each row of the `highways` measures, so that an objective can normalize them: the version of `highways` after 0.20.0. Until then, a row with no range gets the rule `none` with a reason.
- One unit for the length of stability in each stage: `W`.
- A spec with no code is debt. The two joint stability measures were planned at that time. The stability read of the sweep (`docs/SWEEP.md`) computes them since 2026-12-22.

### The survey of 2026-11-13

The joint bench moves to `packing` 0.17.3 and `highways` 0.17.1 (L163). Thus `docs/measure-survey.json` reads these versions.

- The survey has 164 distinct ids: 10 of the contract, 34 of `packing` and 120 of `highways`.
- The 4 new ids are of `highways`: `route.bundle.reach`, `route.crossings.pairs.low`, `route.crossings.pairs.high` and `route.crossings.pairs.contact-sampled`.
- No id has two units or two directions. The two twins stay: `stability.mean` and `stability.moved`, with 6 of 164 ids.
- The 120 measures of `highways` have no range.
- R1 holds: 164. R2 does not hold: the twins hold 6 of 164 ids (4 %).

### The survey of 2026-12-22

The contract has 9 more measures: the structure family and the two orbit measures. The survey has 174 distinct ids: 19 of the contract, 35 of `packing` and 120 of `highways`. No id has two units or two directions, and the two twins stay.

The survey keeps the range of a row of `highways` as soon as the row has one. Thus an update of the engine gives each route measure its rule, with no change of code here.

### The survey of 2026-12-24

The survey has the same 174 ids and the same versions of the engines. `checkRegistry` gives no fault for the 174 entries. Before this survey, it gave 38 faults, and no entry had a cost.

- Each measure has a noise and a cost. `joint.ms` and `pack.search.ms` are `timed`, so an objective refuses them.
- 37 measures of `highways` have a range from their unit text. The other 83 have no range until the next update of the engine.
- The twin `stability.moved` has no conflict. One twin stays: `stability.mean`.
- The version 0.20.0 of `highways` divides the stability lengths by the unit of the board. The version 0.22.0 divides them by `W`, so its values differ. A new word is thus not sufficient, and the conflict stays until the update.
- A read of the 143 rows of `highways` 0.22.0 gives 0 conflicts, 0 twins and 0 faults of the registry. Then only the 3 measures of the closed gap have no range.
- The values of the study in `docs/OBJECTIVE-FAMILIES.md` do not change.

### The survey of 2026-12-25

The joint bench moves to `packing` 0.21.1 and `highways` 0.23.2. The survey has 203 distinct ids: 19 of the contract, 38 of `packing` and 146 of `highways`.

- No id has two units or two directions, and no twin stays. Each source gives the stability lengths in `W`.
- 3 measures of `highways` have no range. A closed list of a test holds them.
- The values of `route.stability.mean` differ from the values of 0.20.0, because the divisor changed. Do not compare the two.
- The bench moves to `packing` 0.22.1 and `highways` 0.24.0 on 2026-12-28, and to `highways` 0.24.2 on 2026-12-29. It moves to `packing` 0.22.3, `highways` 0.26.0 and then `highways` 0.27.0 on 2027-01-01. The counts of this list stay the same.
