// The shared corpus generator (`docs/CORPUS.md`): the dimension schema, the family registry and the seeded random numbers.
// An engine owns its families and gives them to a registry. This file imports no engine and no API of Node, so a browser can run it.
import type { DistributionSpec } from "@mark1russell7/rigor-generators";
import type { FamilyBy } from "./corpus.ts";
import { EDGE_KEY_STEP_VERSION, edgeKeyStep, edgeStep, type EdgeKey, type EdgeStepParams } from "./edges.ts";
import { documentHash } from "./hash.ts";
import type { LayoutInput, Obstacle } from "./input.ts";
import { mulberry32, randomInt, stepRandom } from "./random.ts";
import { SHAPE_KIND_IDS } from "./shapes.ts";
import { paramActive, paramAt, paramLevels, paramProblem, paramUnit, paramValue, type ParamValue, type SpaceParam } from "./strategy-space.ts";

/**
 * One dimension of a corpus: a param of `strategy-space.ts` with its meaning and the engines that use it.
 * The field `when` has the form of `SpaceParam.when`: the dimension is active only for some values of an earlier dimension.
 */
export interface CorpusDimension extends SpaceParam {
  /** The meaning of the dimension, in one sentence. */
  readonly meaning: string;
  /** The engines that read the dimension, for example `packing`, `highways` and `joint`. */
  readonly engines: readonly string[];
  /** The values of a sweep. Without them, a sweep uses the values of an `enum`, `false` and `true` of a `bool`, or the default. */
  readonly levels?: readonly ParamValue[];
  /**
   * The values that the family accepts. Without it, the family accepts each value of the dimension.
   * A list is for an `enum` or a `bool`. A sub-range is for an `int` or a `real`.
   * The default and each level are supported values. `resolve` and `generate` refuse a value that is not supported.
   */
  readonly supported?: SupportedValues;
  /**
   * The output fields that a value other than the default makes wrong, for example `known`.
   * Then `generate` of a registry removes these fields from the output, and lists them in `invalidated`.
   */
  readonly invalidates?: readonly string[];
  /**
   * The count of decimal places that the family uses for a value of a numeric dimension: a whole number of 0 or more.
   * Only the `invalidates` compare reads it. The registry rounds the value and the default to it before the compare.
   * The cells, the cell keys, `rngOf` and the value that `generate` gets do not change.
   */
  readonly precision?: number;
  /**
   * The distribution of each value of an `enum` that names a distribution of sizes or aspects, as a `DistributionSpec` of `rigor-generators`.
   * Each key is a value of the dimension. A value with no key draws nothing.
   */
  readonly distributions?: Readonly<Record<string, DistributionSpec>>;
}

/**
 * The supported values of a dimension (`CorpusDimension.supported`).
 * The list form gives the values of an `enum` or a `bool`. The range form gives a sub-range of an `int` or a `real`.
 * A range without `min` or `max` keeps that end of the dimension.
 */
export type SupportedValues = readonly ParamValue[] | SupportedRange;

/** The range form of `SupportedValues`: the least and the largest supported value of a numeric dimension. */
export interface SupportedRange {
  /** The least supported value. */
  readonly min?: number;
  /** The largest supported value. */
  readonly max?: number;
}

/** The name of the output field that lists the fields that `generate` of a registry removed. */
export const INVALIDATED_FIELD = "invalidated";

/** The values of the dimensions of one input: one value for each name. */
export type DimensionValues = Readonly<Record<string, ParamValue>>;

/** A factory of seeded random numbers: it gives a source of numbers in [0, 1) for a seed. */
export type RngFactory = (seed: number) => () => number;

/**
 * The cross-engine note of a family. `exact` tells that each JavaScript engine gives the same output.
 * `libm-dependent` tells that the family uses a function that is not correctly rounded in each engine, for example `Math.log`, `Math.cos` or `**`.
 */
export type CrossEngine = "exact" | "libm-dependent";

/** The random numbers of the default factory: `mulberry32` of `random.ts`. Its stream is pinned in `families.test.ts`. */
export const DEFAULT_RNG: RngFactory = mulberry32;

/** The distribution of the uniform draws of a family: `beta(1, 1)` gives each number from 0 to 1 with the same density. */
export const UNIFORM_DRAW: DistributionSpec = /* @__PURE__ */ Object.freeze({ family: "beta", a: 1, b: 1 });

/**
 * The distribution of one size of the items of a family, as a fact about the generator. The registry does not draw from it.
 * A size is `min + (max - min) * x`, where `x` has the distribution. A family of whole sizes rounds it.
 */
export interface SizeDraw {
  readonly of: "width" | "height" | "radius";
  readonly min: number;
  readonly max: number;
  readonly distribution: DistributionSpec;
}

/** The context that a registry gives to `generate`. */
export interface GenerateContext {
  /** The random factory of the family: its own `rng`, or `DEFAULT_RNG`. */
  readonly rng: RngFactory;
  /** The source of random numbers of the input: `rng(rngSeed(seed, dims))`. A family that does not use it takes no numbers from it. */
  readonly random: () => number;
  /** The name of the corpus of the input, when the caller gives one. */
  readonly set?: string;
}

/**
 * A family of a corpus: a seeded generator with declared dimensions. The engine that owns it gives it to a registry.
 * The registry gives `generate` the raw seed and the full dimension values.
 * The registry changes the output only for a dimension with `invalidates` at a value other than its default.
 */
export interface CorpusFamily<O = LayoutInput> {
  /** The name of the family, for example `rect-grid`. */
  readonly name: string;
  /** The version. A change of the output of the family needs a new version. A dimension of only some versions is in the list of those versions only. */
  readonly version: number;
  /** The engine that owns the definition of the family, for example `packing`. */
  readonly owner: string;
  /** The meaning of the family, in one sentence. */
  readonly meaning: string;
  /** The dimensions of the family, in their order. A dimension with `when` comes after the dimension that its `when` names. The name `kind` is reserved. */
  readonly dimensions: readonly CorpusDimension[];
  /** The text of the rule that gives the random numbers of an input from its seed and its dimensions. */
  readonly seeding: string;
  /** The cross-engine note of the family. */
  readonly crossEngine: CrossEngine;
  /** The random factory of the family. The default is `DEFAULT_RNG`. */
  readonly rng?: RngFactory;
  /** This function gives the seed of `context.random` from the input seed and the full dimension values. The default gives the input seed. */
  readonly rngSeed?: (seed: number, dims: DimensionValues) => number;
  /** The dimensions of the family key of `familyBy`, after the kind of the cell. A dimension with `when` is not permitted. The default is no dimension. */
  readonly familyBy?: readonly string[];
  /** The distribution of each size that the family draws. A family that reads its sizes from a dimension states them in `distributions` of that dimension. */
  readonly sizes?: readonly SizeDraw[];
  /**
   * This function gives the hash of an output after the registry removes the fields of `invalidates`. The default is `documentHash` of `hash.ts`.
   * The registry uses it only for an output with a `hash` field of text. The registry gives it an output of the family.
   * Its parameter has the type `never`, so a family of each output type can be a `CorpusFamily<unknown>`.
   */
  readonly hash?: (output: never) => string;
  /** This function gives the input of a seed. `dims` has a value for each dimension, also for an inactive dimension. */
  generate(seed: number, dims: DimensionValues, context: GenerateContext): O;
}

