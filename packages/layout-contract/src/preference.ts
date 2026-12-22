// The weights of an objective from the choices of a person between two layouts (`docs/OBJECTIVE.md`, "Weights from choices").
// The fit is `bradleyTerry` of `@mark1russell7/rigor-statistics`. The items of the fit are the terms of the objective, not the layouts.
import { bradleyTerry, choosePair, pairInformation, strengthToRating, wilson, type PairComparison } from "@mark1russell7/rigor-statistics";
import type { MeasureEntry } from "./measure-registry.ts";
import { minEffectOf } from "./measures.ts";
import { OBJECTIVE_SCHEMA, objectiveProblems, rankByObjective, type Objective, type ObjectiveCandidate, type ObjectiveTerm, type ObjectiveTier } from "./objective.ts";

/** One choice between two layouts of one input: the better layout, or `tie` for two layouts that are equally good. */
export interface LayoutChoice {
  /** The first layout. */
  readonly a: ObjectiveCandidate;
  /** The second layout. */
  readonly b: ObjectiveCandidate;
  /** The better layout, or `tie`. */
  readonly picked: "a" | "b" | "tie";
}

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

/** The options of `learnWeights`. */
export interface LearnOptions {
  /** The standard deviation of the prior of each log-strength. The default is 1. A smaller value keeps the weights nearer to each other. */
  readonly priorSd?: number;
}

/** The quantile of the normal distribution for a 95% interval. */
const Z95 = 1.959963984540054;

/** This function gives the objective with one tier for each term. Its losses are the losses of the terms, and its faults are the faults of the terms. */
const oneEach = (terms: readonly ObjectiveTerm[]): Objective => ({ schema: OBJECTIVE_SCHEMA, id: "terms", tiers: terms.map((t) => ({ terms: [t] })) });

/** This function gives the registry entry of each term. A fault of a term gives a `RangeError`. */
function entriesOf(name: string, terms: readonly ObjectiveTerm[], registry: readonly MeasureEntry[]): MeasureEntry[] {
  const problems = objectiveProblems(oneEach(terms), registry);
  if (problems.length > 0) throw new RangeError(`${name}: ${problems.join("; ")}`);
  const byId = new Map(registry.map((e) => [e.id, e]));
  return terms.map((t) => byId.get(t.measure)!);
}

/** This function gives the value of a measure, or `undefined` when the layout has none. */
function valueOf(c: ObjectiveCandidate, id: string): number | undefined {
  const v = Object.hasOwn(c.measures, id) ? c.measures[id] : undefined;
  return v === undefined || Number.isNaN(v) ? undefined : v;
}

/**
 * This function gives the side that a term favors: a number below 0 for the first layout, and above 0 for the second layout.
 * A difference below the minimum effect gives 0.
 */
function favorOf(term: ObjectiveTerm, entry: MeasureEntry, a: ObjectiveCandidate, b: ObjectiveCandidate): number {
  const [va, vb] = [valueOf(a, term.measure), valueOf(b, term.measure)];
  if (va === undefined || vb === undefined) return (va === undefined ? 1 : 0) - (vb === undefined ? 1 : 0);
  if (va === vb) return 0;
  const { target } = term;
  const [x, y] = target === undefined ? [va, vb] : [Math.abs(va - target), Math.abs(vb - target)];
  if (Math.abs(x - y) <= minEffectOf(entry, va, vb)) return 0;
  return x < y === (target !== undefined || entry.direction === "lower") ? -1 : 1;
}

/**
 * This function gives the weight of each term from the choices of a person, with its error.
 *
 * - A choice tells about weights only when it sets two terms against each other.
 *   In such a choice, each term on the side of the picked layout wins against each term on the other side.
 * - All the wins of one choice have the total weight 1. Thus a choice with many terms does not count more.
 * - `bradleyTerry` gives the log-strength of each term. The weight of a term is the exponential of its log-strength, divided by the sum over the terms.
 * - A tie counts as half a win of each side.
 *
 * With two terms of equal weight in one choice, the probability of each pick is 0.5. The fit reads the side of a difference and not its size.
 * A fault of a term gives a `RangeError`.
 */
