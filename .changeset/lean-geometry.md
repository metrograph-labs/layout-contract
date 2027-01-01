---
"@mark1russell7/layout-geometry": patch
"@mark1russell7/layout-contract": patch
---

The geometry of the contract is a package of its own, `@mark1russell7/layout-geometry`: points, rects, segments, polylines, rings, paths, transforms, 3D boxes and curves. It has one runtime dependency, the exact predicates. A project that needs only geometry installs it with no strategy or text package. Its entry `/plane` has no 3D box and no curve. Each entry of `@mark1russell7/layout-contract` exports the same names as before, so its API stays the same.
