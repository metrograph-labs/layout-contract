---
"@mark1russell7/layout-contract": patch
---

A member of `portfolio` gets an optional second argument when the portfolio has a `budgetMs`: the deadline, the clock and `partial()`. A member that stops early gives its best output so far, and the trace marks it with `partial`. A nested portfolio uses the time that its parent has left. A member that does not read the argument runs as before.
