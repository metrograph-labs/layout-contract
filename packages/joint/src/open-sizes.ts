// The step `open-sizes` of the joint corpora `joint-v3` and `joint-v4` (`docs/CORPUS.md`). The closed list of 6 size names of `rect-grid` stays.
// This step gives the corpus the named points of `SIZE_SPREADS` of the contract. The draw of the sizes is `spreadBoxes` of the contract.
import { MAX_SIDE_SHARE, SIZE_SPREADS, spreadBoxes, type LayoutGenerator, type LayoutInput } from "@mark1russell7/layout-contract";
import { DIAGRAM_BOX_AREA, GIT_BLOB_BYTES, random, recordedSpec, type RecordedTable, type DistributionSpec } from "@mark1russell7/rigor-generators";

export { MAX_SIDE_SHARE };

/** The version of `openSizesStep`. A change of its output gives a new version. */
export const OPEN_SIZES_STEP_VERSION = 1;

/** The value of the dimension `openSize` for an input that keeps the sizes of its generator. */
export const NO_OPEN_SIZE = "none";

/** The named points of the open families: the table `SIZE_SPREADS` of the contract. The names of `joint-v3` are frozen, so a new name of that table needs a new corpus. */
export const OPEN_SIZES: Readonly<Record<string, DistributionSpec>> = SIZE_SPREADS;

/** The names of `OPEN_SIZES`, in their order. */
export const OPEN_SIZE_NAMES: readonly string[] = Object.freeze(Object.keys(OPEN_SIZES));

/**
 * The named points of the recorded tables of `@mark1russell7/rigor-generators`. Each number of a table is the relative area of one box.
 * These points are values of `joint-v4`. They are not values of `joint-v3`, so that corpus stays frozen.
 * The site offers them as size choices. A label tells that they have no bench result, until a run of `joint-v4` lands.
 */
export const RECORDED_SIZE_TABLES: Readonly<Record<string, RecordedTable>> = Object.freeze({
  "recorded-diagram-boxes": DIAGRAM_BOX_AREA,
  "recorded-git-blobs": GIT_BLOB_BYTES,
});

/** The names of `RECORDED_SIZE_TABLES`, in their order. */
export const RECORDED_SIZE_NAMES: readonly string[] = Object.freeze(Object.keys(RECORDED_SIZE_TABLES));

/** The parameters of `openSizesStep`. */
export interface OpenSizesParams {
  /** A name of `OPEN_SIZES` or `RECORDED_SIZE_TABLES`, or `NO_OPEN_SIZE`. */
  readonly point: string;
}

/**
 * This function gives the input with a new area for each box, from one sampler of the point.
 * Each box keeps its aspect, and the total area stays the same when no side reaches `MAX_SIDE_SHARE`. A side has a length of 1 or more.
 * The value `NO_OPEN_SIZE` gives the same input with no stamp. The function throws a `RangeError` for another name.
 * The step goes before the step `edges`, because the hubs of `edges` are the largest boxes.
 */
export function openSizesStep(input: LayoutInput, params: OpenSizesParams, seed: number = input.seed ?? 0): LayoutInput {
  if (params.point === NO_OPEN_SIZE) return input;
  const table = Object.hasOwn(RECORDED_SIZE_TABLES, params.point) ? RECORDED_SIZE_TABLES[params.point] : undefined;
  const spec = table !== undefined ? recordedSpec(table) : Object.hasOwn(OPEN_SIZES, params.point) ? OPEN_SIZES[params.point] : undefined;
  if (spec === undefined) throw new RangeError(`openSizesStep: the point is ${[NO_OPEN_SIZE, ...OPEN_SIZE_NAMES, ...RECORDED_SIZE_NAMES].join(", ")}, not "${params.point}".`);
  const boxes = spreadBoxes(input, { area: { spec, random: random(`open-sizes/${params.point}/${seed}`) } });
  const stamp: LayoutGenerator = { name: "open-sizes", version: OPEN_SIZES_STEP_VERSION, params: { point: params.point }, seed };
  const { hash: _old, ...rest } = input;
  return { ...rest, boxes, steps: [...(input.steps ?? []), stamp] };
}
