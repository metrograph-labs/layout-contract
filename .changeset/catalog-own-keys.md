---
"@mark1russell7/layout-contract": patch
---

The catalog parser reads only the own keys of a file. A `needs` dimension with the name `constructor` made `parseStrategyCatalog` and `catalogChoices` throw, and it is now a dimension with no declared limit. A member option with such a name is a fault. An option with the name `__proto__` was lost with no fault, and the parser now refuses it.
