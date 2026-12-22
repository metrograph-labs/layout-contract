---
"@mark1russell7/layout-geometry": patch
"@mark1russell7/layout-contract": patch
---

The geometry of the contract is a package of its own, `@mark1russell7/layout-geometry`: points, rects, segments, polylines, rings, paths, 3D boxes and curves. It has one runtime dependency, the exact predicates. A project that needs only geometry installs it with no strategy or text package. `@mark1russell7/layout-contract` exports each of its names again, so its API stays the same.
