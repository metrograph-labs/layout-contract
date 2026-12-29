# The objective spec

An objective tells what a good layout is. It is data (`layout-objective/1`), so a page, a bench and a packer can use the same one. `rankByObjective(candidates, objective, registry)` is the one evaluator. It ranks the layouts of one input, best first.

## The form

```json
{
  "schema": "layout-objective/1",
  "id": "compact-then-neat",
  "tiers": [
    { "terms": [{ "measure": "joint.fill" }], "tolerance": 0.01 },
    { "terms": [{ "measure": "route.crossings.pairs", "weight": 2 }, { "measure": "route.overlap.share" }] },
    { "terms": [{ "measure": "pack.balance.gapMean", "target": 24 }] }
  ]
}
```

- A **term** names a measure of the registry. The direction of the measure gives the better side.
- A **weight** compares the terms of one tier. The default is 1.
- **combine** makes the loss of a tier from its terms. The default is `mean`, the weighted mean. The section "The two forms of a tier" gives the other form.
- A **target** replaces the direction. The loss grows on the two sides of the target.
- A **state** is an interaction, for example `highlight`: the reader pressed one node. The section "The state of the reader" gives the rules.
- A **tier** decides only between layouts that all the tiers before leave equal.
- A **tolerance** is the width of a band of equal losses. The default is `RECORD_EPS`.

## The order

1. The count of the hard breaks compares first, and the lowest count wins. No weight can pay for a broken rule.
2. Each tier compares in its order. The first band starts at the lowest loss of the layouts that are still equal.
3. Layouts that are equal in each tier share one rank, and they keep the order of the list.
4. A skipped strategy comes last and has no rank.

The bands make groups, so the order is transitive. A compare of two layouts with a tolerance is not transitive. For example, A ties with B and B ties with C, but A loses to C. The bands have one cost. Two near losses can be on the two sides of an edge of a band.

## The loss of a term

| Term | Loss | Depends on the other layouts |
| --- | --- | --- |
| With a target `t` | `d / (d + half)` for the distance `d` from `t`. The default `half` is the absolute value of `t`. | no |
| Rule `range` or `scale` of the registry | `normalizeMeasure` | no |
| Rule `none` of the registry | the place of the value between the best and the worst value of the set | yes |

- A measure with the rule `none` has no agreed scale, for example a count of crossings. Its loss changes when the set changes.
- A missing value has the loss 1, and `missing` of the result names the measure.
- A value outside the range of its measure is an error. A step of at most `RECORD_EPS` outside the range is float noise, and the evaluator accepts it.

## The two forms of a tier

| `combine` | Loss of the tier | A good term can pay for a bad term |
| --- | --- | --- |
| `mean` (default) | the sum of `weight · loss`, divided by the sum of the weights | yes |
| `worst` | `(worst + 0.01 · mean) / 1.01`, where `worst` is the largest `weight · loss` divided by the largest weight | no |

The form `worst` is the achievement scalarization of Wierzbicki (1980). The targets of the terms are its reference point. A weighted mean cannot select each Pareto-optimal layout. It misses each layout in a dent of the front, for all weights. The form `worst` can select such a layout. The small part of the mean decides between layouts with equal worst terms, so a layout that loses on each measure does not win.

## The state of the reader

A layout is seen with interactions. The field `state` of an objective, or of one term, tells the state in which the reader sees the layout.

- The registry entry of a measure lists its states (`states`). The layout holds the value in a state under the key `measureKey(id, state)`, for example `structure.node.crossings@highlight`.
- With `state` on the objective, each measure that has the state gives its value in that state. The other measures keep the value of the full view, because the state does not change them.
- With `state` on a term, the measure must have the state. If not, `objectiveProblems` gives a fault.
- An objective with a state that none of its measures has is also a fault.

## The faults

`objectiveProblems(objective, registry)` gives the faults as text, and `rankByObjective` throws for them. A measure that is not in the registry is a fault. A planned measure is a fault, because no code computes it. A timed measure is a fault, because each read gives another order.

`surveyEntries(survey)` makes registry entries from `docs/measure-survey.json`. Thus an objective can use the measures of each engine before the engine adopts the registry.

## A stable layout

A term for stability is a term as each other term. `pairStability` of the joint bench gives `joint.stability.mean` and `joint.stability.moved` for one pair on one input. It adds a box, removes a box and resizes a box, and runs the two stages again. A bench record does not hold these values, because they need four runs. `stability.seed` of `docs/BALANCE.md` is a measure with code, and a caller can put its entry in the registry.

## Weights from choices

A person can tell which of two layouts is better more easily than the weight of a measure. `learnWeights(choices, terms, registry)` of the entry `/preference` gives the weights from such choices.

- The items of the fit are the terms, not the layouts. In one choice, each term that favors the picked layout wins against each term that favors the other layout.
- The fit is the Bradley-Terry model of `@mark1russell7/rigor-statistics`. The weight of a term is its strength, divided by the sum of the strengths.
- All the wins of one choice have the total weight 1. A tie is half a win of each side. A difference below the minimum effect of its measure does not count.
- Each weight has a 95% interval. A prior keeps the weights near each other until the choices tell more.
- `against` counts the choices where each term favors the layout that lost. Many such choices tell that the terms do not hold the reason of the person.

`learnedTier(learned)` makes a tier from the weights. `nextChoice(candidates, learned, registry, { seed })` gives the two layouts whose compare tells most. `objectiveAgreement(choices, objective, registry)` counts the choices that agree with an objective, with a Wilson interval.

