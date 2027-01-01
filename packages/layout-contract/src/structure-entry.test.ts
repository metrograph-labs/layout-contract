import { random, seedOf } from "@mark1russell7/rigor-generators";
import { assertPackage, checkClaims, checkLaw, checkPackage, LAWS, type AnyLaw, type LawName, type LawReport } from "@mark1russell7/structures/catalog";
import { describe, expect, it } from "vitest";
import packageJson from "../package.json" with { type: "json" };
import { boundsOf3, type Point3, rotationAbout } from "./geometry3.ts";
import { subtractPoints2, unionRects } from "./plane.ts";
import * as entry from "./structure-entry.ts";
import { EPS } from "./tolerance.ts";

const { GRID_LIMIT, GRID_STEP, PLANE, ROTATION_EPS, SAMPLE_LIMIT, SPACE, TYPES } = entry;

/** A structure of any level. The wrong operations below change its fields by name. */
type Any = any;

/** The options of each law test. The runner makes the seed of a law from this seed, the name of the structure and the name of the law. */
const OPTIONS = { seed: seedOf("layout-contract/structure"), samples: 300 };

/** This function gives the report of one claim of a structure. The parts of the structure have their own reports. */
const reportOf = (s: Any, law: string): LawReport => {
  const report = checkClaims(s, OPTIONS).find((entry) => entry.path === s.name && entry.law === law);
  if (report === undefined) throw new Error(`no report of the law ${law}`);
  return report;
};

const change = (s: Any, field: string, apply: Any): Any => ({ ...s, [field]: { ...s[field], apply } });

/** This function gives two different members of a domain. */
const twoOf = (carrier: Any): readonly [Any, Any] => {
  const r = random("layout-contract/structure/two");
  const x = carrier.sample(r);
  let y = carrier.sample(r);
  while (carrier.equals(x, y)) y = carrier.sample(r);
  return [x, y];
};

/** The operation that gives a different member for each member. */
const other = (carrier: Any) => {
  const [x, y] = twoOf(carrier);
  return (a: Any): Any => (carrier.equals(a, x) ? y : x);
};

const LOST = { x: Number.NaN, position: { x: Number.NaN }, rotation: {} };

/** One wrong operation for each law. */
const FAULTS: Readonly<Record<string, (s: Any) => Any>> = {
  closed: (s) => change(s, "op", () => LOST),
  associative: (s) => change(s, "op", other(s.carrier)),
  commutative: (s) => change(s, "op", (a: Any) => a),
  idempotent: (s) => change(s, "op", other(s.carrier)),
  leftIdentity: (s) => change(s, "op", (a: Any) => a),
  rightIdentity: (s) => change(s, "op", (_: Any, b: Any) => b),
  inverseClosed: (s) => change(s, "inverse", () => LOST),
  leftInverse: (s) => change(s, "inverse", (a: Any) => a),
  rightInverse: (s) => change(s, "inverse", (a: Any) => a),
  reflexive: (s) => change(s, "leq", (a: Any, b: Any) => !s.carrier.equals(a, b)),
  antisymmetric: (s) => change(s, "leq", () => true),
  transitive: (s) => change(s, "leq", (a: Any, b: Any) => !s.leq.apply(b, a)),
  meetAgrees: (s) => change(s, "leq", (a: Any, b: Any) => s.leq.apply(b, a)),
  joinAgrees: (s) => change(s, "leq", (a: Any, b: Any) => s.leq.apply(b, a)),
  meetAbsorbs: (s) => ({ ...s, meet: change(s.meet, "op", s.join.op.apply) }),
  joinAbsorbs: (s) => ({ ...s, join: change(s.join, "op", s.meet.op.apply) }),
  encodesToJson: (s) => change(s, "encode", () => new Date(0)),
  decodesBack: (s) => change(s, "encode", () => s.encode.apply(twoOf(s.carrier)[0])),
  refusesForeign: (s) => change(s, "decode", () => ({ tag: "ok", value: twoOf(s.carrier)[0] })),
  mapClosed: (s) => change(s, "map", () => LOST),
  keepsOperations: (s) => change(s, "map", other(s.carrier)),
  keepsIdentities: (s) => change(s, "map", () => s.map.apply({ x: 1, y: 1, z: 1 })),
  keepsInverses: (s) => change(s, "map", () => s.map.apply({ x: 1, y: 1, z: 1 })),
  injective: (s) => change(s, "map", () => s.map.apply(twoOf(s.carrier)[0])),
  actionClosed: (s) => change(s, "act", () => LOST),
  actionIdentity: (s) => change(s, "act", (_: Any, p: Any) => other(s.carrier)(p)),
  actionAssociative: (s) => change(s, "act", (_: Any, p: Any) => other(s.carrier)(p)),
  // A constant action keeps a union, so this fault moves only the values with a text of an odd length.
  actionDistributive: (s) => change(s, "act", (g: Any, p: Any) => (s.carrier.show(p).length % 2 === 1 ? s.act.apply(g, p) : p)),
};

