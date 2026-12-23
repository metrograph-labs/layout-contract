// The breaks of `no-pass-through` of a record. The file has no engine import, so a page reads a record without the engines.
import type { LayoutRecord } from "@mark1russell7/layout-contract";

/** The measure of the routes that go through a box that is not one of their ends. The router engine counts it. */
export const THROUGH = "route.through";

/**
 * The version of the rule of `THROUGH`.
 *
 * - Version 1 counts each box by its bounding box.
 * - Version 2 counts a box with a shape by its true shape, with `segmentThroughShape` of the contract. `highways` counts by this version since 0.15.1.
 *
 * Each circle record of the joint bench has version 2. The rule `route.no-pass-through` stays on the bounding box.
 */
export const THROUGH_RULE = 2;

/** The breaks of `no-pass-through` of a record: the count of the faults, and the count by the bounding boxes on an input with a circle. */
export interface PassThrough {
  /** The routes through a box. On an input with a circle, the count reads the true shape. It is `undefined` on a circle record with no `THROUGH`. */
  readonly faults: number | undefined;
  /** The count of the rule by the bounding boxes, only on an input with a circle. It is an upper bound, and no gate and no comparison reads it. */
  readonly byBox?: number;
}

/** This function gives the breaks of `no-pass-through` of a record (`PassThrough`). Each reader of these breaks uses it, so no reader takes a count by the box for a fault. */
export function passThroughOf(record: Pick<LayoutRecord, "hard" | "measures" | "shapes">): PassThrough {
  const byBox = record.hard["route.no-pass-through"] ?? 0;
  return record.shapes?.includes("circle") === true ? { faults: record.measures[THROUGH], byBox } : { faults: byBox };
}
