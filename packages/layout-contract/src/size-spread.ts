// The distribution axis of the sizes and the aspects of a corpus (`docs/CORPUS.md`). The old uniform families keep their bytes: this step comes after them.
import { random, sampler, type DistributionSpec, type Random } from "@mark1russell7/rigor-generators";
import { ownerDimension, type CorpusStep, type DimensionValues } from "./families.ts";
import type { LayoutBox, LayoutContainer, LayoutGenerator, LayoutInput } from "./input.ts";

/** The version of `sizeSpreadStep`. A change of its output gives a new version. */
export const SIZE_SPREAD_STEP_VERSION = 1;

/** The value of `sizeSpread` and `aspectSpread` that keeps the sizes or the aspects of the family. */
export const NO_SPREAD = "none";

/** The largest side of a box as a share of the same side of its container, when the container has that side. */
export const MAX_SIDE_SHARE = 0.6;

/** The largest aspect of a box of `sizeSpreadStep`. The least aspect is its inverse. */
export const MAX_ASPECT = 16;

/**
 * The named distributions of the area of a box. Each number of a draw is the relative area of one box.
 * A parameter with a range changes for each input, so one name covers a part of its family.
 */
export const SIZE_SPREADS: Readonly<Record<string, DistributionSpec>> = /* @__PURE__ */ Object.freeze({
  "lognormal-narrow": { family: "lognormal", mu: 0, sigma: [0.3, 0.6] },
  "lognormal-wide": { family: "lognormal", mu: 0, sigma: [1, 1.5] },
  "pareto-heavy": { family: "pareto", scale: 1, shape: [1.1, 2] },
  "zipf-ranks": { family: "zipf", n: 40, exponent: [0.8, 1.3] },
  "beta-bowl": { family: "beta", a: [0.4, 0.7], b: [0.4, 0.7] },
  "two-modes": {
    family: "mixture",
    parts: [
      { weight: 4, part: { family: "lognormal", mu: 0, sigma: 0.3 } },
      { weight: 1, part: { family: "lognormal", mu: 2.5, sigma: 0.3 } },
    ],
  },
} satisfies Record<string, DistributionSpec>);

/** The named distributions of the aspect of a box: its width over its height. A value of 1 is a square. */
export const ASPECT_SPREADS: Readonly<Record<string, DistributionSpec>> = /* @__PURE__ */ Object.freeze({
  "near-square": { family: "lognormal", mu: 0, sigma: [0.1, 0.3] },
  "lognormal-wide": { family: "lognormal", mu: 0, sigma: [0.6, 1] },
  "pareto-labels": { family: "pareto", scale: 1, shape: [1, 2] },
  "labels-and-columns": {
    family: "mixture",
    parts: [
      { weight: 3, part: { family: "lognormal", mu: 1.4, sigma: 0.3 } },
      { weight: 1, part: { family: "lognormal", mu: -0.9, sigma: 0.3 } },
    ],
  },
} satisfies Record<string, DistributionSpec>);

/** The parameters of `sizeSpreadStep`. */
export interface SizeSpreadParams {
  /** A name of `SIZE_SPREADS`, or `NO_SPREAD`. */
  readonly sizeSpread: string;
  /** A name of `ASPECT_SPREADS`, or `NO_SPREAD`. */
  readonly aspectSpread: string;
}

/** The draws of `spreadBoxes`: the distribution and the random numbers of the areas, and of the aspects. */
export interface BoxDraws {
  readonly area?: { readonly spec: DistributionSpec; readonly random: Random };
  readonly aspect?: { readonly spec: DistributionSpec; readonly random: Random };
}

/** This function gives the largest factor for the sides `w` and `h`, so that they stay in the limit of the container. */
function sideLimit(w: number, h: number, container: LayoutContainer | undefined): number {
  const width = container?.w === undefined ? Number.POSITIVE_INFINITY : (MAX_SIDE_SHARE * container.w) / w;
  const height = container?.h === undefined ? Number.POSITIVE_INFINITY : (MAX_SIDE_SHARE * container.h) / h;
  return Math.min(width, height);
}

/**
 * This function gives the boxes of an input with a new area and a new aspect for each box. It draws one number for each box, in the order of the boxes.
 *
 * - The total area stays the same when no side reaches `MAX_SIDE_SHARE`. A side has a whole length of 1 or more.
 * - Without `aspect`, each box keeps its aspect. An aspect stays between `1 / MAX_ASPECT` and `MAX_ASPECT`.
 * - A box with the shape `circle` stays a circle: it gets the area, and no aspect.
 * - The function throws a `RangeError` for a box with another shape, because the shape does not follow the size.
 */
