---
"@mark1russell7/layout-contract": minor
---

`packHard` no longer reads a bad value of an output as a place. A placement at NaN broke no rule, and it hid the overlap of two other boxes. Its box now breaks `complete`, or `locked-kept` for a locked box. `outputProblems(input, output)` gives the problems of an output, and `regionProblems(region, at)` gives the problems of a region. `packHard` also counts against the input: an output cannot change a fixed side of the container or move an obstacle without `move`. A turn of a box without `turnable` breaks `size-kept`. `HARD_RULE_VERSION` is 4. The counts of a good output do not change.
