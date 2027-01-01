// The measures that a page or a study adds to the record of a pair. Since `highways` 0.23.2, a bench record holds the two clearance measures with the same values. It does not hold the others.
import { inputGraph, measureQuality } from "@mark1russell7/highways";
import { drawingOf } from "@mark1russell7/layout-contract";
import { highlightMeasures, structureMeasures } from "@mark1russell7/layout-contract/drawing-measures";
import type { PairRun } from "./runner.ts";

/** The measures of `highways` that `readerMeasures` adds to a record. */
export const READER_ROUTE_MEASURES: readonly string[] = Object.freeze(["route.ink", "route.bends", "route.clearance.mean", "route.clearance.tight"]);

/**
 * This function gives the added measures of one pair from its packed boxes and its routes. A pair with no routes gives none.
 * The measures of `READER_ROUTE_MEASURES` come from `measureQuality` of `highways`, so a page and the engine have one definition.
 * The measures of the structure come from the contract: of the full view, and of a pressed node (`highlightMeasures`).
 */
export function readerMeasures(run: Pick<PairRun, "packed" | "result">): Record<string, number> {
  if (run.packed === undefined || run.result === undefined) return {};
  const drawing = drawingOf(run.packed.input, run.result.routes);
  const quality = measureQuality(inputGraph(run.packed.input as unknown as Parameters<typeof inputGraph>[0]), run.result);
  return { "route.ink": quality.ink, "route.bends": quality.bends, "route.clearance.mean": quality.clearance, "route.clearance.tight": quality.tight, ...structureMeasures(drawing), ...highlightMeasures(drawing) };
}
