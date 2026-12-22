# A solved region

An atlas divides the input space into regions, for example one region for each input family and size. Each region has a leader: the strategy with the best result. A region is solved when more search has no use there. The module `solved.ts` of `layout-contract` has the rule and the field of the record, so each atlas uses the same rule.

## The rule

`solvedProof(facts, rule)` gives the proof, or `undefined` for a region that is not solved. There are two proofs:

| `kind` | The region is solved when | Fields |
| --- | --- | --- |
| `bound` | Its best result is within a measured distance of a proven bound. | `measure`, `best`, `bound`, `within` |
| `weeks` | The same strategy leads in each read of `rule.weeks` weeks. | `leader`, `weeks`, `since`, `until` |

- The proof by a bound comes first. A new strategy cannot break it, but a new strategy can break a proof by weeks.
- `rule.within` is the distance to the bound. Use the measured noise of the bench or the `minEffect` of the measure. A number is absolute, and `{ rel }` is a share of the larger value.
- For a measure with the direction `higher`, the bound is an upper bound.
- A best result that is better than the bound causes a `RangeError`. Then the bound is not proven, or a measure has a bug.
- `rule.weeks` has no default, because the pace of the reads is a fact of the bench.
- The count of weeks goes back from the newest read. It ends at another leader, at a day with two leaders, and at a time of more than `maxGapDays` with no read. The default is 14 days, so a weekly run can miss one week.

## The field

A region record of an atlas has the optional field `solved` (`SolvedField`). A record without the field is of a region that is not solved.

```json
{ "solved": { "kind": "weeks", "leader": "maxrects-cp+corners", "weeks": 6, "since": "2026-10-01", "until": "2026-11-12" } }
```

`checkSolvedProof(value)` gives the faults of the field from JSON. It examines the numbers again: the distance to the bound, or the weeks between the two dates. The field has the date of the newest read, so a reader can tell that a proof is old.

## The regions of the joint sweep

`docs/ATLAS.md` tells how the atlas of the joint space uses the rule. A region is one value of one input feature. The distance is 0.005 of the score of the sweep, the count of weeks is 4, and the largest gap is 7 days. Each night adds one read.
