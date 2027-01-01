// @mark1russell7/layout-contract/structure: the points, the vectors, the boxes and the rigid transforms as data, in the plane and in space.
/**
 * The entry `/structure` of the package: the geometry types in the form of a type library. The objects are plain data. They have the types of
 * `@mark1russell7/structures/catalog`, which reads them. `docs/GEOMETRY-TYPES.md` gives the rules. The root entry does not import this module.
 *
 * - The points, the vectors and the boxes are on a grid of `GRID_STEP`, so their laws hold with no tolerance.
 * - The transforms round. Two results are equal when they differ by `EPS` or less on each axis.
 *
 * @packageDocumentation
 */
import { type Decoder, decodeFields, decodeNullable, decodeNumber, pathText } from "@mark1russell7/optional/read";
import type { Random } from "@mark1russell7/rigor-generators";
import type { Action, Carrier, Codec, Commutative, Group, Homomorphism, Json, Lattice, Monoid, Semigroup, Semilattice, TypeForm } from "@mark1russell7/structures/catalog";
import type { Point, Rect } from "@mark1russell7/layout-geometry/plane";
import {
  addPoints3,
  type Box3,
  composeTransforms3,
  intersectBoxes3,
  inverseTransform3,
  moveBox3,
  NO_ROTATION3,
  NO_TRANSFORM3,
  normalizeRotation3,
  type Point3,
  type Rotation3,
  rotationAbout,
  scalePoint3,
  type Transform3,
  transformPoint3,
  unionBoxes3,
} from "@mark1russell7/layout-geometry";
import {
  addPoints2,
  composeTransforms2,
  intersectRects,
  inverseTransform2,
  moveRect,
  NO_ROTATION2,
  NO_TRANSFORM2,
  normalizeRotation2,
  type Rotation2,
  rotationBy,
  scalePoint2,
  type Transform2,
  transformPoint2,
  unionRects,
} from "@mark1russell7/layout-geometry/plane";
import { EPS } from "./tolerance.ts";

/** The step of the grid. A multiple of a power of two is exact as a double, and 0.1 is not. */
export const GRID_STEP: number = 1 / 1024;

/** The largest coordinate of the grid. A sum or a difference of two coordinates up to this limit is exact. */
export const GRID_LIMIT: number = 2 ** 42;

/** The largest coordinate of a sample. The tolerance `EPS` of a transform holds for coordinates up to this value. */
export const SAMPLE_LIMIT: number = 2 ** 20;

/** The tolerance of each number of a rotation, and of its length. Its effect on a coordinate up to `SAMPLE_LIMIT` is smaller than `EPS`. */
export const ROTATION_EPS = 1e-14;

/** The structures of the points, the vectors, the boxes and the transforms of one dimension. `undefined` is the empty box. */
export interface Geometry<P, B, T> {
  /** The points on the grid. Two points are equal when their coordinates are equal. */
  readonly points: Carrier<P>;
  /** The vectors on the grid. A vector has the record of a point. */
  readonly vectors: Carrier<P>;
  /** The empty box, and the boxes with each edge on the grid. */
  readonly boxes: Carrier<B | undefined>;
  /** The points with finite coordinates. Two points are equal when they differ by `EPS` or less on each axis. */
  readonly nearPoints: Carrier<P>;
  /** The rigid transforms. Two transforms are equal when they differ by `EPS` or less in the move, and by `ROTATION_EPS` or less in the rotation. */
  readonly transforms: Carrier<T>;
  readonly pointJson: Codec<P>;
  readonly vectorJson: Codec<P>;
  /** A box as its record. The empty box is `null`. */
  readonly boxJson: Codec<B | undefined>;
  readonly transformJson: Codec<T>;
  /** The sum of two vectors. It is exact up to `GRID_LIMIT`. */
  readonly vectorAdd: Commutative<Group<P>>;
  /** The product of an integer and a vector. It keeps the sum. It is exact up to `GRID_LIMIT`. */
  readonly vectorScale: Action<number, P>;
  /** The move of a point by a vector. */
  readonly pointMove: Action<P, P>;
  /** The order `inside` of the boxes, with the intersection and the union. The empty box is the identity of the union. */
  readonly boxLattice: Lattice<B | undefined> & { readonly join: Monoid<B | undefined> };
  /** The move of a box by a vector. It keeps the union. */
  readonly boxMove: Action<P, B | undefined>;
  /** The composition of two transforms: the second one, then the first one. The rotation of a result has the length 1 again. */
  readonly transformCompose: Group<T>;
  /** A transform moves a point. One step with a composition gives the point of its two steps, inside `EPS`. */
  readonly transformPoint: Action<T, P>;
  /** The transform that moves by a vector and does not rotate. It sends a sum to a composition. */
  readonly vectorToTransform: Homomorphism<P, T>;
}

