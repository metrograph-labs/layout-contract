---
"@mark1russell7/layout-contract": minor
---

`no-overlap` and `in-container` count a circle by the distance to the true border. This applies beside another shape, beside an obstacle, and in a polygon or an ellipse container. `HARD_RULE_VERSION` is 5. A count is the count of version 4 or less, and an input without a circle keeps its counts. `PACK_HARD_RULES` has no `limit`, so `checkShapes` accepts such an input at its default level. `signedRegionDistance(p, region)` gives the exact distance from a point to the border of a region, with a minus sign in the region.
