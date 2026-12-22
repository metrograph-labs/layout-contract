---
"@mark1russell7/layout-contract": minor
---

`leaveOneSeedOut` throws a `RangeError` for fewer than 2 different seeds, and for a seed that is not a whole number. Before, one seed gave a fold with no train seed, which `checkSplit` refuses.