/** The parts of a dimension that `geometryOf` needs: the names of the fields, the functions of the package and the rotations. */
interface Dimension<P, B, R> {
  readonly name: string;
  readonly axes: readonly (keyof P & string)[];
  readonly sizes: readonly (keyof B & string)[];
  readonly turns: readonly (keyof R & string)[];
  /** The signs of a rotation record that give the same rotation. A quaternion and its negative are one rotation. */
  readonly signs: readonly (1 | -1)[];
  readonly noTransform: Rigid<P, R>;
  readonly add: (a: P, b: P) => P;
  readonly scale: (a: P, factor: number) => P;
  readonly move: (box: B, by: P) => B;
  readonly union: (a: B | undefined, b: B | undefined) => B | undefined;
  readonly intersect: (a: B | undefined, b: B | undefined) => B | undefined;
  readonly normalize: (rotation: R) => R;
  readonly compose: (outer: Rigid<P, R>, inner: Rigid<P, R>) => Rigid<P, R>;
  readonly inverse: (transform: Rigid<P, R>) => Rigid<P, R>;
  readonly transform: (transform: Rigid<P, R>, point: P) => P;
  /** The rotations with an exact result, for the samples. */
  readonly exactRotations: readonly R[];
  readonly sampleRotation: (random: Random) => R;
}

/** A rigid transform of any dimension. */
interface Rigid<P, R> {
  readonly position: P;
  readonly rotation: R;
}

const GRID_EDGES: readonly number[] = [0, -0, 1, -1, GRID_STEP, -GRID_STEP, SAMPLE_LIMIT, -SAMPLE_LIMIT];

/** This function tells if a number is a multiple of the step. The product with a power of two does not round. */
const isStep = (value: number): boolean => Number.isInteger(value / GRID_STEP);

const isGridNumber = (value: number): boolean => isStep(value) && Math.abs(value) <= GRID_LIMIT;

const sampleGridNumber = (random: Random): number => (random.chance(0.3) ? random.pick(GRID_EDGES) : random.int(-SAMPLE_LIMIT / GRID_STEP, SAMPLE_LIMIT / GRID_STEP) * GRID_STEP);

/** This function gives the two ends of one side of a box. Half of the sides are small, so many samples touch or hold each other. */
const sampleSide = (random: Random): readonly [number, number] => {
  const draw = random.chance(0.5) ? () => random.int(0, 4) : () => sampleGridNumber(random);
  const [a, b] = [draw(), draw()];
  return [Math.min(a, b), Math.max(a, b)];
};

type Numbers = Readonly<Record<string, number>>;

/** This function makes a record from its keys and the number of each key. A record of the package has only numbers in its fields. */
const numbersByKey = <V>(keys: readonly string[], valueOf: (key: string, at: number) => number): V => Object.fromEntries(keys.map((key, at) => [key, valueOf(key, at)])) as V;

const coordinateAt = (value: unknown, key: string): number => (value as Numbers)[key]!;

const sameNumbers = (keys: readonly string[], a: unknown, b: unknown, tolerance: number): boolean =>
  keys.every((key) => Math.abs(coordinateAt(a, key) - coordinateAt(b, key)) <= tolerance);

/** This function gives the text of the numbers of a record. The two zeros have one text. */
const tupleText = (keys: readonly string[], value: unknown): string => `(${keys.map((key) => `${coordinateAt(value, key)}`).join(", ")})`;

/** This function gives a copy of a record with no negative zero, because JSON has one zero. */
const jsonOf = (keys: readonly string[], value: unknown): Json => numbersByKey<Record<string, number>>(keys, (key) => coordinateAt(value, key) + 0);

const decoderOf = <V>(keys: readonly string[]): Decoder<V> => decodeFields(Object.fromEntries(keys.map((key) => [key, decodeNumber])), { unknown: "refuse" }) as Decoder<V>;