export function learnWeights(choices: readonly LayoutChoice[], terms: readonly ObjectiveTerm[], registry: readonly MeasureEntry[], options: LearnOptions = {}): LearnedWeights {
  const entries = entriesOf("learnWeights", terms, registry);
  const comparisons: PairComparison[] = [];
  const told = terms.map(() => 0);
  let agreed = 0;
  let against = 0;
  let silent = 0;
  let used = 0;
  for (const choice of choices) {
    const favor = terms.map((t, k) => favorOf(t, entries[k]!, choice.a, choice.b));
    const forA = favor.flatMap((f, k) => (f < 0 ? [k] : []));
    const forB = favor.flatMap((f, k) => (f > 0 ? [k] : []));
    if ((forA.length === 0 && forB.length === 0) || (choice.picked === "tie" && (forA.length === 0 || forB.length === 0))) silent += 1;
    else if (forA.length === 0 || forB.length === 0) {
      const favored = forA.length > 0 ? "a" : "b";
      if (choice.picked === favored) agreed += 1;
      else against += 1;
    } else {
      used += 1;
      for (const k of [...forA, ...forB]) told[k]! += 1;
      const weight = 1 / (forA.length * forB.length);
      for (const a of forA) for (const b of forB) comparisons.push({ a, b, outcome: choice.picked, weight });
    }
  }
  const fit = bradleyTerry(terms.length, comparisons, { ties: "half", ...(options.priorSd === undefined ? {} : { priorSd: options.priorSd }) });
  const raw = fit.strengths.map((s) => Math.exp(s));
  const total = raw.reduce((s, v) => s + v, 0);
  const share = (k: number, v: number): number => v / (total - raw[k]! + v);
  const weights = terms.map((term, k) => {
    const strength = fit.strengths[k]!;
    const se = fit.se[k]!;
    return { term, weight: raw[k]! / total, strength, se, low: share(k, Math.exp(strength - Z95 * se)), high: share(k, Math.exp(strength + Z95 * se)), told: told[k]! };
  });
  return { weights, used, agreed, against, silent };
}

/** This function gives the tier of the learned weights. An objective can put other tiers before it, for example the count of the boxes that do not fit. */
export function learnedTier(learned: LearnedWeights): ObjectiveTier {
  return { terms: learned.weights.map((w) => ({ ...w.term, weight: w.weight })) };
}

/** How well an objective agrees with choices. */
export interface ObjectiveAgreement {
  /** The count of the choices where the objective ranks the picked layout first. */
  readonly agree: number;
  /** The count of the choices where the objective ranks the other layout first. */
  readonly disagree: number;
  /** The count of the choices with a tie of the person or of the objective. They do not count in the share. */
  readonly ties: number;
  /** The share of the choices that agree, or `undefined` when each choice is a tie. */
  readonly share: number | undefined;
  /** The 95% Wilson interval of the share. With no choice, it is 0 to 1. */
  readonly low: number;
  /** The upper end of the interval. */
  readonly high: number;
}

/**
 * This function counts the choices that agree with an objective. It compares named objectives: the definition with the highest share is the nearest to the person.
 * The share of learned weights on the choices of their own fit is too high. Use other choices for them.
 */
export function objectiveAgreement(choices: readonly LayoutChoice[], objective: Objective, registry: readonly MeasureEntry[]): ObjectiveAgreement {
  let agree = 0;
  let disagree = 0;
  let ties = 0;
  for (const { a, b, picked } of choices) {
    const [first, second] = rankByObjective([a, b], objective, registry);
    if (picked === "tie" || first!.rank === undefined || first!.rank === second!.rank) ties += 1;
    else if ((first!.index === 0 ? "a" : "b") === picked) agree += 1;
    else disagree += 1;
  }
  const n = agree + disagree;
  if (n === 0) return { agree, disagree, ties, share: undefined, low: 0, high: 1 };
  const { low, high } = wilson(agree, n);
  return { agree, disagree, ties, share: agree / n, low, high };
}

