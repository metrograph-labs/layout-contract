---
"@mark1russell7/layout-contract": patch
---

The new entry `/structure` gives the points, the vectors, the boxes and the rigid transforms as a type library. It has them in the plane and in space. Each structure is plain data with its operations and its laws, in the form of `@mark1russell7/structures`.

The root and the entry `/records` have new functions:

- **Rigid transforms of the plane.** `Transform2`, `Rotation2`, `rotationBy`, `transformPoint2`, `composeTransforms2`, `inverseTransform2` and the functions of their parts.
- **Unions and intersections of boxes.** `unionRects`, `intersectRects`, `unionBoxes3` and `intersectBoxes3`. The empty box is `undefined`, and it is the identity of the union.
- **Moves of boxes.** `moveRect` and `moveBox3`.
