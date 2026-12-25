---
"@mark1russell7/layout-contract": minor
---

The functions that need the statistics package have entries of their own, so a page that reads the records does not load it. MINOR: before 1.0.0, a removed export of the root is a breaking change.

- New entry `/records`: the records and the geometry, for a page. Its bundle is approximately 25 kB gzip, and the bundle of the root is 75 kB. Before, the root was 87 kB.
- `/drawing-measures` has `balanceOf`, `medianGap`, `structureMeasures` and `highlightMeasures`. The root does not have them.
- `/verdict` has `verdict` and the constants `VERDICT_*`. The root gives only their types.
- `/preference` has `learnWeights`, `nextChoice` and `objectiveAgreement`. The root keeps `learnedTier` and the types.
- `/grid-walk` has the grid walk inside a polygon, because it takes the priority queue of `@mark1russell7/collections`. The root gives only its types.

To move a caller, change the entry in the import. The functions and their results do not change.