/** The options of `generate` of a registry. */
export interface GenerateOptions {
  /** The version of the family. The default is the first version that the registry got. */
  readonly version?: number;
  /** The name of the corpus. The registry gives it to the family in `context.set`. */
  readonly set?: string;
}

/** The options of `cells` and `cellCount` of a registry. */
export interface CellsOptions {
  readonly version?: number;
  /** The dimensions of the sweep. The other dimensions keep their defaults. The default is each dimension of the family. */
  readonly sweep?: readonly string[];
  /** The values of a sweep for some dimensions, in place of the levels of the dimensions. */
  readonly levels?: Readonly<Record<string, readonly ParamValue[]>>;
}

/** The cell of an input of a registry: `<name>@<version>` of its family in `kind` (`familyKind`), and the value of each active dimension. */
export type RegistryCell = Readonly<Record<string, ParamValue>> & { readonly kind: string };

/** This function gives the `kind` of the cells of a version of a family: `<name>@<version>`, for example `rect-grid@2`. Thus two versions do not share a family key. */
export function familyKind(name: string, version: number): string {
  return `${name}@${version}`;
}

/** A registry of families. An import registers nothing: a host makes a registry from the lists of families of the engines. */
export interface FamilyRegistry<O = LayoutInput> {
  /** This method adds a family. It throws a `RangeError` for a second family with the same name and version, or for a bad dimension. */
  register(family: CorpusFamily<O>): FamilyRegistry<O>;
  /** This method gives a family. Without a version, it gives the first version that the registry got. It throws a `RangeError` for an unknown family. */
  family(name: string, version?: number): CorpusFamily<O>;
  /** This method gives each family, in the order of registration. */
  families(): readonly CorpusFamily<O>[];
  /**
   * This method gives the full dimension values of an input. It throws a `RangeError` for an unknown dimension, a bad value or a value that is not supported.
   * The methods with `dims` accept a cell of `cellOf`: they ignore a `kind` that is the `familyKind` of the family, and refuse another `kind`.
   */
  resolve(name: string, dims?: Readonly<Record<string, ParamValue>>, version?: number): DimensionValues;
  /**
   * This method gives the input of a seed: the output of the family. A dimension with `invalidates` at a value other than its default changes it.
   * Then the method removes those fields, adds their names to `invalidated` and calculates the `hash` again. Another output has no change.
   */
  generate(name: string, seed: number, dims?: Readonly<Record<string, ParamValue>>, options?: GenerateOptions): O;
  /** This method gives the cell of an input: the `familyKind` of the family version and the value of each active dimension. */
  cellOf(name: string, dims?: Readonly<Record<string, ParamValue>>, version?: number): RegistryCell;
  /** This method gives the full dimension values of each cell of a sweep, without the dead combinations of `when`. */
  cells(name: string, options?: CellsOptions): Generator<DimensionValues>;
  /** This method gives the count of the cells of `cells`. It makes no input. */
  cellCount(name: string, options?: CellsOptions): number;
  /** This method gives the defaults, and each end of each numeric range. The dimensions that a `when` needs get its first supported value. The other dimensions keep their defaults. */
  boundaryCells(name: string, version?: number): DimensionValues[];
  /** This method gives the random source of an input: the stream that `generate` gets in `context.random`. */
  rngOf(name: string, version?: number): (seed: number, dims?: Readonly<Record<string, ParamValue>>) => () => number;
  /** This method gives the map form of `FamilyBy` for the cells of `cellOf`: the `familyKind` of each family version, with its own `familyBy`. */
  familyBy(): FamilyBy;
}

/** This function gives an `enum` dimension. */
const choice = (name: string, values: readonly string[], value: string, meaning: string, engines: readonly string[]): CorpusDimension =>
  Object.freeze({ name, kind: "enum", values: Object.freeze([...values]), default: value, meaning, engines: Object.freeze([...engines]) });

/** This function gives an `int` or a `real` dimension. */
const range = (
  name: string,
  kind: "int" | "real",
  limits: { readonly min: number; readonly max: number; readonly value: number; readonly scale?: "linear" | "log"; readonly levels?: readonly number[] },
  meaning: string,
  engines: readonly string[],
): CorpusDimension =>
  Object.freeze({
    name,
    kind,
    min: limits.min,
    max: limits.max,
    default: limits.value,
    scale: limits.scale ?? "linear",
    ...(limits.levels === undefined ? {} : { levels: Object.freeze([...limits.levels]) }),
    meaning,
    engines: Object.freeze([...engines]),
  });

/**
 * This function gives a dimension with the condition `when`, as a frozen object.
 * A spread in the literal of `CORPUS_DIMENSIONS` is a side effect for a bundler, so the copy is in this function.
 */
const withWhen = (dimension: CorpusDimension, when: NonNullable<CorpusDimension["when"]>): CorpusDimension => Object.freeze({ ...dimension, when });

const P = "packing";
const H = "highways";
const J = "joint";

/**
 * The shared dimension table. A family takes a dimension of it with `sharedDimension`, or declares its own dimension.
 * The coverage table of each dimension and each engine is in `docs/CORPUS.md`.
 */
export const CORPUS_DIMENSIONS: Readonly<Record<string, CorpusDimension>> = /* @__PURE__ */ Object.freeze({
  count: /* @__PURE__ */ range("count", "int", { min: 0, max: 100_000, value: 100, scale: "log", levels: [1, 10, 100, 1000, 10_000] }, "The count of the items (n) of an input.", [P, H, J]),
  sizes: /* @__PURE__ */ choice("sizes", ["identical", "nearIdentical", "uniform", "heavyTail", "bimodal", "extremeAspect"], "uniform", "The distribution of the sizes of the items.", [P, J]),
  aspect: /* @__PURE__ */ range("aspect", "real", { min: 0.25, max: 4, value: 1, scale: "log" }, "The width over the height of a container with no fixed size.", [P]),
  density: /* @__PURE__ */ range("density", "real", { min: 0.05, max: 1, value: 0.4, scale: "linear" }, "The area of the items over the area of the frame of the container.", [P]),
  obstacles: /* @__PURE__ */ choice("obstacles", ["none", "center", "scattered", "wall", "corridors", "touching", "edge"], "none", "The layout of the fixed obstacles.", [P, J]),
  containerSize: /* @__PURE__ */ choice("containerSize", ["fixed", "freeHeight", "freeWidth", "freeAspect", "freeArea"], "fixed", "The sides of the container that the engine can change.", [P, J]),
  containerShape: /* @__PURE__ */ choice("containerShape", ["rect", "convex", "polygon", "circle", "ellipse", "holes"], "rect", "The kind of the shape of the container.", [P, J]),
  shape: /* @__PURE__ */ choice("shape", SHAPE_KIND_IDS, "rect", "The shape kind of each item: a `ShapeKind` of `shapes.ts`.", [P]),
  order: /* @__PURE__ */ choice("order", ["free", "soft"], "free", "The reading order of the items: no order, or a rank on each item.", [P]),
  groups: /* @__PURE__ */ choice("groups", ["none", "flat", "nested"], "none", "The groups of the items: no groups, one level, or groups in groups.", [H, J]),
  edgeDensity: /* @__PURE__ */ choice("edgeDensity", ["sparse", "medium", "dense"], "medium", "The mean count of the edges of each item: 0.5, 1.5 or 4.", [H, J]),
  edgeShape: /* @__PURE__ */ choice("edgeShape", ["random", "clustered", "hubChain", "hubs", "longRange", "tree", "bundled"], "random", "The topology of the edges.", [H, J]),
  ports: /* @__PURE__ */ choice("ports", ["free", "sides", "fixed"], "free", "The ports of the edges: free, a side for each end, or fixed ports.", [H, J]),
  edgeKey: /* @__PURE__ */ choice("edgeKey", ["none", "random", "cluster"], "none", "The key of each edge in `data.collection`: absent, a random name for each target box, or a name for each cluster of boxes.", [H, J]),
  hubBy: /* @__PURE__ */ withWhen(
    /* @__PURE__ */ choice("hubBy", ["area", "random"], "area", "The order of the hubs of the shapes hubs and tree: the largest item first, or random.", [J]),
    /* @__PURE__ */ Object.freeze({ param: "edgeShape", in: /* @__PURE__ */ Object.freeze(["hubs", "tree"]) }),
  ),
  spacing: /* @__PURE__ */ choice("spacing", ["stress", "gap", "margin", "both"], "both", "The split of the route clearance between the margins and the gap. `stress` has neither.", [J]),
  margin: /* @__PURE__ */ range("margin", "real", { min: 0, max: 32, value: 0 }, "The margin of each item, in units.", [P, J]),
  gap: /* @__PURE__ */ range("gap", "real", { min: 0, max: 32, value: 0 }, "The free space between two items, in units.", [P, J]),
});

