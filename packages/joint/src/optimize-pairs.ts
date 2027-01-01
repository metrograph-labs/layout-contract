// The optimizer pairs of the bench (`docs/OPTIMIZER.md`, "The pairs in the bench").
// A named strategy gives the start, the optimizer improves it, and a router draws the result.
import { LANE_PACKS, LANE_PREFIX, LANE_ROUTERS, LANE_SEPARATOR, laneParts } from "./lanes.ts";

/** The variant of each optimizer pair. It starts with `LANE_PREFIX`, so the analysis reports an optimizer pair against its base pair. */
export const OPTIMIZE_VARIANT: string = `${LANE_PREFIX}optimize`;

/** One optimizer pair: the pack entry of the start and a router. Its id is the pack part of the pair id. */
export interface OptimizeEntry {
  readonly id: string;
  readonly pack: string;
  readonly router: string;
}

/** This function gives the optimizer entries of each pack entry and router, in this order. The defaults are the packs and the routers of the lane pairs. */
export function optimizeEntries(packs: readonly string[] = LANE_PACKS, routers: readonly string[] = LANE_ROUTERS): OptimizeEntry[] {
  return packs.flatMap((pack) => routers.map((router) => ({ id: [OPTIMIZE_VARIANT, pack, router].join(LANE_SEPARATOR), pack, router })));
}

/** This function tells if the pack part of a pair id is an optimizer entry. */
export function isOptimizePack(pack: string): boolean {
  return laneParts(pack)?.variant === OPTIMIZE_VARIANT;
}
