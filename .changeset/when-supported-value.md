---
"@mark1russell7/layout-contract": minor
---

`boundaryCells` takes the first supported value of a `when`, not its first value. Before, it threw for a family that `register` accepted. `register` refuses a `when` with no supported value, because its dimension is not active at any time.