/**
 * This function gives a dimension of `CORPUS_DIMENSIONS`, with the fields of `patch` over it. It throws a `RangeError` for an unknown name.
 * With `supported`, `invalidates`, `precision` or `distributions` in the patch, it also throws a `RangeError` for a bad dimension, as `ownerDimension` does.
 */
export function sharedDimension(name: string, patch: Partial<CorpusDimension> = {}): CorpusDimension {
  const base = Object.hasOwn(CORPUS_DIMENSIONS, name) ? CORPUS_DIMENSIONS[name] : undefined;
  if (base === undefined) throw new RangeError(`The shared dimension table has no dimension "${name}".`);
  const dim: CorpusDimension = Object.freeze({ ...base, ...patch, name });
  if (patch.supported !== undefined || patch.invalidates !== undefined || patch.precision !== undefined || patch.distributions !== undefined)
    throwProblems(`sharedDimension: the dimension "${name}"`, ownProblems(dim));
  return dim;
}

/** The fields of a dimension that the owner declares: each field of `CorpusDimension` but the name. */
export type OwnerDimensionSpec = Omit<CorpusDimension, "name">;

/**
 * This function gives a dimension that only its owner declares, for example `cut` of a family of `packing`.
 * It throws a `RangeError` for a name of `CORPUS_DIMENSIONS`, the reserved name `kind`, or a bad default, level, `supported`, `invalidates` or `precision`.
 * The registry examines the `when` of the dimension, because it needs the earlier dimensions.
 */
export function ownerDimension(name: string, spec: OwnerDimensionSpec): CorpusDimension {
  const where = `ownerDimension: the dimension "${name}"`;
  if (typeof name !== "string" || name === "") throw new RangeError("ownerDimension: the name of a dimension is a text that is not empty.");
  if (name === "kind") throw new RangeError(`${where} has a reserved name: the cell of \`cellOf\` has the \`familyKind\` of the family in \`kind\`.`);
  if (Object.hasOwn(CORPUS_DIMENSIONS, name)) throw new RangeError(`${where} is in the shared dimension table. Use sharedDimension("${name}") for it.`);
  const dim: CorpusDimension = Object.freeze({ ...spec, name });
  throwProblems(where, ownProblems(dim));
  return dim;
}

/** This function throws a `RangeError` with each problem of a list. An empty list throws nothing. */
function throwProblems(where: string, problems: readonly string[]): void {
  if (problems.length > 0) throw new RangeError(`${where} is not good: ${problems.join("; ")}.`);
}

/** This function tells if a value of the stable form of a dimension is in its `supported` values. Without `supported`, each value is in them. */
function inSupported(dim: CorpusDimension, value: ParamValue): boolean {
  const s = dim.supported;
  if (s === undefined) return true;
  if (isSupportedList(s)) return s.some((v) => paramValue(dim, v) === value);
  if (typeof value !== "number") return false;
  return (s.min === undefined || value >= s.min) && (s.max === undefined || value <= s.max);
}

/** This function tells if `SupportedValues` has the list form. */
const isSupportedList = (s: SupportedValues): s is readonly ParamValue[] => Array.isArray(s);

/**
 * This function tells if a family accepts a value of a dimension. A site uses it to show the values that a family does not support.
 * It gives `false` for a bad value, and for a value outside `supported`. Without `supported`, it gives `true` for each good value.
 */
export function dimensionSupports(dim: CorpusDimension, value: unknown): boolean {
  if (paramProblem(dim, value) !== undefined) return false;
  return inSupported(dim, paramValue(dim, value as ParamValue));
}

/** This function gives the text of the supported values of a dimension, for a message. */
function supportedText(dim: CorpusDimension): string {
  const s = dim.supported;
  if (s === undefined) return "each value";
  if (isSupportedList(s)) return s.map((v) => JSON.stringify(v)).join(", ");
  return `the values from ${s.min ?? dim.min} to ${s.max ?? dim.max}`;
}

/** This function gives the problems of one dimension that need no other dimension: the default, the levels, `supported`, `invalidates` and `precision`. */
function ownProblems(d: CorpusDimension): string[] {
  const out: string[] = [];
  const bad = paramProblem(d, d.default);
  if (bad !== undefined) out.push(`the default of "${d.name}" is bad: ${bad}`);
  for (const v of d.levels ?? []) {
    const p = paramProblem(d, v);
    if (p !== undefined) out.push(`a level of "${d.name}" is bad: ${p}`);
  }
  out.push(...supportProblems(d, bad === undefined));
  out.push(...invalidatesProblems(d));
  out.push(...precisionProblems(d));
  out.push(...distributionProblems(d));
  return out;
}

/** This function gives the problems of the `distributions` of a dimension. The dimension is not an `enum`, or a key is not a value. */
function distributionProblems(d: CorpusDimension): string[] {
  if (d.distributions === undefined) return [];
  if (d.kind !== "enum") return [`the distributions of "${d.name}" are for an enum, but the dimension is a ${d.kind}`];
  return Object.keys(d.distributions)
    .filter((key) => paramProblem(d, key) !== undefined)
    .map((key) => `the distributions of "${d.name}" have the key "${key}", which is not a value`);
}

