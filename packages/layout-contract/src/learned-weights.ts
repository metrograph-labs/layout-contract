// The result of `learnWeights` as data, and the tier of an objective from it (`docs/OBJECTIVE.md`, "Weights from choices").
// The fit is in the entry `/preference`. A page that shows stored weights needs only this module.
import type { ObjectiveTerm, ObjectiveTier } from "./objective.ts";

/** The learned weight of one term. */
export interface LearnedWeight {
  /** The term of the objective. */
  readonly term: ObjectiveTerm;
  /** The weight. The weights of all the terms have the sum 1. */
  readonly weight: number;
  /** The log-strength of the term in the Bradley-Terry fit, and its standard error. */
  readonly strength: number;
  /** The standard error of `strength`. */
  readonly se: number;
  /** The two ends of the 95% interval of the weight, with the other weights fixed. A term with no comparison has the interval of the prior. */
  readonly low: number;
  /** The upper end of the 95% interval of the weight. */
  readonly high: number;
  /** The count of the choices that set this term against another term. */
  readonly told: number;
}

/** The result of `learnWeights`. */
export interface LearnedWeights {
  /** The weights, in the order of the terms of the caller. */
  readonly weights: readonly LearnedWeight[];
  /** The count of the choices that set two terms against each other. Only these choices change the weights. */
  readonly used: number;
  /** The count of the choices where all the terms with a difference favor the picked layout. */
  readonly agreed: number;
  /** The count of the choices where all the terms with a difference favor the other layout. No weights of these terms can explain such a choice. */
  readonly against: number;
  /** The count of the choices with no difference in the terms, and of the ties where all the terms favor one layout. Many of them tell that a term is absent. */
  readonly silent: number;
}

/** This function gives the tier of the learned weights. An objective can put other tiers before it, for example the count of the boxes that do not fit. */
export function learnedTier(learned: LearnedWeights): ObjectiveTier {
  return { terms: learned.weights.map((w) => ({ ...w.term, weight: w.weight })) };
}
