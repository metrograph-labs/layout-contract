---
"@mark1russell7/layout-contract": patch
---

The new entry `/structure` gives the points, the vectors, the boxes and the rigid transforms as a type library. It has them in the plane and in space. Each structure is plain data with its operations and its laws, in the form of `@mark1russell7/structures`.

The root has new functions. The entry `/records` has those of the plane too:

- **Rigid transforms of the plane.** `Transform2`, `Rotation2`, `rotationBy`, `transformPoint2`, `composeTransforms2`, `inverseTransform2` and the functions of their parts.
- **Boxes of the plane.** `unionRects`, `intersectRects` and `moveRect`.
- **Boxes of space.** `unionBoxes3`, `intersectBoxes3` and `moveBox3`. Only the root has them.

The empty box is `undefined`, and it is the identity of the union.