const DIMENSIONS = [
  { name: "the plane", g: PLANE as entry.Geometry<Any, Any, Any> },
  { name: "space", g: SPACE as entry.Geometry<Any, Any, Any> },
];

const parts: readonly Any[] = [
  entry.INTEGER_PRODUCT,
  ...TYPES.flatMap((type) => [...type.codecs, ...type.structures, ...type.maps]),
  ...DIMENSIONS.flatMap(({ g }) => [g.boxLattice.meet, g.boxLattice.join]),
];
const claims = parts.flatMap((s) => Object.keys(s.claims).map((law) => ({ structure: s.name as string, level: s.level as string, law, s })));

describe("the claims of the entry", () => {
  it.each(claims)("$structure ($level): $law holds, and it fails for a wrong operation", ({ s, law }) => {
    const report = reportOf(s, law);
    expect(report.failure).toBeNull();
    expect(report.cases).toBeGreaterThan(0);
    const fault = FAULTS[law];
    if (fault === undefined) throw new Error(`no wrong operation for the law ${law}`);
    expect(reportOf(fault(s), law).failure).not.toBeNull();
  });

  it("each wrong operation has a claim that it breaks", () => {
    expect([...new Set(claims.map(({ law }) => law))].sort()).toEqual(Object.keys(FAULTS).sort());
  });

  it("each refuted law fails at its values, and no part claims it", () => {
    const refuted = parts.flatMap((s) => (s.refuted ?? []).map((r: Any) => ({ s, ...r })));
    expect(refuted.map(({ s, law }) => `${s.name}: ${law}`)).toEqual([
      "boxes of the plane (⊆): total",
      "boxes of the plane (⊆): distributive",
      "boxes of space (⊆): total",
      "boxes of space (⊆): distributive",
    ]);
    for (const { s, law, arguments: values } of refuted) {
      const { arity, check }: AnyLaw = LAWS[law as LawName];
      expect(values).toHaveLength(arity);
      // The runner reads a throw as a failed law. This direct call lets a throw fail the test.
      expect(check(s as never, values as never)).toBe(false);
      expect(s.claims).not.toHaveProperty(law);
    }
  });
});

describe("the form of a type library", () => {
  const manifest = { name: packageJson.name, exports: packageJson.exports };

  it("the check of the package finds no problem", () => {
    const report = checkPackage(manifest, entry, OPTIONS);
    expect(() => assertPackage(report)).not.toThrow();
    expect(TYPES.map(({ name }) => name)).toEqual(["Point", "Vector2", "Rect", "Transform2", "Point3", "Vector3", "Box3", "Transform3"]);
    expect(packageJson.publishConfig.exports).toHaveProperty(["./structure"]);
  });
});

