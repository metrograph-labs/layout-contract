---
"@mark1russell7/layout-contract": minor
---

`checkDeclared` examines `familyMin` also when the claim has no `familyBy`. The key is then `DEFAULT_FAMILY_BY`, the kind of the cell. Before, such a claim got no check and no break. A manifest with a thin family, or with an input without a cell, now gets a break.
