---
"@mark1russell7/layout-contract": patch
---

The schema `strategy-catalog/4` adds the field `probeSet` beside `fingerprint`: the id and the version of the probe inputs. `outputsChanged` compares the fingerprints of two entries, and gives no answer for two different probe sets. A catalog without `probeSet` keeps its schema and its bytes.
