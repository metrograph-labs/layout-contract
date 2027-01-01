# The geometry types

The entry `@mark1russell7/layout-contract/structure` gives the points, the vectors, the boxes and the rigid transforms as a type library. It has each type in the plane and in space. A type has a domain, a codec and its structures. A structure is plain data: a domain, its operations and the laws that it claims.

The form is the form of [`@mark1russell7/structures`](https://www.npmjs.com/package/@mark1russell7/structures). The entry takes only types from that package, so a host does not install it.

```ts
import { checkPackage } from "@mark1russell7/structures/catalog";
import * as entry from "@mark1russell7/layout-contract/structure";

entry.PLANE.boxLattice.join.op.apply({ x: 0, y: 0, w: 1, h: 1 }, undefined); // the same box
entry.TYPES.map((type) => type.name); // "Point", "Vector2", "Rect", "Transform2", "Point3", ...
```

## The types

`PLANE` has the structures of the plane, and `SPACE` has the same structures in space. `TYPES` is the list of the eight types.

| Type | In the plane | In space | Domain |
|---|---|---|---|
| A point | `Point` | `Point3` | `points` |
| A vector | `Vector2` | `Vector3` | `vectors` |
| A box | `Rect` | `Box3` | `boxes` |
| A rigid transform | `Transform2` | `Transform3` | `transforms` |

A vector has the record of a point. The type tells its role: a vector acts on a point.

## The structures

| Structure | Level | What it does |
|---|---|---|
| `vectorAdd` | Commutative group | The sum of two vectors |
| `vectorScale` | Action on `vectorAdd` | An integer multiplies a vector |
| `pointMove` | Action | A vector moves a point |
| `boxLattice` | Lattice | The order `inside`, with the intersection as `meet` and the union as `join` |
| `boxMove` | Action on the union | A vector moves a box |
| `transformCompose` | Group | The composition of two transforms |
| `transformPoint` | Action | A transform moves a point |
| `vectorToTransform` | Injective homomorphism | The transform that moves by a vector and does not rotate |

- **The empty box.** It is `undefined`, as in `boundsOf3`, and its JSON value is `null`. It is the identity of the union. It is inside each box.
- **A box with a size of 0.** It is not the empty box. It holds the points of an edge, a side or a corner.
- **The union.** The union of two boxes is the smallest box that holds them. It can hold points that are in neither box. So the lattice is not distributive, and `boxLattice.refuted` has the boxes that show it.

## The exact types

A sum of doubles rounds, and then it is not associative. So the points, the vectors and the boxes have a grid:

- A coordinate is a multiple of `GRID_STEP`, which is 1/1024.
- A coordinate is at most `GRID_LIMIT`, which is 2 to the power 42. It is negative or positive.
- On this grid, the laws hold with no tolerance. Two values are equal when their numbers are equal.

The sum of two coordinates can go above `GRID_LIMIT`, and then the result is not in the domain. So the closure of a sum and of a move has this limit. The product of an integer and a vector has the same limit. The product of two integers is exact while it is a safe integer.

The samples of the laws go up to `SAMPLE_LIMIT`, which is 2 to the power 20. The samples of the integers go up to 64.

The functions of the package accept each double. Only the domains and the codecs of this entry have the grid.

## The tolerance of the transforms

A rotation has a sine and a cosine, or a quaternion. These numbers round, so the domains of the transforms have `exact: false`:

- Two points are equal when they differ by `EPS` or less on each axis. `EPS` is 1e-6, the tolerance of the contract.
- Two rotations are equal when each number differs by `ROTATION_EPS` or less. `ROTATION_EPS` is 1e-14. A quaternion and its negative are one rotation.
- The length of a rotation in the domain differs from 1 by `ROTATION_EPS` or less. `transformCompose` sets the length of each result to 1 again. `composeTransforms2` and `composeTransforms3` do not.

The law `actionAssociative` of `transformPoint` uses this tolerance. The point of `composeTransforms2(outer, inner)` is the point of `inner` and then of `outer`.

The tolerance is for coordinates up to `SAMPLE_LIMIT`. A test holds the difference below a tenth of `EPS` on 20,000 samples. At larger coordinates, the difference grows with the coordinate.

Equality inside a tolerance is not transitive. So do not use a transform or a rounded point as a key.

## The tests

`structure-entry.test.ts` holds each claim on random values through `checkClaims` of `@mark1russell7/structures/catalog`. Then it puts a wrong operation in the structure, and the law must fail. It also gives the entry to `checkPackage`, which examines the names, the codecs and the lists.