/** This function gives the problems of the `supported` values of a dimension. `goodDefault` tells that the default is a good value. */
function supportProblems(d: CorpusDimension, goodDefault: boolean): string[] {
  const s = d.supported;
  if (s === undefined) return [];
  const out: string[] = [];
  const numeric = d.kind === "int" || d.kind === "real";
  if (isSupportedList(s)) {
    if (numeric) return [`the supported values of "${d.name}" are a range with min and max, because the dimension is numeric`];
    if (s.length === 0) return [`the supported values of "${d.name}" are an empty list`];
    for (const v of s) {
      const p = paramProblem(d, v);
      if (p !== undefined) out.push(`a supported value of "${d.name}" is bad: ${p}`);
    }
    if (new Set(s).size !== s.length) out.push(`the supported values of "${d.name}" have a value two times`);
  } else {
    if (s === null || typeof s !== "object") return [`the supported values of "${d.name}" are a list or a range`];
    if (!numeric) return [`the supported values of "${d.name}" are a list, because the dimension is not numeric`];
    for (const end of [s.min, s.max]) {
      if (end === undefined) continue;
      const p = paramProblem(d, end);
      if (p !== undefined) out.push(`an end of the supported range of "${d.name}" is bad: ${p}`);
    }
    if (s.min !== undefined && s.max !== undefined && s.min > s.max) out.push(`the supported range of "${d.name}" has a min above its max`);
  }
  if (out.length > 0) return out;
  if (goodDefault && !inSupported(d, paramValue(d, d.default))) out.push(`the default of "${d.name}" is not a supported value`);
  for (const v of d.levels ?? []) if (paramProblem(d, v) === undefined && !inSupported(d, paramValue(d, v))) out.push(`the level ${JSON.stringify(v)} of "${d.name}" is not a supported value`);
  return out;
}

/** This function gives the problems of the `invalidates` fields of a dimension. */
function invalidatesProblems(d: CorpusDimension): string[] {
  const list = d.invalidates;
  if (list === undefined) return [];
  if (!Array.isArray(list) || !list.every((f) => typeof f === "string" && f !== "")) return [`the invalidates of "${d.name}" is not a list of field names`];
  const out: string[] = [];
  if (new Set(list).size !== list.length) out.push(`the invalidates of "${d.name}" has a field two times`);
  for (const f of ["hash", INVALIDATED_FIELD]) if (list.includes(f)) out.push(`the invalidates of "${d.name}" has the field "${f}", which the registry writes`);
  return out;
}

/** This function gives the problems of the `precision` of a dimension. A bad value and a dimension that is not numeric are problems. */
function precisionProblems(d: CorpusDimension): string[] {
  const p: unknown = d.precision;
  if (p === undefined) return [];
  if (typeof p !== "number" || !Number.isInteger(p) || p < 0) return [`the precision of "${d.name}" is ${JSON.stringify(p)}, not a whole number of 0 or more`];
  if (d.kind !== "int" && d.kind !== "real") return [`the precision of "${d.name}" is for a numeric dimension, but the dimension is a ${d.kind}`];
  return [];
}

/** This function rounds a number to `places` decimal places: `Math.round(v * 10 ** places) / 10 ** places`. */
const roundTo = (v: number, places: number): number => Math.round(v * 10 ** places) / 10 ** places;

/** This function tells if a value is the default of a dimension. With `precision`, it compares the two numbers after it rounds them. */
function isDefault(d: CorpusDimension, value: ParamValue | undefined): boolean {
  const def = paramValue(d, d.default);
  if (d.precision === undefined || typeof value !== "number" || typeof def !== "number") return value === def;
  return roundTo(value, d.precision) === roundTo(def, d.precision);
}

/** This function tells if a log scale of a range starts at 0. Then the scale is the log of `1 + x - min`. */
const fromZero = (d: SpaceParam): boolean => d.scale === "log" && (d.min ?? 0) <= 0;

/**
 * This function gives the value at the fraction `t` of the range of a numeric dimension, on its scale. A slider of a site uses it.
 * A log scale with a `min` of 0 or less is the log of `1 + x - min`. An `int` dimension gives a whole number.
 */
export function dimensionAt(dim: SpaceParam, t: number): number {
  const v = paramAt(dim, t);
  return dim.kind === "int" ? Math.round(v) : (paramValue(dim, v) as number);
}

/** This function gives the fraction of the range of a numeric dimension at a value, on its scale. It is the inverse of `dimensionAt`. */
export function dimensionUnit(dim: SpaceParam, value: number): number {
  return paramUnit(dim, value);
}

/** This function gives the range of the supported values of a numeric dimension: its own `min` and `max` in place of the ends of `supported`. */
function supportedSpan(dim: CorpusDimension): { readonly min: number | undefined; readonly max: number | undefined } {
  const s = dim.supported;
  const range = s === undefined || isSupportedList(s) ? {} : s;
  return { min: range.min ?? dim.min, max: range.max ?? dim.max };
}

/**
 * This function gives the values of a sweep of a dimension. `levels` of the dimension come first. Then an `enum` gives its values, and a `bool` gives `false` and `true`.
 * With `steps`, a numeric dimension gives `steps` points from `min` to `max` on its scale. Else it gives its default.
 * With `supported`, an `enum` and a `bool` give only the supported values, and the points of a numeric dimension stay in the supported range.
 */
export function levelsOf(dim: CorpusDimension, steps?: number): ParamValue[] {
  if (dim.levels !== undefined) return [...dim.levels];
  if (dim.kind === "enum" || dim.kind === "bool") return paramLevels(dim, 1).filter((v) => inSupported(dim, paramValue(dim, v)));
  if (steps === undefined) return paramLevels(dim, 1);
  if (dim.supported !== undefined) {
    const { supported: _supported, ...rest } = dim;
    const span = supportedSpan(dim);
    return levelsOf({ ...rest, ...(span.min === undefined ? {} : { min: span.min }), ...(span.max === undefined ? {} : { max: span.max }) }, steps);
  }
  if (!fromZero(dim)) return paramLevels(dim, steps);
  if (!Number.isInteger(steps) || steps < 1) throw new RangeError(`The steps of a sweep are a whole number of 1 or more, not ${steps}.`);
  if (steps === 1) return [paramValue(dim, dim.default)];
  return [...new Set(Array.from({ length: steps }, (_, j) => dimensionAt(dim, j / (steps - 1))))];
}

/** This function gives the problems of the dimensions of a family: a repeated name, a bad default, level, `supported`, `invalidates` or `when`. A `when` with no supported value is bad. */
function dimensionProblems(dims: readonly CorpusDimension[]): string[] {
  const out: string[] = [];
  const names = dims.map((d) => d.name);
  dims.forEach((d, i) => {
    if (names.indexOf(d.name) !== i) out.push(`the dimension "${d.name}" is in the list two times`);
    out.push(...ownProblems(d));
    if (d.when === undefined) return;
    const j = names.indexOf(d.when.param);
    if (j < 0 || j >= i) out.push(`the when of "${d.name}" names "${d.when.param}", which is not an earlier dimension`);
    else if (d.when.in.length === 0) out.push(`the when of "${d.name}" has no values`);
    else {
      const on = dims[j]!;
      const bad = d.when.in.filter((v) => paramProblem(on, v) !== undefined);
      for (const _ of bad) out.push(`the when of "${d.name}" has a value that "${d.when.param}" does not have`);
      if (bad.length === 0 && ownProblems(on).length === 0 && !d.when.in.some((v) => dimensionSupports(on, v))) {
        out.push(`the when of "${d.name}" has no supported value of "${d.when.param}", so the dimension is never active`);
      }
    }
  });
  return out;
}

