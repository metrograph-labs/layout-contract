---
"@mark1russell7/layout-contract": patch
---

`nearestShare(p, a, b)` gives the share of the segment `ab` at its point nearest to `p`, from 0 to 1. The index of a segment plus the share is a place on a polyline. `nearestOnSegment` and `pointSegmentDistance` use it, and they give the same floats as before. PATCH: a new backward compatible export before 1.0.0.