The model has two limits. It reads the side of a difference and not its size. The weights belong to the inputs of the choices: another kind of input can need other weights.

## A term as a formula

A term reads one measure. A person can also want a value that no engine measures, for example the empty share plus one tenth of the turns. The joint package takes such a term as a formula of Vex.

- `vexTerms(terms, registry)` in `packages/joint/src/vex-terms.ts` takes the terms. Each term is a formula with the registry row of its value: the unit, the direction and the range.
- The id of a term starts with `custom.`, so it does not replace a measure of an engine. `vexTermProblems` gives the faults of a term as text.
- The formula reads the measure record of one layout. `measureRef(id, state)` makes the reference to one measure. The formula sees no other layout.
- The result has a registry with the new rows, and `candidate`, which puts the values into the measures of a layout. `rankByObjective` has no change, and an objective names the term as each other measure.
- A layout without a measure of the formula has no value, and also a layout whose value is not finite. The evaluator gives them the loss 1 and names the term in `missing`.

The formula is data, so a page can keep it, send it and show its trace. A test holds that a formula and the same math in plain code give equal ranks on each record.

### The cost of a formula

The formulas ship only when they are cheap. The rule is from before the first run: a ranking with one formula takes at most 10 µs for each record. Thus 1,500 records rank in one frame of 16 ms.

`node scripts/vex-terms.ts --records <dir>` of the joint package times the ranking on the records of a run. It times the same objective with plain data only, and two equal copies of the arm with the formula. `budgetVerdict` of `@mark1russell7/rigor-bench` compares the interval of the time with the limit. The read decides nothing when the medians of the two copies differ by more than 2 µs.

There is no read from CI yet, so the site does not offer a formula. The job `analyze` of the joint bench makes the read in its step `Time a formula in the evaluator`.

## The answer from stored vectors

A run stores the measures of each layout, and an objective only reads measures. So a new objective needs no new run. The module `packages/joint/src/vectors.ts` answers it from a file of measure vectors.

- `vectorFile(rows, run)` runs each pair on each input, and keeps the measures of `VECTOR_MEASURES`. `packages/joint/scripts/vectors.ts` writes the file of the site.
- `answerObjective(file, objective, registry)` gives the best pair for all inputs and for each region. A region holds the inputs with one value of one feature. It has `MIN_REGION` (4) inputs or more.
- The order of a region compares the mean measures of each pair. A pair with no layout on one of the inputs has no rank. `firsts` counts the inputs where the leader is also first alone or equal.
- An objective with a measure that the file does not hold throws an error.
- `fitVectors(file)` predicts the measures of a new input from its features, with a ridge fit. One set of weights of the measured inputs serves all measures and pairs. Thus a prediction stays between the measured values.
- `vectorSkill(file, fit, objective, registry)` takes one input out at a time. It compares the predicted choice with one pair for all inputs. The score is the share of the other pairs that the choice beats or equals.

The first file has 80 pairs (10 packers and 8 routers) on 58 inputs of `joint-v2` with 100 boxes or fewer. It gives two results:

- The best pair depends on the objective and on the region. Each named objective has 5 to 17 different leaders over the 47 regions.
- The prediction is not a good chooser yet. For most of the 10 named objectives, one pair for all inputs is the safer choice.

So the page of the site shows the two scores beside each prediction. It also counts the objectives where the prediction wins. The page calculates this count from the file, so no text holds an old count. A win is a difference of more than one place among the pairs.

### The larger file

More inputs and more pairs can make the prediction better. `VECTOR_SETS` in `packages/joint/src/vector-sets.ts` holds the two sets of a run:

- `first` is the set of the first file.
- `large` has 180 pairs (15 packers and 12 routers), and it adds the inputs with 1,000 boxes. On such an input, one pair takes 1 to 10 seconds. So this set runs in CI, in 8 parts.

`partOf` deals the inputs to the parts by their count of boxes. `mergeVectorFiles` joins the parts, and refuses parts of different runs. A test holds that the joined file is equal to the file of one run.

The workflow `vectors.yml` runs the parts and uploads the joined file. The daily check of `release-run.yml` starts it one time, as one of the first runs.

### The refresh of the site

The build of the site starts `packages/site/scripts/vector-data.ts`. The script puts the joined file of the newest successful run in the site, so the file needs no commit.

- A run must be of a later day than the shown file. The script reads the runs from the oldest to the newest, and the last good one stays.
- The new file must have each pair, each input and each measure of the file before it. So a later run of the set `first` does not take the place of the set `large`. The page must also find an answer to each of the 10 named objectives.
- With a bad file or a failed read, the build gives a warning and keeps the shown file.
- GitHub deletes the file of a run after 90 days, and then the page has the committed file again. The script warns from day 60, and it also warns after day 90. Before day 90, commit the file to `packages/site/data/vectors/`.

The page counts the named objectives where the prediction beats one pair for all inputs, and the script prints the same line. With the file of 2026-12-22, the count is 2 of 10: `Clear of boxes` and `Spacing`. The large set has no run yet, so its count is open.

## The compare page

The compare page of the site ranks by the order of the benchmark or by one of the objectives in `OBJECTIVE_CHOICES`. The panel "Which layout is better?" asks for choices, and the objective yours uses their weights. The choices stay in the browser. `packages/site/src/objectives.ts` holds them as data. A change of the objective ranks the finished pairs again, with no new run. The lane pairs and the iteration pairs are in the same order as the pairs without lanes.