/**
 * This function gives the full dimension values of an input. A missing dimension gets its default. An inactive dimension of `when` also gets its default.
 * Thus a default that the caller gives, a missing value and an inactive value give the same values. A real number gets its stable form.
 *
 * The function throws a `RangeError` for an unknown dimension or a bad value, also for a bad value of an inactive dimension.
 * It also throws a `RangeError` for a value outside `supported`, with the text "not supported by" and `by`.
 */
export function resolveDimensions(
  dimensions: readonly CorpusDimension[],
  dims: Readonly<Record<string, ParamValue>> = {},
  where: string = "The family",
  by: string = "the family",
): DimensionValues {
  const known = new Set(dimensions.map((d) => d.name));
  for (const key of Object.keys(dims)) if (!known.has(key)) throw new RangeError(`${where} has no dimension "${key}".`);
  const active: Record<string, ParamValue> = {};
  const out: Record<string, ParamValue> = {};
  for (const d of dimensions) {
    const given = Object.hasOwn(dims, d.name) ? dims[d.name] : undefined;
    if (given !== undefined) {
      const bad = paramProblem(d, given);
      if (bad !== undefined) throw new RangeError(`${where}: the dimension "${d.name}" is bad: ${bad}.`);
      if (!inSupported(d, paramValue(d, given))) {
        throw new RangeError(`${where}: the value ${JSON.stringify(given)} of the dimension "${d.name}" is not supported by ${by}. The supported values are ${supportedText(d)}.`);
      }
    }
    const on = paramActive(d, active);
    const value = paramValue(d, on && given !== undefined ? given : d.default);
    if (on) active[d.name] = value;
    out[d.name] = value;
  }
  return out;
}

/** This function gives the values of the active dimensions only. */
function activeValues(dimensions: readonly CorpusDimension[], full: DimensionValues): Record<string, ParamValue> {
  const active: Record<string, ParamValue> = {};
  for (const d of dimensions) if (paramActive(d, active)) active[d.name] = full[d.name]!;
  return active;
}

/** This function gives the active values of each cell of a sweep, in the order of the dimensions. The last dimension changes first. */
function* sweepOf(dimensions: readonly CorpusDimension[], levels: readonly (readonly ParamValue[] | undefined)[], i = 0, values: Record<string, ParamValue> = {}): Generator<Record<string, ParamValue>> {
  if (i === dimensions.length) {
    yield { ...values };
    return;
  }
  const d = dimensions[i]!;
  const lv = levels[i];
  if (lv === undefined || !paramActive(d, values)) {
    yield* sweepOf(dimensions, levels, i + 1, paramActive(d, values) ? { ...values, [d.name]: paramValue(d, d.default) } : values);
    return;
  }
  for (const v of lv) yield* sweepOf(dimensions, levels, i + 1, { ...values, [d.name]: paramValue(d, v) });
}

/** This function counts the cells of a sweep with no list of the cells. A dimension that a later `when` reads splits the count. */
function countOf(dimensions: readonly CorpusDimension[], levels: readonly (readonly ParamValue[] | undefined)[], i = 0, values: Record<string, ParamValue> = {}): number {
  if (i === dimensions.length) return 1;
  const d = dimensions[i]!;
  if (!paramActive(d, values)) return countOf(dimensions, levels, i + 1, values);
  const lv = levels[i] ?? [d.default];
  const readLater = dimensions.slice(i + 1).some((q) => q.when?.param === d.name);
  if (!readLater) return lv.length * countOf(dimensions, levels, i + 1, values);
  let sum = 0;
  for (const v of lv) sum += countOf(dimensions, levels, i + 1, { ...values, [d.name]: paramValue(d, v) });
  return sum;
}

/** This function gives the levels of each dimension of a sweep. A dimension outside the sweep has `undefined`, so it keeps its default. */
function sweepLevels(dimensions: readonly CorpusDimension[], options: CellsOptions, where: string, by: string): (readonly ParamValue[] | undefined)[] {
  const names = new Set(dimensions.map((d) => d.name));
  for (const name of [...(options.sweep ?? []), ...Object.keys(options.levels ?? {})]) if (!names.has(name)) throw new RangeError(`${where} has no dimension "${name}".`);
  return dimensions.map((d) => {
    if (options.sweep !== undefined && !options.sweep.includes(d.name)) return undefined;
    const lv = options.levels !== undefined && Object.hasOwn(options.levels, d.name) ? options.levels[d.name]! : levelsOf(d);
    for (const v of lv) {
      const bad = paramProblem(d, v);
      if (bad !== undefined) throw new RangeError(`${where}: a level of "${d.name}" is bad: ${bad}.`);
      if (!inSupported(d, paramValue(d, v))) throw new RangeError(`${where}: the level ${JSON.stringify(v)} of "${d.name}" is not supported by ${by}.`);
    }
    return lv;
  });
}

/**
 * This function gives the output fields that the values make wrong: the `invalidates` of each dimension with a value other than its default, sorted.
 * A dimension with `precision` compares the rounded value with the rounded default.
 */
function invalidFields(dimensions: readonly CorpusDimension[], full: DimensionValues): string[] {
  const out = new Set<string>();
  for (const d of dimensions) {
    if (d.invalidates === undefined || d.invalidates.length === 0) continue;
    if (!isDefault(d, full[d.name])) for (const f of d.invalidates) out.add(f);
  }
  return [...out].sort(byCode);
}

/** This function compares two strings by their UTF-16 code units. */
const byCode = (x: string, y: string): number => (x < y ? -1 : x > y ? 1 : 0);

/**
 * This function removes the fields of `fields` from an output, and adds their names to its field `invalidated`, sorted.
 * Only a field of the output counts. The `hash` of text gets the value of `hash` again. An output with none of the fields is the same object.
 */
function dropFields<O>(output: O, fields: readonly string[], hash: (output: O) => string, where: string): O {
  if (fields.length === 0) return output;
  if (output === null || typeof output !== "object" || Array.isArray(output)) throw new RangeError(`${where} invalidates the fields ${fields.join(", ")}, but its output is not an object.`);
  const o = output as Record<string, unknown>;
  const dropped = fields.filter((f) => Object.hasOwn(o, f));
  if (dropped.length === 0) return output;
  const before = o[INVALIDATED_FIELD];
  const prior = Array.isArray(before) ? before.filter((f): f is string => typeof f === "string") : [];
  const body: Record<string, unknown> = {};
  for (const key of Object.keys(o)) if (key !== "hash" && key !== INVALIDATED_FIELD && !dropped.includes(key)) body[key] = o[key];
  body[INVALIDATED_FIELD] = [...new Set([...prior, ...dropped])].sort(byCode);
  if (typeof o["hash"] !== "string") return (Object.hasOwn(o, "hash") ? { ...body, hash: o["hash"] } : body) as O;
  return { ...body, hash: hash(body as O) } as O;
}

/** This function gives the values that make a dimension active: the first supported value of its `when`, and the values that make that dimension active. */
function activation(dimensions: readonly CorpusDimension[], dim: CorpusDimension): Record<string, ParamValue> {
  const out: Record<string, ParamValue> = {};
  let d: CorpusDimension | undefined = dim;
  while (d?.when !== undefined) {
    const { param, in: values } = d.when;
    const on: CorpusDimension = dimensions.find((q) => q.name === param)!;
    // `register` refuses a `when` with no supported value.
    out[param] = values.find((v) => dimensionSupports(on, v))!;
    d = on;
  }
  return out;
}