/** This function makes the codec of a domain. The decoder refuses a value with a wrong form, and a value outside the domain. */
const codecOf = <V>(carrier: Carrier<V>, encode: (value: V) => Json, decoder: Decoder<V>, foreign: readonly unknown[]): Codec<V> => ({
  level: "codec",
  name: `${carrier.name} as JSON`,
  carrier,
  encode: { name: "encode", symbol: "encode", arity: 1, apply: encode },
  decode: {
    name: "decode",
    symbol: "decode",
    arity: 1,
    apply: (json) => {
      const read = decoder(json);
      if (read.tag === "err") return { tag: "err", error: `${pathText(read.error.path)}: ${read.error.expected} is necessary, not ${read.error.found}` };
      return carrier.contains(read.value) ? { tag: "ok", value: read.value } : { tag: "err", error: `the value is not in the domain: ${carrier.description}` };
    },
  },
  foreign: ["0", [], {}, 0, ...foreign],
  claims: { encodesToJson: true, decodesBack: true, refusesForeign: true },
});

const FACTORS: Carrier<number> = {
  name: "integers",
  description: "the safe integers",
  exact: true,
  equals: (a, b) => a === b,
  contains: Number.isSafeInteger,
  sample: (random) => random.int(-64, 64),
  show: (a) => `${a}`,
};

/** The integers under the product. They are the factors of `vectorScale`. The product is exact while each product is a safe integer. */
export const INTEGER_PRODUCT: Commutative<Monoid<number>> = {
  level: "monoid",
  name: "integers (×)",
  carrier: FACTORS,
  op: { name: "multiply", symbol: "×", arity: 2, apply: (a, b) => a * b },
  identity: { name: "one", symbol: "1", arity: 0, value: 1 },
  claims: { closed: true, associative: true, commutative: true, leftIdentity: true, rightIdentity: true },
};

