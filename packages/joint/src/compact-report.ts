// The report of the compaction over a corpus (`docs/JOINT-BENCH.md`, "The compaction after the route"): each pair with its ratios. This module does not use Node.
import type { LayoutRecord } from "@mark1russell7/layout-contract";
import { median, quantile } from "@mark1russell7/rigor-statistics";

/** The schema of the report. The site reads it from `packages/site/data/joint-compact.json`. */
export const COMPACT_REPORT_SCHEMA = "joint-compact/1";

/** One pair on one input: its record, the record after the compaction, the count of the boxes, and `true` for a container with a shape. */
export interface CompactRow {
  readonly base: LayoutRecord;
  readonly after: LayoutRecord;
  readonly boxes: number;
  readonly shaped: boolean;
}

/** The ratios of the new value to the old value over the inputs: the median, the middle half and the range. */
export interface RatioSpread {
  readonly least: number;
  readonly low: number;
  readonly median: number;
  readonly high: number;
  readonly most: number;
}

/** The facts of one pair over the inputs that the compaction took. */
export interface CompactPair {
  readonly pair: string;
  readonly inputs: number;
  /** The count of the inputs with a box that moved. */
  readonly moved: number;
  /** The count of the inputs where the new layout broke a hard rule more, so the pair kept its layout. */
  readonly refused: number;
  /** The count of the inputs where the count of the crossings changed. The compaction keeps each crossing, so the value is 0. */
  readonly crossed: number;
  readonly area: RatioSpread;
  readonly length: RatioSpread;
  /** The inputs that have a container with a shape, and the median ratio of their area. */
  readonly shaped?: { readonly inputs: number; readonly moved: number; readonly area: number };
}

/** The report of one run over a corpus. */
export interface CompactReport {
  readonly schema: typeof COMPACT_REPORT_SCHEMA;
  readonly corpus: string;
  /** The largest count of boxes of an input of the run. */
  readonly maxBoxes: number;
  readonly inputs: number;
  /** The count of the layouts that the compaction did not take, for example a layout above its limit of parts. */
  readonly skipped: number;
  readonly pairs: readonly CompactPair[];
}

/** This function rounds a ratio to 4 digits, so that the data file is small. */
const round = (v: number): number => Number(v.toFixed(4));

/** This function gives the spread of a list of ratios. An empty list gives 1 for each value, because nothing changed. */
function spreadOf(ratios: readonly number[]): RatioSpread {
  if (ratios.length === 0) return { least: 1, low: 1, median: 1, high: 1, most: 1 };
  return {
    least: round(Math.min(...ratios)),
    low: round(quantile(ratios, 0.25)),
    median: round(median(ratios)),
    high: round(quantile(ratios, 0.75)),
    most: round(Math.max(...ratios)),
  };
}

/**
 * This function gives the report of a run. It counts each input one time, and it keeps the pairs in the order of the rows.
 *
 * A skipped record has no ratio. A pair without a measure above 0 on an input gives no ratio for that measure.
 */
export function compactReport(corpus: string, rows: readonly CompactRow[]): CompactReport {
  const ratio = (r: CompactRow, name: string): number[] => {
    const before = r.base.measures[name];
    const after = r.after.measures[name];
    return before !== undefined && before > 0 && after !== undefined ? [after / before] : [];
  };
  const moves = (list: readonly CompactRow[]): number => list.filter((r) => r.after.measures["compact.moved"]! > 0).length;
  const taken = rows.filter((r) => r.after.skipped === undefined);
  const pairs = [...Map.groupBy(taken, (r) => r.base.strategy)].map(([pair, list]): CompactPair => {
    const shaped = list.filter((r) => r.shaped);
    return {
      pair,
      inputs: list.length,
      moved: moves(list),
      refused: list.filter((r) => r.after.measures["compact.refused"] === 1).length,
      crossed: list.filter((r) => r.after.measures["route.crossings.pairs"] !== r.base.measures["route.crossings.pairs"]).length,
      area: spreadOf(list.flatMap((r) => ratio(r, "pack.area"))),
      length: spreadOf(list.flatMap((r) => ratio(r, "joint.route.length"))),
      ...(shaped.length === 0 ? {} : { shaped: { inputs: shaped.length, moved: moves(shaped), area: spreadOf(shaped.flatMap((r) => ratio(r, "pack.area"))).median } }),
    };
  });
  return {
    schema: COMPACT_REPORT_SCHEMA,
    corpus,
    maxBoxes: rows.reduce((most, r) => Math.max(most, r.boxes), 0),
    inputs: new Set(rows.map((r) => r.base.input)).size,
    skipped: rows.length - taken.length,
    pairs,
  };
}
