// The vectors, the unions of rectangles and the rigid transforms in the plane. `geometry3.ts` has the same functions in 3D.
import { overlapOf, type Point, type Rect } from "./geometry.ts";

/** The point at the origin of the plane. It is also the vector of length 0. */
export const ORIGIN2: Point = { x: 0, y: 0 };

/**
 * A rotation of the plane about the origin, as the cosine and the sine of its angle. Thus two rotations compose with no call of `Math.sin`.
 * A positive angle turns the x axis to the y axis. The y axis points down, so that is clockwise on a screen.
 */
export interface Rotation2 {
  /** The cosine of the angle. */
  readonly cos: number;
  /** The sine of the angle. */
  readonly sin: number;
}

/** The rotation that moves no point of the plane. */
export const NO_ROTATION2: Rotation2 = { cos: 1, sin: 0 };

/**
 * A rigid transform of the plane: the rotation of a point about the origin, then a move by `position`.
 * It has no scale, because the size of a box is in the box.
 */
export interface Transform2 {
  /** The move, after the rotation. */
  readonly position: Point;
  /** The rotation about the origin. */
  readonly rotation: Rotation2;
}

/** The transform that moves no point of the plane. */
export const NO_TRANSFORM2: Transform2 = { position: ORIGIN2, rotation: NO_ROTATION2 };

/** This function gives the sum of two vectors, or a point after a move by a vector. */
export function addPoints2(a: Point, b: Point): Point {
  return { x: a.x + b.x, y: a.y + b.y };
}

/** This function gives the vector from `b` to `a`: `a` minus `b`. */
export function subtractPoints2(a: Point, b: Point): Point {
  return { x: a.x - b.x, y: a.y - b.y };
}

/** This function gives a vector with each coordinate times `factor`. */
export function scalePoint2(point: Point, factor: number): Point {
  return { x: point.x * factor, y: point.y * factor };
}

/** This function gives the rotation by `angle` radians. An angle that is not finite gives a `RangeError`. */
export function rotationBy(angle: number): Rotation2 {
  if (!Number.isFinite(angle)) throw new RangeError("A rotation needs a finite angle.");
  return { cos: Math.cos(angle), sin: Math.sin(angle) };
}

/** This function gives the rotation `inner`, then the rotation `outer`, as one rotation. In the plane, the sequence has no effect. */
export function composeRotations2(outer: Rotation2, inner: Rotation2): Rotation2 {
  return { cos: outer.cos * inner.cos - outer.sin * inner.sin, sin: outer.sin * inner.cos + outer.cos * inner.sin };
}

/** This function gives the rotation that moves each point back: the rotation by the negative angle. */
export function inverseRotation2(rotation: Rotation2): Rotation2 {
  return { cos: rotation.cos, sin: -rotation.sin };
}

/**
 * This function gives the rotation with the length 1. Many products of rotations collect small float errors, and this function removes them.
 * A rotation of length 0, or a number that is not finite, gives a `RangeError`.
 */
export function normalizeRotation2(rotation: Rotation2): Rotation2 {
  const length = Math.hypot(rotation.cos, rotation.sin);
  if (!Number.isFinite(length) || length === 0) throw new RangeError("A rotation needs a finite cosine and sine with a length above 0.");
  return { cos: rotation.cos / length, sin: rotation.sin / length };
}

/** This function gives the point after the rotation about the origin. */
export function rotatePoint2(rotation: Rotation2, point: Point): Point {
  return { x: rotation.cos * point.x - rotation.sin * point.y, y: rotation.sin * point.x + rotation.cos * point.y };
}

/** This function gives the point after the transform: the rotation, then the move. */
export function transformPoint2(transform: Transform2, point: Point): Point {
  return addPoints2(rotatePoint2(transform.rotation, point), transform.position);
}

/**
 * This function gives the transform `inner`, then the transform `outer`, as one transform.
 * Thus `inner` is the place of a part in its parent, and `outer` is the place of the parent.
 */
export function composeTransforms2(outer: Transform2, inner: Transform2): Transform2 {
  return {
    position: transformPoint2(outer, inner.position),
    rotation: composeRotations2(outer.rotation, inner.rotation),
  };
}

/** This function gives the transform that moves each point back. */
export function inverseTransform2(transform: Transform2): Transform2 {
  const rotation = inverseRotation2(transform.rotation);
  return { position: scalePoint2(rotatePoint2(rotation, transform.position), -1), rotation };
}

/** This function gives a rectangle after a move by a vector. Its size does not change. */
export function moveRect(rect: Rect, by: Point): Rect {
  return { x: rect.x + by.x, y: rect.y + by.y, w: rect.w, h: rect.h };
}

/**
 * This function gives the smallest rectangle that holds two rectangles. The value `undefined` is the empty rectangle, which holds no point.
 * The union of a rectangle and the empty rectangle is that rectangle. A rectangle with the size 0 is not empty: it holds its corner.
 */
export function unionRects(a: Rect | undefined, b: Rect | undefined): Rect | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/**
 * This function gives the points that two rectangles share, as a rectangle. It gives `undefined`, the empty rectangle, when they share no point.
 * Two rectangles that only touch share an edge or a corner, so the result has the size 0 on one axis or two. `overlapOf` measures the insides.
 */
export function intersectRects(a: Rect | undefined, b: Rect | undefined): Rect | undefined {
  if (a === undefined || b === undefined) return undefined;
  const size = overlapOf(a, b);
  return size.x >= 0 && size.y >= 0 ? { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y), w: size.x, h: size.y } : undefined;
}