/** This function makes the domains and the structures of a dimension. */
const geometryOf = <P, B, R>(d: Dimension<P, B, R>): Geometry<P, B, Rigid<P, R>> => {
  type T = Rigid<P, R>;
  type Box = B | undefined;
  const { axes, sizes, turns } = d;
  const { position: origin, rotation: noRotation } = d.noTransform;
  const boxKeys = [...axes, ...sizes];
  const grid = { exact: true, equals: (a: P, b: P) => sameNumbers(axes, a, b, 0), contains: (a: P) => axes.every((key) => isGridNumber(coordinateAt(a, key))), show: (a: P) => tupleText(axes, a) };
  const sampleGrid = (random: Random): P => numbersByKey(axes, () => sampleGridNumber(random));
  const points: Carrier<P> = { ...grid, name: `points of ${d.name}`, description: `the points of ${d.name} on the grid of ${GRID_STEP}, up to ${GRID_LIMIT}`, sample: sampleGrid };
  const vectors: Carrier<P> = { ...grid, name: `vectors of ${d.name}`, description: `the vectors of ${d.name} on the grid of ${GRID_STEP}, up to ${GRID_LIMIT}`, sample: sampleGrid };

  const endOf = (box: B, at: number): number => coordinateAt(box, axes[at]!) + coordinateAt(box, sizes[at]!);
  const boxWithin = (a: Box, b: Box): boolean =>
    a === undefined || (b !== undefined && axes.every((axis, at) => coordinateAt(b, axis) <= coordinateAt(a, axis) && endOf(a, at) <= endOf(b, at)));
  const boxes: Carrier<Box> = {
    name: `boxes of ${d.name}`,
    description: `the empty box, and the boxes of ${d.name} with each edge on the grid of ${GRID_STEP}, up to ${GRID_LIMIT}`,
    exact: true,
    equals: (a, b) => (a === undefined || b === undefined ? a === b : sameNumbers(boxKeys, a, b, 0)),
    contains: (a) =>
      a === undefined || axes.every((axis, at) => isGridNumber(coordinateAt(a, axis)) && isStep(coordinateAt(a, sizes[at]!)) && coordinateAt(a, sizes[at]!) >= 0 && isGridNumber(endOf(a, at))),
    sample: (random) => {
      if (random.chance(0.1)) return undefined;
      const sides = axes.map(() => sampleSide(random));
      return numbersByKey<B>(boxKeys, (_key, at) => (at < axes.length ? sides[at]![0] : sides[at - axes.length]![1] - sides[at - axes.length]![0]));
    },
    show: (a) => (a === undefined ? "empty" : `${tupleText(axes, a)} with the size ${tupleText(sizes, a)}`),
  };

  const nearPoints: Carrier<P> = {
    name: `rounded points of ${d.name}`,
    description: `the points of ${d.name} with finite coordinates, equal when they differ by ${EPS} or less on each axis`,
    exact: false,
    equals: (a, b) => sameNumbers(axes, a, b, EPS),
    contains: (a) => axes.every((key) => Number.isFinite(coordinateAt(a, key))),
    sample: (random) => (random.chance(0.3) ? sampleGrid(random) : numbersByKey(axes, () => random.range(-SAMPLE_LIMIT, SAMPLE_LIMIT))),
    show: (a) => tupleText(axes, a),
  };
  const sameRotation = (a: R, b: R): boolean => d.signs.some((sign) => turns.every((key) => Math.abs(coordinateAt(a, key) - sign * coordinateAt(b, key)) <= ROTATION_EPS));
  /** This function gives the text of a rotation. The records of one rotation have one text: the last number that is not 0 is positive. */
  const rotationText = (rotation: R): string => {
    const last = turns.findLast((key) => coordinateAt(rotation, key) !== 0);
    const sign = d.signs.includes(-1) && last !== undefined && coordinateAt(rotation, last) < 0 ? -1 : 1;
    return tupleText(turns, numbersByKey<R>(turns, (key) => sign * coordinateAt(rotation, key)));
  };
  const transforms: Carrier<T> = {
    name: `transforms of ${d.name}`,
    description: `the rigid transforms of ${d.name}, equal when they differ by ${EPS} or less in the move and by ${ROTATION_EPS} or less in the rotation`,
    exact: false,
    equals: (a, b) => nearPoints.equals(a.position, b.position) && sameRotation(a.rotation, b.rotation),
    contains: ({ position, rotation }) => nearPoints.contains(position) && Math.abs(Math.hypot(...turns.map((key) => coordinateAt(rotation, key))) - 1) <= ROTATION_EPS,
    sample: (random) => ({ position: nearPoints.sample(random), rotation: random.chance(0.3) ? random.pick(d.exactRotations) : d.sampleRotation(random) }),
    show: ({ position, rotation }) => `move ${tupleText(axes, position)}, rotation ${rotationText(rotation)}`,
  };

  const vectorAdd: Commutative<Group<P>> = {
    level: "group",
    name: `${vectors.name} (+)`,
    carrier: vectors,
    op: { name: "add", symbol: "+", arity: 2, apply: d.add },
    identity: { name: "zero", symbol: "0", arity: 0, value: origin },
    inverse: { name: "negate", symbol: "-", arity: 1, apply: (a) => d.scale(a, -1) },
    claims: { closed: true, associative: true, commutative: true, leftIdentity: true, rightIdentity: true, inverseClosed: true, leftInverse: true, rightInverse: true },
  };
  const union: Semilattice<Monoid<Box>> = {
    level: "monoid",
    name: `${boxes.name} (∪)`,
    carrier: boxes,
    op: { name: "union", symbol: "∪", arity: 2, apply: d.union },
    identity: { name: "empty box", symbol: "∅", arity: 0, value: undefined },
    claims: { closed: true, associative: true, commutative: true, idempotent: true, leftIdentity: true, rightIdentity: true },
  };
  const intersection: Semilattice<Semigroup<Box>> = {
    level: "semigroup",
    name: `${boxes.name} (∩)`,
    carrier: boxes,
    op: { name: "intersection", symbol: "∩", arity: 2, apply: d.intersect },
    claims: { closed: true, associative: true, commutative: true, idempotent: true },
  };
  /** A box of the size 1 with its corner at `at` on each axis. */
  const unit = (at: number): B => numbersByKey(boxKeys, (_key, index) => (index < axes.length ? at : 1));
  const boxLattice: Geometry<P, B, T>["boxLattice"] = {
    level: "lattice",
    name: `${boxes.name} (⊆)`,
    carrier: boxes,
    leq: { name: "inside", symbol: "⊆", arity: 2, apply: boxWithin },
    meet: intersection,
    join: union,
    claims: { reflexive: true, antisymmetric: true, transitive: true, meetAgrees: true, joinAgrees: true, meetAbsorbs: true, joinAbsorbs: true },
    refuted: [
      { law: "total", arguments: [unit(0), unit(2)], note: "neither box is inside the other box" },
      { law: "distributive", arguments: [unit(2), unit(0), unit(4)], note: "the union of two boxes also holds the box between them" },
    ],
  };
  /** This function sets the length of the rotation to 1 again. So a composition of many transforms stays in the domain. */
  const withUnitRotation = ({ position, rotation }: T): T => ({ position, rotation: d.normalize(rotation) });
  const transformCompose: Group<T> = {
    level: "group",
    name: `${transforms.name} (∘)`,
    carrier: transforms,
    op: { name: "compose", symbol: "∘", arity: 2, apply: (outer, inner) => withUnitRotation(d.compose(outer, inner)) },
    identity: { name: "no transform", symbol: "id", arity: 0, value: d.noTransform },
    inverse: { name: "inverse", symbol: "⁻¹", arity: 1, apply: (transform) => withUnitRotation(d.inverse(transform)) },
    claims: { closed: true, associative: true, leftIdentity: true, rightIdentity: true, inverseClosed: true, leftInverse: true, rightInverse: true },
  };

  const decodePoint = decoderOf<P>(axes);
  const offGrid = [numbersByKey<P>(axes, () => 0.1), numbersByKey<P>(axes, () => 2 * GRID_LIMIT), { ...origin, other: 0 }, axes.map(() => 0)];
  return {
    points,
    vectors,
    boxes,
    nearPoints,
    transforms,
    pointJson: codecOf(points, (a) => jsonOf(axes, a), decodePoint, [null, ...offGrid]),
    vectorJson: codecOf(vectors, (a) => jsonOf(axes, a), decodePoint, [null, ...offGrid]),
    boxJson: codecOf<Box>(
      boxes,
      (a) => (a === undefined ? null : jsonOf(boxKeys, a)),
      (json) => {
        const read = decodeNullable(decoderOf<B>(boxKeys))(json);
        return read.tag === "ok" && read.value === null ? { tag: "ok", value: undefined } : (read as ReturnType<Decoder<Box>>);
      },
      [undefined, origin, { ...unit(0), [sizes[0]!]: -1 }, { ...unit(0), [axes[0]!]: 0.1 }, { ...unit(0), other: 0 }],
    ),
    transformJson: codecOf<T>(
      transforms,
      (a) => ({ position: jsonOf(axes, a.position), rotation: jsonOf(turns, a.rotation) }),
      decodeFields({ position: decodePoint, rotation: decoderOf<R>(turns) }, { unknown: "refuse" }),
      [null, origin, { position: origin }, { position: origin, rotation: numbersByKey<R>(turns, () => 0) }, { position: origin, rotation: numbersByKey<R>(turns, () => 1) }, { ...d.noTransform, scale: 2 }],
    ),
    vectorAdd,
    vectorScale: {
      level: "action",
      name: `integers on ${vectors.name}`,
      carrier: vectors,
      actor: INTEGER_PRODUCT,
      act: { name: "scale", symbol: "•", arity: 2, apply: (factor, a) => d.scale(a, factor) },
      over: vectorAdd,
      claims: { actionClosed: true, actionIdentity: true, actionAssociative: true, actionDistributive: true },
    },
    pointMove: {
      level: "action",
      name: `vectors on ${points.name}`,
      carrier: points,
      actor: vectorAdd,
      act: { name: "move", symbol: "+", arity: 2, apply: (by, point) => d.add(point, by) },
      claims: { actionClosed: true, actionIdentity: true, actionAssociative: true },
    },
    boxLattice,
    boxMove: {
      level: "action",
      name: `vectors on ${boxes.name}`,
      carrier: boxes,
      actor: vectorAdd,
      act: { name: "move", symbol: "+", arity: 2, apply: (by, box) => (box === undefined ? undefined : d.move(box, by)) },
      over: union,
      claims: { actionClosed: true, actionIdentity: true, actionAssociative: true, actionDistributive: true },
    },
    transformCompose,
    transformPoint: {
      level: "action",
      name: `transforms on ${nearPoints.name}`,
      carrier: nearPoints,
      actor: transformCompose,
      act: { name: "transform", symbol: "•", arity: 2, apply: d.transform },
      claims: { actionClosed: true, actionIdentity: true, actionAssociative: true },
    },
    vectorToTransform: {
      level: "homomorphism",
      name: `${vectors.name} → ${transforms.name}`,
      carrier: vectors,
      source: vectorAdd,
      target: transformCompose,
      map: { name: "translation", symbol: "move", arity: 1, apply: (position) => ({ position, rotation: noRotation }) },
      back: { name: "move", symbol: "position", arity: 1, apply: ({ position, rotation }) => (sameRotation(rotation, noRotation) && vectors.contains(position) ? position : undefined) },
      claims: { mapClosed: true, keepsOperations: true, keepsIdentities: true, keepsInverses: true, injective: true },
    },
  };
};