export function spreadBoxes(input: Pick<LayoutInput, "boxes" | "container">, draws: BoxDraws): LayoutBox[] {
  const nextArea = draws.area === undefined ? undefined : sampler(draws.area.spec, draws.area.random);
  const nextAspect = draws.aspect === undefined ? undefined : sampler(draws.aspect.spec, draws.aspect.random);
  const areas = nextArea === undefined ? undefined : input.boxes.map(() => nextArea());
  const drawn = (areas ?? []).reduce((a, b) => a + b, 0);
  const total = input.boxes.reduce((a, b) => a + b.w * b.h, 0);
  return input.boxes.map((box, i): LayoutBox => {
    const circle = box.shape?.kind === "circle";
    if (box.shape !== undefined && !circle) throw new RangeError(`spreadBoxes: the box "${box.id}" has the shape ${box.shape.kind}. Only a rectangle or a circle can get a new size.`);
    const drawnAspect = nextAspect?.();
    const root = drawnAspect === undefined || circle ? undefined : Math.sqrt(Math.min(MAX_ASPECT, Math.max(1 / MAX_ASPECT, drawnAspect)));
    const w0 = root === undefined ? box.w : root;
    const h0 = root === undefined ? box.h : 1 / root;
    const area = areas === undefined ? box.w * box.h : ((areas[i] ?? 0) / drawn) * total;
    const factor = Math.min(Math.sqrt(area / (w0 * h0)), sideLimit(w0, h0, input.container));
    const w = Math.max(1, Math.round(w0 * factor));
    const h = Math.max(1, Math.round(h0 * factor));
    return circle ? { ...box, w, h: w, shape: { kind: "circle", cx: w / 2, cy: w / 2, r: w / 2 } } : { ...box, w, h };
  });
}

/** This function gives the spec of a name of a table, or `undefined` for `NO_SPREAD`. It throws a `RangeError` for another name. */
function specOf(table: Readonly<Record<string, DistributionSpec>>, name: string, param: string): DistributionSpec | undefined {
  if (name === NO_SPREAD) return undefined;
  if (!Object.hasOwn(table, name)) throw new RangeError(`sizeSpreadStep: the ${param} is ${[NO_SPREAD, ...Object.keys(table)].join(", ")}, not "${name}".`);
  return table[name];
}

/**
 * This function gives the input with the sizes and the aspects of two named distributions. The areas and the aspects have different streams.
 * Two values of `NO_SPREAD` give the same input with no stamp. Else the function appends its stamp to `steps`, and removes the old `hash`.
 * The step goes before the step `edges`, because the hubs of `edges` are the largest boxes.
 */
export function sizeSpreadStep(input: LayoutInput, params: SizeSpreadParams, seed: number = input.seed ?? 0): LayoutInput {
  const area = specOf(SIZE_SPREADS, params.sizeSpread, "sizeSpread");
  const aspect = specOf(ASPECT_SPREADS, params.aspectSpread, "aspectSpread");
  if (area === undefined && aspect === undefined) return input;
  const boxes = spreadBoxes(input, {
    ...(area === undefined ? {} : { area: { spec: area, random: random(`size-spread/area/${params.sizeSpread}/${seed}`) } }),
    ...(aspect === undefined ? {} : { aspect: { spec: aspect, random: random(`size-spread/aspect/${params.aspectSpread}/${seed}`) } }),
  });
  const stamp: LayoutGenerator = { name: "size-spread", version: SIZE_SPREAD_STEP_VERSION, params: { sizeSpread: params.sizeSpread, aspectSpread: params.aspectSpread }, seed };
  const { hash: _old, ...rest } = input;
  return { ...rest, boxes, steps: [...(input.steps ?? []), stamp] };
}

/** This function gives an `enum` dimension whose values are the names of a table of distributions, after `NO_SPREAD`. */
const spreadDimension = (name: string, table: Readonly<Record<string, DistributionSpec>>, meaning: string): ReturnType<typeof ownerDimension> =>
  ownerDimension(name, { kind: "enum", values: Object.freeze([NO_SPREAD, ...Object.keys(table)]), default: NO_SPREAD, meaning, engines: Object.freeze(["packing", "highways", "joint"]), distributions: table });

/**
 * The step `size-spread` of `sizeSpreadStep` (version 1), as a corpus step. It gives each family the distribution axis of the sizes and the aspects.
 * Its family part is `sz-<sizeSpread>.asp-<aspectSpread>`. It comes before `EDGES_STEP`.
 */
export const SIZE_SPREAD_STEP: CorpusStep = /* @__PURE__ */ Object.freeze({
  name: "size-spread",
  version: SIZE_SPREAD_STEP_VERSION,
  owner: "layout-contract",
  meaning: "A new area and a new aspect for each box, from two named distributions of rigor-generators.",
  dimensions: /* @__PURE__ */ Object.freeze([
    /* @__PURE__ */ spreadDimension("sizeSpread", SIZE_SPREADS, "The distribution of the areas of the boxes, or `none` for the sizes of the family."),
    /* @__PURE__ */ spreadDimension("aspectSpread", ASPECT_SPREADS, "The distribution of the aspects of the boxes, or `none` for the aspects of the family."),
  ]),
  seeding: "random of rigor-generators from the text size-spread/area/<sizeSpread>/<seed>, and size-spread/aspect/<aspectSpread>/<seed>.",
  crossEngine: "libm-dependent",
  familyPart: (d: DimensionValues) => `sz-${String(d["sizeSpread"])}.asp-${String(d["aspectSpread"])}`,
  apply: (input: LayoutInput, seed: number, d: DimensionValues) => sizeSpreadStep(input, { sizeSpread: String(d["sizeSpread"]), aspectSpread: String(d["aspectSpread"]) }, seed),
});
