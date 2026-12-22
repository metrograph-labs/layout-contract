---
"@mark1russell7/layout-contract": patch
---

The catalog parser reads only the own keys of a file. Before, a `needs` dimension with the name `constructor` made `parseStrategyCatalog` and `catalogChoices` throw. It is a dimension with no declared limit. A member option with such a name is a fault. Before, an option with the name `__proto__` was lost with no fault. The parser refuses it.