/** This function throws a `RangeError` when a seed is not a whole number of 0 or more. */
function checkSeed(seed: number): void {
  if (!Number.isSafeInteger(seed) || seed < 0) throw new RangeError(`The seed is a whole number of 0 or more, not ${seed}.`);
}

/** This function gives a new registry with the families of the list. Each engine gives the list of its families. An import registers nothing. */
export function createFamilyRegistry<O = LayoutInput>(families: Iterable<CorpusFamily<O>> = []): FamilyRegistry<O> {
  const list: CorpusFamily<O>[] = [];
  const label = (f: CorpusFamily<O>): string => `The family "${f.name}" version ${f.version}`;
  const find = (name: string, version?: number): CorpusFamily<O> => {
    const named = list.filter((f) => f.name === name);
    if (named.length === 0) throw new RangeError(`The registry has no family "${name}".`);
    if (version === undefined) return named[0]!;
    const found = named.find((f) => f.version === version);
    if (found === undefined) throw new RangeError(`The family "${name}" has the versions ${named.map((f) => f.version).join(", ")}, not ${version}.`);
    return found;
  };
  /** This function removes the `kind` of a cell of `cellOf` when it is the `familyKind` of `f`. It throws a `RangeError` for another kind. */
  const ownDims = (f: CorpusFamily<O>, dims: Readonly<Record<string, ParamValue>> | undefined): Readonly<Record<string, ParamValue>> | undefined => {
    if (dims === undefined || !Object.hasOwn(dims, "kind")) return dims;
    const kind = familyKind(f.name, f.version);
    if (dims["kind"] !== kind) throw new RangeError(`${label(f)} has the kind "${kind}", not the kind ${JSON.stringify(dims["kind"])} of the cell.`);
    const { kind: _kind, ...rest } = dims;
    return rest;
  };
  /** This function gives the full dimension values of an input of `f`. A message names the family as `familyKind` gives it. */
  const resolveIn = (f: CorpusFamily<O>, dims: Readonly<Record<string, ParamValue>> | undefined): DimensionValues =>
    resolveDimensions(f.dimensions, dims, label(f), familyKind(f.name, f.version));
  const streamOf = (f: CorpusFamily<O>, seed: number, full: DimensionValues): { readonly rng: RngFactory; readonly random: () => number } => {
    const rng = f.rng ?? DEFAULT_RNG;
    return { rng, random: rng(f.rngSeed === undefined ? seed : f.rngSeed(seed, full)) };
  };
  const registry: FamilyRegistry<O> = {
    register(family) {
      if (!Number.isInteger(family.version) || family.version < 1) throw new RangeError(`${label(family)} has a version that is not a whole number of 1 or more.`);
      if (list.some((f) => f.name === family.name && f.version === family.version)) throw new RangeError(`${label(family)} is in the registry already.`);
      const problems = dimensionProblems(family.dimensions);
      const names = family.dimensions.map((d) => d.name);
      if (names.includes("kind")) problems.push('the dimension name "kind" is reserved: the cell of `cellOf` has the `familyKind` of the family in `kind`');
      for (const key of family.familyBy ?? []) {
        const d = family.dimensions.find((q) => q.name === key);
        if (d === undefined) problems.push(`the familyBy dimension "${key}" is not a dimension of the family`);
        else if (d.when !== undefined) problems.push(`the familyBy dimension "${key}" has a when, so a cell without it has no family key`);
      }
      if (problems.length > 0) throw new RangeError(`${label(family)} is not good: ${problems.join("; ")}.`);
      list.push(family);
      return registry;
    },
    family: find,
    families: () => [...list],
    resolve(name, dims, version) {
      const f = find(name, version);
      return resolveIn(f, ownDims(f, dims));
    },
    generate(name, seed, dims, options = {}) {
      checkSeed(seed);
      const f = find(name, options.version);
      const full = resolveIn(f, ownDims(f, dims));
      const context: GenerateContext = { ...streamOf(f, seed, full), ...(options.set === undefined ? {} : { set: options.set }) };
      const output = f.generate(seed, full, context);
      const hash = (f.hash ?? documentHash) as (o: O) => string;
      return dropFields(output, invalidFields(f.dimensions, full), hash, label(f));
    },
    cellOf(name, dims, version) {
      const f = find(name, version);
      return { kind: familyKind(f.name, f.version), ...activeValues(f.dimensions, resolveIn(f, ownDims(f, dims))) };
    },
    *cells(name, options = {}) {
      const f = find(name, options.version);
      for (const values of sweepOf(f.dimensions, sweepLevels(f.dimensions, options, label(f), familyKind(f.name, f.version)))) yield resolveIn(f, values);
    },
    cellCount(name, options = {}) {
      const f = find(name, options.version);
      return countOf(f.dimensions, sweepLevels(f.dimensions, options, label(f), familyKind(f.name, f.version)));
    },
    boundaryCells(name, version) {
      const f = find(name, version);
      const base = resolveIn(f, {});
      const out: DimensionValues[] = [base];
      const seen = new Set([JSON.stringify(base)]);
      for (const d of f.dimensions) {
        if (d.kind !== "int" && d.kind !== "real") continue;
        const span = supportedSpan(d);
        for (const end of [span.min, span.max]) {
          if (end === undefined) continue;
          const cell = resolveIn(f, { ...activation(f.dimensions, d), [d.name]: end });
          const key = JSON.stringify(cell);
          if (!seen.has(key)) {
            seen.add(key);
            out.push(cell);
          }
        }
      }
      return out;
    },
    rngOf(name, version) {
      const f = find(name, version);
      return (seed, dims) => {
        checkSeed(seed);
        return streamOf(f, seed, resolveIn(f, ownDims(f, dims))).random;
      };
    },
    familyBy() {
      const out: Record<string, readonly string[]> = {};
      for (const f of list) out[familyKind(f.name, f.version)] = [...(f.familyBy ?? [])];
      return out;
    },
  };
  for (const f of families) registry.register(f);
  return registry;
}

/** A step of a composed family: a pure function that changes an input after its base family, as `edgeStep` does. */
export interface CorpusStep {
  /** The name of the step. */
  readonly name: string;
  /** The version of the step. A change of the result of the step raises it. */
  readonly version: number;
  /** The engine that owns the definition of the step. */
  readonly owner: string;
  /** The meaning of the step, in words. */
  readonly meaning: string;
  /** The dimensions of the step. Their names are not names of the dimensions of the base family. */
  readonly dimensions: readonly CorpusDimension[];
  /** The text of the rule that gives the random numbers of the step from the seed. */
  readonly seeding: string;
  /** The state of the step across the engines. */
  readonly crossEngine: CrossEngine;
  /** This function gives the part of the family of the input that tells the values of the step. Without it, the family does not change. */
  readonly familyPart?: (dims: DimensionValues) => string;
  /** This function gives the changed input. It removes the old `hash` of the input. */
  apply(input: LayoutInput, seed: number, dims: DimensionValues): LayoutInput;
}

