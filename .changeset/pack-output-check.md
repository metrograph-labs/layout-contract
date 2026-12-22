---
"@mark1russell7/layout-contract": minor
---

`packHard` no longer reads a bad value of an output as a place. A placement at NaN broke no rule, and it hid the overlap of two other boxes. Its box now breaks `complete`, or `locked-kept` for a locked box. `outputProblems(input, output)` gives the problems of an output, and `regionProblems(region, at)` gives the problems of a region. `HARD_RULE_VERSION` is 4. The counts of a good output do not change.