describe.each(DIMENSIONS)("the faults that a person can make in $name", ({ g }) => {
  const failureOf = (s: Any, law: string): unknown => reportOf(s, law).failure;

  it("a composition in the wrong sequence fails the action on the points", () => {
    const actor = change(g.transformCompose, "op", (a: Any, b: Any) => g.transformCompose.op.apply(b, a));
    expect(failureOf({ ...g.transformPoint, actor }, "actionAssociative")).not.toBeNull();
  });

  it("a composition with an error of 3 times the tolerance fails the action on the points", () => {
    const shifted = (by: number) =>
      change(g.transformCompose, "op", (a: Any, b: Any) => {
        const both = g.transformCompose.op.apply(a, b);
        return { ...both, position: { ...both.position, x: both.position.x + by } };
      });
    expect(failureOf({ ...g.transformPoint, actor: shifted(3 * EPS) }, "actionAssociative")).not.toBeNull();
    expect(failureOf({ ...g.transformPoint, actor: shifted(0) }, "actionAssociative")).toBeNull();
  });

  it("an inverse that does not rotate the move fails", () => {
    const wrong = change(g.transformCompose, "inverse", (a: Any) => ({ position: g.vectorAdd.inverse.apply(a.position), rotation: g.transformCompose.inverse.apply(a).rotation }));
    expect(failureOf(wrong, "leftInverse")).not.toBeNull();
  });

  it("a union that takes a box at the origin as the empty box fails", () => {
    const origin = g.boxLattice.join.op.apply({ x: 0, y: 0, z: 0, w: 0, h: 0, d: 0 }, undefined);
    const join = { ...g.boxLattice.join, identity: { ...g.boxLattice.join.identity, value: origin } };
    expect(failureOf(join, "leftIdentity")).not.toBeNull();
  });

  it("a union that adds the sizes fails", () => {
    const join = change(g.boxLattice.join, "op", (a: Any, b: Any) => (a === undefined || b === undefined ? (a ?? b) : { ...g.boxLattice.join.op.apply(a, b), w: a.w + b.w }));
    expect(failureOf(join, "idempotent")).not.toBeNull();
  });

  it("the move by the difference of two points gives the first point, and not with the sign of an inverse", () => {
    const { points, vectorAdd, pointMove } = g;
    const between = (a: Any, b: Any): Any => vectorAdd.op.apply(a, vectorAdd.inverse.apply(b));
    const check = (move: (by: Any, p: Any) => Any) =>
      checkLaw({ path: points.name, law: "moveOfDifference", arity: 2, source: points, holds: ([a, b]) => points.equals(move(between(a, b), b), a) }, OPTIONS);
    expect(check(pointMove.act.apply).failure).toBeNull();
    // This action by the inverse keeps each law of an action, so only the relation with the difference finds it.
    const opposite = (by: Any, p: Any): Any => pointMove.act.apply(vectorAdd.inverse.apply(by), p);
    expect(failureOf(change(pointMove, "act", opposite), "actionAssociative")).toBeNull();
    expect(check(opposite).failure).not.toBeNull();
  });
});