/** The options of `composeFamily`. */
export interface ComposeOptions {
  /** The default is the name of the base family and the names of the steps, with `+` between them. */
  readonly name?: string;
  /** The default is the owner of the base family. */
  readonly owner?: string;
  readonly meaning?: string;
  /** The hash of the composed input. The default is `documentHash` of `hash.ts`. The composed family also gives it to the registry in `hash`. */
  readonly hash?: (input: LayoutInput) => string;
}

/** This function gives the values of a list of dimensions from the full values. */
const pick = (dims: readonly CorpusDimension[], full: DimensionValues): DimensionValues => Object.fromEntries(dims.map((d) => [d.name, full[d.name]!]));

/**
 * This function gives a family that runs the base family and then each step, with the same seed.
 * The family of the input gets the part of each step after a dot. The id becomes `<set>/<family>/s<seed>`, and the input gets the hash of `options.hash`.
 * The function throws a `RangeError` when a step has a dimension with the name of an earlier dimension.
 */
export function composeFamily(base: CorpusFamily<LayoutInput>, steps: readonly CorpusStep[], options: ComposeOptions = {}): CorpusFamily<LayoutInput> {
  const dimensions = [...base.dimensions, ...steps.flatMap((s) => s.dimensions)];
  const seen = new Set<string>();
  for (const d of dimensions) {
    if (seen.has(d.name)) throw new RangeError(`composeFamily: the dimension "${d.name}" is in the base family or in an earlier step already.`);
    seen.add(d.name);
  }
  const hash = options.hash ?? documentHash;
  const libm = base.crossEngine === "libm-dependent" || steps.some((s) => s.crossEngine === "libm-dependent");
  return Object.freeze({
    name: options.name ?? [base.name, ...steps.map((s) => s.name)].join("+"),
    version: base.version,
    owner: options.owner ?? base.owner,
    meaning: options.meaning ?? `${base.meaning} Then the steps ${steps.map((s) => s.name).join(", ")}.`,
    dimensions,
    seeding: [base.seeding, ...steps.map((s) => `${s.name}: ${s.seeding}`)].join(" "),
    crossEngine: libm ? "libm-dependent" : "exact",
    ...(base.rng === undefined ? {} : { rng: base.rng }),
    ...(base.rngSeed === undefined ? {} : { rngSeed: (seed: number, full: DimensionValues) => base.rngSeed!(seed, pick(base.dimensions, full)) }),
    ...(base.familyBy === undefined ? {} : { familyBy: base.familyBy }),
    ...(base.sizes === undefined ? {} : { sizes: base.sizes }),
    ...(options.hash === undefined ? {} : { hash: options.hash }),
    generate(seed: number, full: DimensionValues, context: GenerateContext): LayoutInput {
      let input = base.generate(seed, pick(base.dimensions, full), context);
      const parts: string[] = [];
      for (const step of steps) {
        const values = pick(step.dimensions, full);
        input = step.apply(input, seed, values);
        if (step.familyPart !== undefined) parts.push(step.familyPart(values));
      }
      const family = [input.family ?? base.name, ...parts].join(".");
      const set = input.set ?? context.set;
      const id = `${set === undefined ? "" : `${set}/`}${family}/s${seed}`;
      const stepped: LayoutInput = { ...input, id, family };
      return { ...stepped, hash: hash(stepped) };
    },
  });
}

/** The dimensions of `EDGES_STEP`: the parameters of `edgeStep`, from the shared table. */
const EDGE_DIMENSIONS: readonly CorpusDimension[] = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ ["edgeDensity", "edgeShape", "groups", "ports", "hubBy"].map((n) => CORPUS_DIMENSIONS[n]!));

/** This function gives the parameters of `edgeStep` from the values of the dimensions. It throws a `RangeError` for a missing or a bad value. */
function edgeParams(d: DimensionValues): EdgeStepParams {
  const text = (name: string): string => {
    const dim = EDGE_DIMENSIONS.find((q) => q.name === name)!;
    const value = Object.hasOwn(d, name) ? d[name] : undefined;
    const bad = value === undefined ? "the value is missing" : paramProblem(dim, value);
    if (bad !== undefined || typeof value !== "string") throw new RangeError(`EDGES_STEP: the dimension "${name}" is bad: ${bad ?? "it is not text"}.`);
    return value;
  };
  return {
    edgeDensity: text("edgeDensity") as EdgeStepParams["edgeDensity"],
    edgeShape: text("edgeShape") as EdgeStepParams["edgeShape"],
    groups: text("groups") as NonNullable<EdgeStepParams["groups"]>,
    ports: text("ports") as NonNullable<EdgeStepParams["ports"]>,
    hubBy: text("hubBy") as NonNullable<EdgeStepParams["hubBy"]>,
  };
}

/**
 * The step `edges` of `edgeStep` (version 1), as a corpus step. Its family part is `e-<edgeDensity>.<edgeShape>.<groups>.<ports>`.
 * The value `random` of `hubBy` adds the part `.hub-random`.
 */
export const EDGES_STEP: CorpusStep = /* @__PURE__ */ Object.freeze({
  name: "edges",
  version: 1,
  owner: "layout-contract",
  meaning: "The edges, the groups and the ports of an input, from its topology alone.",
  dimensions: EDGE_DIMENSIONS,
  seeding: "stepRandom(seed, step) for the steps edges and ports.",
  crossEngine: "libm-dependent",
  familyPart: (d: DimensionValues) => `e-${d["edgeDensity"]}.${d["edgeShape"]}.${d["groups"]}.${d["ports"]}${d["hubBy"] === "random" ? ".hub-random" : ""}`,
  apply: (input: LayoutInput, seed: number, d: DimensionValues) => edgeStep(input, edgeParams(d), seed),
});

/** The dimension of `EDGE_KEY_STEP`, from the shared table. */
const EDGE_KEY_DIMENSIONS: readonly CorpusDimension[] = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ ["edgeKey"].map((n) => CORPUS_DIMENSIONS[n]!));

/** This function gives the value of `edgeKey`. It throws a `RangeError` for a missing or a bad value. */
function edgeKeyOf(d: DimensionValues): EdgeKey {
  const value = Object.hasOwn(d, "edgeKey") ? d["edgeKey"] : undefined;
  const bad = value === undefined ? "the value is missing" : paramProblem(EDGE_KEY_DIMENSIONS[0]!, value);
  if (bad !== undefined) throw new RangeError(`EDGE_KEY_STEP: the dimension "edgeKey" is bad: ${bad}.`);
  return value as EdgeKey;
}

/**
 * The step `edge-key` of `edgeKeyStep` (version 1), as a corpus step. It comes directly after `EDGES_STEP`. Its family part is `key-<edgeKey>`.
 */
export const EDGE_KEY_STEP: CorpusStep = /* @__PURE__ */ Object.freeze({
  name: "edge-key",
  version: EDGE_KEY_STEP_VERSION,
  owner: "layout-contract",
  meaning: "The key of each edge: absent, with no meaning, or with the meaning of a cluster of boxes.",
  dimensions: EDGE_KEY_DIMENSIONS,
  seeding: "stepRandom(seed, step) for the value random. The value cluster reads the stream edges again, as edgeStep does.",
  crossEngine: "exact",
  familyPart: (d: DimensionValues) => `key-${d["edgeKey"]}`,
  apply: (input: LayoutInput, seed: number, d: DimensionValues) => edgeKeyStep(input, { edgeKey: edgeKeyOf(d) }, seed),
});

