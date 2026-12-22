// The family of the neat objectives: more than one definition of a neat drawing, each one as data (`docs/OBJECTIVE-FAMILIES.md`).
import { type Objective, OBJECTIVE_SCHEMA, type ObjectiveTier } from "./objective.ts";

/** The id of a definition of neat. */
export type NeatId = "neat-ink" | "neat-crossings" | "neat-clearance";

/** The first tier of each definition: a layout that leaves a box outside has fewer lines, but it is not neater. */
const PLACED: ObjectiveTier = { terms: [{ measure: "pack.overflow" }] };

/** The width of the band of the tier that names the definition. In one band, the next tier decides. */
const NEAT_BAND = 0.02;

/** This function gives one definition of neat: the tier of the placed boxes, then the tiers of the definition. */
const neat = (id: NeatId, tiers: readonly ObjectiveTier[]): Objective => ({ schema: OBJECTIVE_SCHEMA, id, tiers: [PLACED, ...tiers] });

/**
 * The definitions of a neat drawing, each as an objective over measures of `packing` and `highways`.
 *
 * - `neat-ink` puts the least drawn line first, then the crossings, then the bends.
 * - `neat-crossings` puts the fewest crossings first, then the drawn line, then the bends.
 * - `neat-clearance` puts the lines clear of the boxes first: no line through a box, few tight lines, then the largest mean clearance.
 *
 * The definitions do not agree. The choices of a person tell which one that person means (`objectiveAgreement`).
 */
export const NEAT_OBJECTIVES: readonly Objective[] = /* @__PURE__ */ Object.freeze([
  /* @__PURE__ */ neat("neat-ink", [{ terms: [{ measure: "route.ink" }], tolerance: NEAT_BAND }, { terms: [{ measure: "route.crossings.pairs" }], tolerance: NEAT_BAND }, { terms: [{ measure: "route.bends" }] }]),
  /* @__PURE__ */ neat("neat-crossings", [{ terms: [{ measure: "route.crossings.pairs" }], tolerance: NEAT_BAND }, { terms: [{ measure: "route.ink" }], tolerance: NEAT_BAND }, { terms: [{ measure: "route.bends" }] }]),
  /* @__PURE__ */ neat("neat-clearance", [{ terms: [{ measure: "route.through" }] }, { terms: [{ measure: "route.clearance.tight" }], tolerance: NEAT_BAND }, { terms: [{ measure: "route.clearance.mean" }], tolerance: NEAT_BAND }, { terms: [{ measure: "route.ink" }] }]),
]);
