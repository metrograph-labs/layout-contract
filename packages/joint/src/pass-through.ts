// The breaks of `no-pass-through` of a record. The file has no engine import, so a page reads a record without the engines.
import type { LayoutRecord } from "@mark1russell7/layout-contract";

/**
 * The measure of the routes that go through the true shape of a box. Only a record of an input with a circle has it.
 * On such an input, `route.through` and the rule `route.no-pass-through` of the router count by the bounding box. Their counts are upper bounds, not faults.
 */
export const THROUGH_SHAPE = "route.through.shape";

/** The breaks of `no-pass-through` of a record: the count of the faults, and the count by the bounding boxes on an input with a circle. */
export interface PassThrough {
  /** The routes through a box. On an input with a circle, the count reads the true shape. It is `undefined` on a circle record with no `THROUGH_SHAPE`. */
  readonly faults: number | undefined;
  /** The count of the router by the bounding boxes, only on an input with a circle. It is an upper bound, and no gate and no comparison reads it. */
  readonly byBox?: number;
}

/** This function gives the breaks of `no-pass-through` of a record (`PassThrough`). Each reader of these breaks uses it, so no reader takes a count by the box for a fault. */
export function passThroughOf(record: Pick<LayoutRecord, "hard" | "measures" | "shapes">): PassThrough {
  const byBox = record.hard["route.no-pass-through"] ?? 0;
  return record.shapes?.includes("circle") === true ? { faults: record.measures[THROUGH_SHAPE], byBox } : { faults: byBox };
}
