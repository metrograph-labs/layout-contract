// The cost factor of a wrapper that packs many times (`docs/WRAPPERS.md`). The plan of a night uses it for a sampled wrapper, because the cost factors have only the named entries.
import type { StrategyConfig } from "@mark1russell7/layout-contract";
import { median } from "@mark1russell7/rigor-statistics";
import { CONFIG_COST, type ConfigCost } from "./config-cost.ts";

/** The stage of the wrappers in `packSpace`. */
export const WRAPPER_STAGE = "combine";

/** The local searches over the item order of `packing` 0.21. The strategy `walk` runs each of them, so their trace has its name. */
export const WALK_LOOPS: readonly string[] = Object.freeze(["climb", "threshold", "record", "late", "grasp", "reactive-grasp", "ils", "vns"]);

/** The wrappers that pack their member many times. Their param `iterations` is the largest count of the packs. */
export const PACK_LOOPS: readonly string[] = Object.freeze(["restarts", "ruin-recreate", "anneal", "genetic", "tabu", ...WALK_LOOPS]);

/** The largest count of the packs of a wrapper that enters the sweep. It is the count of the named configs of the bench, for example `tabu-maxrects-bl-k16`. */
export const WRAPPER_PACKS = 16;

/** The largest count of the steps of `overlap-min` in the sweep. A step moves one box, so it costs much less than a pack. */
export const WRAPPER_STEPS = 1024;

/**
 * This function gives the cost factor of a pair with a sampled wrapper: `1 + share * (packs - 1)`.
 * The share is the time of one more pack in the time of a pair. It is the median over the named entries with 16 packs of the cost factors.
 * A config with no pack loop has the factor 1.
 */
export function wrapperFactor(config: StrategyConfig | undefined, model: ConfigCost = CONFIG_COST): number {
  const choice = config?.stages[WRAPPER_STAGE];
  const iterations = choice?.params?.["iterations"];
  if (choice == null || !PACK_LOOPS.includes(choice.option) || typeof iterations !== "number") return 1;
  const shares = Object.entries(model.pack).flatMap(([id, factor]) => (id.endsWith(`-k${WRAPPER_PACKS}`) ? [(factor - 1) / (WRAPPER_PACKS - 1)] : []));
  return shares.length === 0 ? 1 : 1 + Math.max(0, median(shares)) * (iterations - 1);
}