/** This function gives the statement of a size that a family draws as a uniform whole number from `min` to `max`. */
const uniformSize = (of: SizeDraw["of"], min: number, max: number): SizeDraw => Object.freeze({ of, min, max, distribution: UNIFORM_DRAW });

/** The set of `CIRCLE_SCATTERED` when the caller gives no set. */
const CIRCLE_SET = "circle-v1";

/**
 * The shared family `circle-scattered`, version 1: circle items of random whole radii in a fixed container, with no obstacles and no edges.
 *
 * - The dimension `containerShape` takes `rect` or `circle`. One seed gives the same radii in the 2 containers, so a pair joins on the seed.
 * - The circles fill approximately half of the container, and the container is at least as large as the largest circle.
 * - The stream `items` gives each radius, from 8 to 40. The stream `container` gives the width of a rectangle over its side, from 0.80 to 1.25.
 * - The family has no margin and no gap. Each value comes from whole numbers and `Math.sqrt`, which each engine rounds correctly, so the family is `exact`.
 */
export const CIRCLE_SCATTERED: CorpusFamily<LayoutInput> = /* @__PURE__ */ Object.freeze({
  name: "circle-scattered",
  version: 1,
  owner: "layout-contract",
  meaning: "Circle items of random radii in a fixed rectangle or circle container, which they fill approximately half.",
  dimensions: /* @__PURE__ */ Object.freeze([/* @__PURE__ */ sharedDimension("count", { default: 40 }), /* @__PURE__ */ sharedDimension("containerShape", { supported: ["rect", "circle"] })]),
  seeding: "stepRandom(seed, items) gives the radius of each item. stepRandom(seed, container) gives the width over the side of a rectangle, in hundredths.",
  crossEngine: "exact",
  sizes: /* @__PURE__ */ Object.freeze([/* @__PURE__ */ uniformSize("radius", 8, 40)]),
  generate(seed: number, dims: DimensionValues, context: GenerateContext): LayoutInput {
    const count = dims["count"];
    if (typeof count !== "number" || !Number.isInteger(count) || count < 0) throw new RangeError(`circle-scattered: the count is a whole number of 0 or more, not ${String(count)}.`);
    const containerShape = dims["containerShape"];
    if (containerShape !== "rect" && containerShape !== "circle") throw new RangeError(`circle-scattered: the container shape is rect or circle, not ${String(containerShape)}.`);
    const set = context.set ?? CIRCLE_SET;
    let r = stepRandom(seed, "items");
    const radii = Array.from({ length: count }, () => randomInt(r, 8, 40));
    const largest = radii.reduce((m, v) => Math.max(m, v), 1);
    const squares = radii.reduce((sum, v) => sum + v * v, 0);
    let container: LayoutInput["container"];
    if (containerShape === "circle") {
      const big = Math.max(largest, Math.ceil(Math.sqrt(2 * squares)));
      container = { w: 2 * big, h: 2 * big, fixed: "size", shape: { kind: "circle", cx: big, cy: big, r: big } };
    } else {
      // The circles have the area PI * squares. A rectangle of 6.3 * squares holds them at approximately half, and 6.3 keeps PI out of the input.
      const area = Math.ceil((63 * squares) / 10);
      r = stepRandom(seed, "container");
      const w = Math.max(2 * largest, Math.ceil((Math.sqrt(area) * randomInt(r, 80, 125)) / 100));
      container = { w, h: Math.max(2 * largest, Math.ceil(area / w)), fixed: "size" };
    }
    const body: LayoutInput = {
      schema: "layout-input/1",
      id: `${set}/circle-scattered/${containerShape}/s${seed}`,
      set,
      family: "circle-scattered",
      seed,
      source: "made-up",
      generator: { name: "circle-scattered", version: 1, params: { count, containerShape }, seed },
      container,
      boxes: radii.map((v, i) => ({ id: `c${i}`, w: 2 * v, h: 2 * v, shape: { kind: "circle", cx: v, cy: v, r: v } })),
      edges: [],
    };
    return { ...body, hash: documentHash(body) };
  },
});

/** The set of `RECT_SCATTERED` when the caller gives no set. */
const XCHECK_SET = "xcheck-v1";

/**
 * The shared family `rect-scattered`, version 1: a fixed rectangle container, rectangle obstacles at random places and boxes without positions.
 * It is the one copy of the generator of `docs/FORMAT.md` of `packing`. Its input is the input of `packing`, byte for byte.
 * The steps `container`, `obstacles` and `boxes` each have a stream of `stepRandom`. Each value is a whole number, so the family is `exact`.
 */
export const RECT_SCATTERED: CorpusFamily<LayoutInput> = /* @__PURE__ */ Object.freeze({
  name: "rect-scattered",
  version: 1,
  owner: "layout-contract",
  meaning: "Rectangle obstacles at random places in a fixed rectangle container, and boxes of random sizes.",
  dimensions: /* @__PURE__ */ Object.freeze([/* @__PURE__ */ sharedDimension("count", { default: 40 })]),
  seeding: "stepRandom(seed, container) gives w and h. stepRandom(seed, obstacles) gives n, then ow, oh, x and y of each obstacle. stepRandom(seed, boxes) gives bw and bh of each box.",
  crossEngine: "exact",
  sizes: /* @__PURE__ */ Object.freeze([/* @__PURE__ */ uniformSize("width", 20, 120), /* @__PURE__ */ uniformSize("height", 20, 80)]),
  generate(seed: number, dims: DimensionValues, context: GenerateContext): LayoutInput {
    const count = dims["count"];
    if (typeof count !== "number" || !Number.isInteger(count) || count < 0) throw new RangeError(`rect-scattered: the count is a whole number of 0 or more, not ${String(count)}.`);
    const set = context.set ?? XCHECK_SET;
    let r = stepRandom(seed, "container");
    const w = randomInt(r, 600, 1000);
    const h = randomInt(r, 400, 800);
    r = stepRandom(seed, "obstacles");
    const n = randomInt(r, 3, 8);
    const obstacles: Obstacle[] = [];
    for (let i = 0; i < n; i++) {
      const ow = randomInt(r, 40, 160);
      const oh = randomInt(r, 40, 160);
      const x = randomInt(r, 0, w - ow);
      const y = randomInt(r, 0, h - oh);
      obstacles.push({ id: `o${i}`, region: { kind: "rect", x, y, w: ow, h: oh } });
    }
    r = stepRandom(seed, "boxes");
    const boxes = Array.from({ length: count }, (_, i) => {
      const bw = randomInt(r, 20, 120);
      const bh = randomInt(r, 20, 80);
      return { id: `b${i}`, w: bw, h: bh };
    });
    const body: LayoutInput = {
      schema: "layout-input/1",
      id: `${set}/rect-scattered/s${seed}`,
      set,
      family: "rect-scattered",
      seed,
      source: "made-up",
      generator: { name: "rect-scattered", version: 1, params: { count }, seed },
      container: { w, h, fixed: "size" },
      obstacles,
      boxes,
      edges: [],
    };
    return { ...body, hash: documentHash(body) };
  },
});