/** The next question to a person: two layouts, and the two terms that the answer compares. */
export interface NextChoice {
  /** The places of the two layouts in the list of the caller. */
  readonly a: number;
  readonly b: number;
  /** The place of the term that favors `a`, and the place of the term that favors `b`. */
  readonly terms: readonly [number, number];
}

/** The options of `nextChoice`. */
export interface NextChoiceOptions {
  /** The seed of the draws. The same inputs and the same seed give the same question. */
  readonly seed: number;
  /** This function tells if the person already compared two layouts. Such a pair is not a question again. */
  readonly asked?: (a: number, b: number) => boolean;
}

/**
 * This function gives the two layouts whose compare tells most about the weights, or `undefined` when no two layouts set two terms against each other.
 *
 * - `choosePair` of `@mark1russell7/rigor-statistics` takes the two terms with the most information: their weights are near and not sure.
 * - The two layouts set these terms against each other. The best pair has the fewest other terms with a difference, then the largest smaller loss difference of the two terms.
 * - A skipped layout and a layout with a hard break above the least count are not in a question.
 *
 * The cost is `n^2` in the layouts for each term.
 */
export function nextChoice(candidates: readonly ObjectiveCandidate[], learned: LearnedWeights, registry: readonly MeasureEntry[], options: NextChoiceOptions): NextChoice | undefined {
  const terms = learned.weights.map((w) => w.term);
  const entries = entriesOf("nextChoice", terms, registry);
  const least = candidates.reduce((m, c) => (c.skipped === undefined ? Math.min(m, c.hard ?? 0) : m), Infinity);
  const live = candidates.flatMap((c, i) => (c.skipped === undefined && (c.hard ?? 0) === least ? [i] : []));
  const losses = new Map(rankByObjective(candidates, oneEach(terms), registry).map((r) => [r.index, r.losses]));
  // The best pair of layouts for each pair of terms. The key is `i * K + j` for the term i that favors the first layout and the term j that favors the second.
  const best = new Map<number, NextChoice & { readonly others: number; readonly gap: number }>();
  const K = terms.length;
  for (const [n, a] of live.entries()) {
    for (const b of live.slice(n + 1)) {
      if (options.asked?.(a, b) === true) continue;
      const favor = terms.map((t, k) => favorOf(t, entries[k]!, candidates[a]!, candidates[b]!));
      const others = favor.filter((f) => f !== 0).length - 2;
      const gapOf = (k: number): number => Math.abs(losses.get(a)![k]! - losses.get(b)![k]!);
      for (let i = 0; i < K; i++) {
        for (let j = 0; j < K; j++) {
          if (!(favor[i]! < 0 && favor[j]! > 0)) continue;
          const gap = Math.min(gapOf(i), gapOf(j));
          const [key, next]: [number, NextChoice] = i < j ? [i * K + j, { a, b, terms: [i, j] }] : [j * K + i, { a: b, b: a, terms: [j, i] }];
          const old = best.get(key);
          if (old === undefined || others < old.others || (others === old.others && gap > old.gap)) best.set(key, { ...next, others, gap });
        }
      }
    }
  }
  const keyOf = (x: string, y: string): number => Math.min(Number(x), Number(y)) * K + Math.max(Number(x), Number(y));
  const items = learned.weights.map((w, k) => ({ id: String(k), rating: strengthToRating(w.strength), se: strengthToRating(w.se) - strengthToRating(0), picks: w.told }));
  const chosen = choosePair(items, { seed: options.seed, information: (x, y) => (best.has(keyOf(x.id, y.id)) ? pairInformation(x, y) : undefined) });
  if (chosen === undefined) return undefined;
  const { a, b, terms: pair } = best.get(keyOf(chosen.a, chosen.b))!;
  return { a, b, terms: pair };
}