describe("the limits that the entry states", () => {
  it("a sum off the grid is not associative, so the domain of the vectors has only the grid", () => {
    const at = (x: number) => ({ x, y: 0 });
    const { op, carrier } = PLANE.vectorAdd;
    expect(carrier.contains(at(0.1))).toBe(false);
    expect(op.apply(op.apply(at(0.1), at(0.2)), at(0.3))).not.toEqual(op.apply(at(0.1), op.apply(at(0.2), at(0.3))));
  });

  it("the grid ends at its limit, and the last step there is exact", () => {
    const { contains } = PLANE.points;
    expect(contains({ x: GRID_LIMIT, y: -GRID_LIMIT })).toBe(true);
    expect(contains({ x: GRID_LIMIT + GRID_STEP, y: 0 })).toBe(false);
    expect(GRID_LIMIT + GRID_LIMIT - GRID_STEP - GRID_LIMIT).toBe(GRID_LIMIT - GRID_STEP);
    const all = { x: -GRID_LIMIT, y: 0, w: 2 * GRID_LIMIT, h: 0 };
    expect(PLANE.boxes.contains(all)).toBe(true);
    expect(unionRects({ x: -GRID_LIMIT, y: 0, w: 0, h: 0 }, { x: GRID_LIMIT - GRID_STEP, y: 0, w: GRID_STEP, h: 0 })).toEqual(all);
  });

  it.each(DIMENSIONS)("at the largest samples of $name, the error of a composition is below a tenth of the tolerance", ({ g }) => {
    const r = random("layout-contract/structure/error");
    let worst = 0;
    for (let i = 0; i < 20_000; i += 1) {
      const corner = (): Any => Object.fromEntries(Object.keys(g.vectorAdd.identity.value).map((axis) => [axis, r.chance(0.5) ? SAMPLE_LIMIT : -SAMPLE_LIMIT]));
      const [a, b] = [{ ...g.transforms.sample(r), position: corner() }, { ...g.transforms.sample(r), position: corner() }];
      const p = corner();
      const one = g.transformPoint.act.apply(g.transformCompose.op.apply(a, b), p);
      const two = g.transformPoint.act.apply(a, g.transformPoint.act.apply(b, p));
      for (const axis of Object.keys(p)) worst = Math.max(worst, Math.abs(one[axis] - two[axis]));
    }
    expect(worst).toBeGreaterThan(0);
    expect(worst).toBeLessThan(EPS / 10);
  });

  it("a sum or a product above its limit is not in the domain", () => {
    const { actor, act, carrier } = PLANE.vectorScale;
    expect(carrier.contains(PLANE.vectorAdd.op.apply({ x: GRID_LIMIT, y: 0 }, { x: GRID_STEP, y: 0 }))).toBe(false);
    expect(carrier.contains(act.apply(2, { x: GRID_LIMIT, y: 0 }))).toBe(false);
    expect(actor.carrier.contains(actor.op.apply(2 ** 27, 2 ** 27))).toBe(false);
  });

  // The samples of the domain have a length of 1, so this test makes members near the limit. The factor 0.95 leaves space for the rounding of the members.
  it.each(DIMENSIONS)("the transforms of $name at the limit of the rotation tolerance keep the laws, and equal rotations move a point to equal points", ({ g }) => {
    const r = random("layout-contract/structure/rotation-limit");
    const { op, inverse, identity, carrier } = g.transformCompose;
    const { apply } = g.transformPoint.act;
    const axes = Object.keys(g.vectorAdd.identity.value);
    const corner = (): Any => Object.fromEntries(axes.map((axis) => [axis, r.chance(0.5) ? SAMPLE_LIMIT : -SAMPLE_LIMIT]));
    const changed = (t: Any, by: (value: number) => number): Any => ({ ...t, rotation: Object.fromEntries(Object.entries<number>(t.rotation).map(([key, value]) => [key, by(value)])) });
    const atLimit = (): Any => {
      const length = 1 + r.pick([-0.95, 0.95]) * ROTATION_EPS;
      return changed({ ...carrier.sample(r), position: corner() }, (value) => value * length);
    };
    for (let i = 0; i < 5_000; i += 1) {
      const [a, b, p] = [atLimit(), atLimit(), corner()];
      expect(carrier.contains(a)).toBe(true);
      expect(carrier.contains(op.apply(a, b))).toBe(true);
      expect(carrier.contains(inverse.apply(a))).toBe(true);
      expect(carrier.equals(op.apply(a, identity.value), a)).toBe(true);
      expect(carrier.equals(op.apply(a, inverse.apply(a)), identity.value)).toBe(true);
      expect(carrier.equals(op.apply(inverse.apply(a), a), identity.value)).toBe(true);
      expect(g.nearPoints.equals(apply(op.apply(a, b), p), apply(a, apply(b, p)))).toBe(true);
      const near = changed(a, (value) => value + r.pick([-0.95, 0.95]) * ROTATION_EPS);
      expect(carrier.equals(a, near)).toBe(true);
      expect(g.nearPoints.equals(apply(a, p), apply(near, p))).toBe(true);
    }
  });

  it("a rotation of space and its negative quaternion are one rotation, and a small turn is another rotation", () => {
    const { transforms } = SPACE;
    const turn = (angle: number) => ({ position: { x: 0, y: 0, z: 0 }, rotation: rotationAbout({ x: 1, y: 2, z: 3 }, angle) });
    expect(transforms.equals(turn(1), turn(1 + 2 * Math.PI))).toBe(true);
    expect(transforms.show(turn(1)).slice(0, 30)).toBe(transforms.show(turn(1 + 2 * Math.PI)).slice(0, 30));
    expect(transforms.equals(turn(1), turn(1 + 100 * ROTATION_EPS))).toBe(false);
  });

  it("the JSON of a transform keeps each digit, not only the digits above the tolerance", () => {
    const r = random("layout-contract/structure/json");
    for (const { transforms, transformJson } of [PLANE, SPACE] as readonly Any[]) {
      for (let i = 0; i < 200; i += 1) {
        const value = transforms.sample(r);
        const back = transformJson.decode.apply(JSON.parse(JSON.stringify(transformJson.encode.apply(value))));
        expect(transforms.show(back.value)).toBe(transforms.show(value));
      }
    }
  });
});

describe("the functions of the entry and the other functions of the package", () => {
  it("the union of the bounds of two lists of points is the bounds of the two lists", () => {
    const { points, boxLattice } = SPACE;
    const r = random("layout-contract/structure/bounds");
    const some = (): readonly Point3[] => Array.from({ length: r.int(0, 3) }, () => points.sample(r));
    for (let i = 0; i < 200; i += 1) {
      const [a, b] = [some(), some()];
      expect(SPACE.boxes.equals(boxLattice.join.op.apply(boundsOf3(a), boundsOf3(b)), boundsOf3([...a, ...b]))).toBe(true);
    }
  });

  it("the difference of two vectors is the sum with the negative vector", () => {
    const { vectors, vectorAdd } = PLANE;
    const r = random("layout-contract/structure/difference");
    for (let i = 0; i < 200; i += 1) {
      const [a, b] = [vectors.sample(r), vectors.sample(r)];
      expect(vectors.equals(subtractPoints2(a, b), vectorAdd.op.apply(a, vectorAdd.inverse.apply(b)))).toBe(true);
    }
  });
});