/** The points, the vectors, the boxes and the rigid transforms of the plane: the records `Point`, `Rect` and `Transform2`. */
export const PLANE: Geometry<Point, Rect, Transform2> = /* @__PURE__ */ geometryOf<Point, Rect, Rotation2>({
  name: "the plane",
  axes: ["x", "y"],
  sizes: ["w", "h"],
  turns: ["cos", "sin"],
  signs: [1],
  noTransform: NO_TRANSFORM2,
  add: addPoints2,
  scale: scalePoint2,
  move: moveRect,
  union: unionRects,
  intersect: intersectRects,
  normalize: normalizeRotation2,
  compose: composeTransforms2,
  inverse: inverseTransform2,
  transform: transformPoint2,
  exactRotations: [NO_ROTATION2, { cos: 0, sin: 1 }, { cos: -1, sin: 0 }, { cos: 0, sin: -1 }],
  sampleRotation: (random) => rotationBy(random.range(-Math.PI, Math.PI)),
});

/** The points, the vectors, the boxes and the rigid transforms of space: the records `Point3`, `Box3` and `Transform3`. */
export const SPACE: Geometry<Point3, Box3, Transform3> = /* @__PURE__ */ geometryOf<Point3, Box3, Rotation3>({
  name: "space",
  axes: ["x", "y", "z"],
  sizes: ["w", "h", "d"],
  turns: ["x", "y", "z", "w"],
  signs: [1, -1],
  noTransform: NO_TRANSFORM3,
  add: addPoints3,
  scale: scalePoint3,
  move: moveBox3,
  union: unionBoxes3,
  intersect: intersectBoxes3,
  normalize: normalizeRotation3,
  compose: composeTransforms3,
  inverse: inverseTransform3,
  transform: transformPoint3,
  exactRotations: [NO_ROTATION3, { x: 0, y: 0, z: 1, w: 0 }, { x: 0.5, y: 0.5, z: 0.5, w: 0.5 }, { x: -0.5, y: 0.5, z: 0.5, w: -0.5 }],
  sampleRotation: (random) => rotationAbout({ x: random.range(-1, 1), y: random.range(-1, 1), z: random.range(0.1, 1) }, random.range(-2 * Math.PI, 2 * Math.PI)),
});

/** This function gives the types of a dimension in the form of a type library. The names are those of the TypeScript types. */
const typesOf = <P, B, T>(g: Geometry<P, B, T>, [point, vector, box, transform]: readonly [string, string, string, string]): readonly TypeForm<any>[] => [
  { name: point, domain: g.points, codecs: [g.pointJson], structures: [g.pointMove], maps: [] },
  { name: vector, domain: g.vectors, codecs: [g.vectorJson], structures: [g.vectorAdd, g.vectorScale], maps: [g.vectorToTransform] },
  { name: box, domain: g.boxes, codecs: [g.boxJson], structures: [g.boxLattice, g.boxMove], maps: [] },
  { name: transform, domain: g.transforms, codecs: [g.transformJson], structures: [g.transformCompose, g.transformPoint], maps: [] },
];

/** A vector of the plane. It has the record of a point. */
export type Vector2 = Point;

/** A vector of space. It has the record of a point. */
export type Vector3 = Point3;

/** The types of this library, in 2D and then in 3D. The function `checkPackage` of `@mark1russell7/structures/catalog` reads this list. */
export const TYPES: readonly TypeForm<any>[] = [
  ...typesOf(PLANE, ["Point", "Vector2", "Rect", "Transform2"]),
  ...typesOf(SPACE, ["Point3", "Vector3", "Box3", "Transform3"]),
];
