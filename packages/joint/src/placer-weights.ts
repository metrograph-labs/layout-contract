// The weights of the energy terms of a placer, learned from real routes (`docs/CO-OPTIMIZATION.md`, "The learned weights").
// Two ways give them. `fitRouteProxy` fits the cost of the routes of many placements. `searchPlacerObjective` changes the weights and scores each objective by the routes of the layouts that it gives.
// It does not use Node, so the site can use it in a Web Worker.
import type { LayoutInput, PackOutput, StrategyConfig, StrategySpace } from "@mark1russell7/layout-contract";
import { deriveSeed, random } from "@mark1russell7/rigor-generators";
import { mean, ridgeSolve, sd, spearman } from "@mark1russell7/rigor-statistics";
import { evolve } from "@mark1russell7/strategy-search";
import { ALIGN_TERM, DEMAND_TERM, PORTS_TERM, WIRE_TERM } from "./co-terms.ts";
import { CROSSINGS_TERM, energyProblem, type EnergyTerm, OVERLAP_TERM, placesOf, STRESS_TERM, type WeightedTerm } from "./energy.ts";
import { type LayoutFacts } from "./compact-run.ts";

/** The schema of the file of the learned weights. */
export const PLACER_SCHEMA = "joint-placer-weights/1";

/** The terms that can get a weight. Each one is cheap to read, and none of them needs a router. */
export const PLACER_TERMS: readonly EnergyTerm[] = Object.freeze([WIRE_TERM, PORTS_TERM, ALIGN_TERM, CROSSINGS_TERM, DEMAND_TERM, STRESS_TERM]);

/** The weight of each term by its id. A term without a weight does not count. */
export type PlacerWeights = Readonly<Record<string, number>>;

/** The weights that did not see the families of one fold, and the weights from all the families. */
export interface PlacerModel {
  readonly folds: readonly { readonly families: readonly string[]; readonly weights: PlacerWeights }[];
  readonly all: PlacerWeights;
}

/** The weight of a crossing of two routes in the cost of a placement, in length units. It is the weight of `crossings` in the energy of the arm `wire`. */
export const CROSSING_COST = 0.5;

/** This function gives the cost of the routes of a layout, for each edge. The cost is the mean route length in length units, plus the crossings with their weight. */
export function routeCost(input: LayoutInput, facts: Pick<LayoutFacts, "measures">): number {
  const { unit, links } = energyProblem(input, { w: 1, h: 1 });
  return (facts.measures["joint.route.length"] ?? 0) / unit + (links.length === 0 ? 0 : (CROSSING_COST * (facts.measures["route.crossings.pairs"] ?? 0)) / links.length);
}

/** This function gives the value of each term of `PLACER_TERMS` for a placed input. */
export function placerFeatures(placed: LayoutInput, size: PackOutput["size"]): number[] {
  const problem = energyProblem(placed, size);
  const places = placesOf(problem);
  return PLACER_TERMS.map((t) => t.prepare(problem)(places));
}

/** This function gives the energy of some weights: the terms with a weight above 0, and the overlap. */
export function placerEnergy(weights: PlacerWeights): WeightedTerm[] {
  const unknown = Object.keys(weights).filter((id) => !PLACER_TERMS.some((t) => t.id === id));
  if (unknown.length > 0) throw new RangeError(`The weights have terms that the placer does not know: ${unknown.join(", ")}.`);
  return [...PLACER_TERMS.flatMap((term) => ((weights[term.id] ?? 0) > 0 ? [{ term, weight: weights[term.id]! }] : [])), { term: OVERLAP_TERM, weight: 10 }];
}

/** This function gives the weights for an input. A family of the training gets the weights that did not see it, and a new family gets the weights from all the families. */
export function weightsFor(model: PlacerModel, family: string): PlacerWeights {
  return model.folds.find((f) => f.families.includes(family))?.weights ?? model.all;
}

/** This function puts the families into folds. The seed gives the order, so the list order has no effect. */
export function familyFolds(families: readonly string[], folds: number, seed = 1): string[][] {
  const unique = [...new Set(families)].sort();
  if (!(Number.isInteger(folds) && folds >= 2 && folds <= unique.length)) throw new RangeError(`The count of the folds is an integer from 2 to the ${unique.length} families, not ${folds}.`);
  const order = random(deriveSeed(seed, "placer folds")).shuffle(unique);
  return Array.from({ length: folds }, (_, f) => order.filter((_id, i) => i % folds === f).sort());
}

/** One placement of the training: its input, the values of the terms, and the cost of its routes. */
export interface PlacerSample {
  readonly input: string;
  readonly family: string;
  readonly features: readonly number[];
  readonly cost: number;
}

/** The held-out quality of a model of the route cost. The placer compares layouts of one input, so each value reads the differences inside an input. */
export interface ProxyQuality {
  /** The share of the variance of the cost inside the inputs that the model explains. */
  readonly r2: number;
  /** The mean over the inputs of the rank correlation between the model and the cost. */
  readonly rank: number;
}

/** The result of `fitRouteProxy`. */
export interface RouteProxy {
  readonly model: PlacerModel;
  readonly lambda: number;
  readonly samples: number;
  readonly inputs: number;
  /** The held-out quality of the proxy, and of the term `wire` alone with a fitted weight. */
  readonly heldOut: ProxyQuality;
  readonly wireAlone: ProxyQuality;
}

/** The candidates of the ridge penalty, as a share of the count of the samples. */
export const PROXY_LAMBDAS: readonly number[] = Object.freeze([0.0001, 0.001, 0.01, 0.1, 1]);

interface Centered {
  readonly input: string;
  readonly family: string;
  readonly x: readonly number[];
  readonly y: number;
}

/** This function takes the mean of its input from each value. The cost of an input has its own level, and the placer does not need it. */
function centered(samples: readonly PlacerSample[]): Centered[] {
  return [...Map.groupBy(samples, (s) => s.input).values()].flatMap((group) => {
    const means = PLACER_TERMS.map((_, t) => mean(group.map((s) => s.features[t]!)));
    const level = mean(group.map((s) => s.cost));
    return group.map((s) => ({ input: s.input, family: s.family, x: s.features.map((v, t) => v - means[t]!), y: s.cost - level }));
  });
}

/**
 * This function gives the ridge fit of the rows over some terms. A term with a negative weight goes out, and the fit runs again.
 * An energy with a negative weight pays the optimizer for a bad value, so no weight is below 0.
 */
function fitWeights(rows: readonly Centered[], lambda: number, terms: readonly number[]): number[] {
  const scale = PLACER_TERMS.map((_, t) => sd(rows.map((r) => r.x[t]!)));
  let kept = terms.filter((t) => scale[t]! > 0);
  while (kept.length > 0) {
    const k = kept.length;
    const gram = new Float64Array(k * k);
    const moment = new Float64Array(k);
    for (const r of rows)
      for (let a = 0; a < k; a++) {
        const xa = r.x[kept[a]!]! / scale[kept[a]!]!;
        moment[a]! += xa * r.y;
        for (let b = 0; b <= a; b++) gram[a * k + b]! += (xa * r.x[kept[b]!]!) / scale[kept[b]!]!;
      }
    const beta = ridgeSolve(gram, moment, lambda * rows.length);
    const least = beta.indexOf(Math.min(...beta));
    if (beta[least]! >= 0) {
      const out = PLACER_TERMS.map(() => 0);
      kept.forEach((t, i) => (out[t] = beta[i]! / scale[t]!));
      return out;
    }
    kept = kept.filter((_, i) => i !== least);
  }
  return PLACER_TERMS.map(() => 0);
}

const predictionOf = (weights: readonly number[], x: readonly number[]): number => weights.reduce((s, w, t) => s + w * x[t]!, 0);

/** This function gives the quality of the predictions of centered rows. An input with one placement, or with equal costs, has no rank. */
function qualityOf(rows: readonly Centered[], predicted: readonly number[]): ProxyQuality {
  const total = rows.reduce((s, r) => s + r.y ** 2, 0);
  const error = rows.reduce((s, r, i) => s + (r.y - predicted[i]!) ** 2, 0);
  const groups = Map.groupBy(rows.map((r, i) => ({ ...r, p: predicted[i]! })), (r) => r.input);
  const ranks = [...groups.values()].flatMap((g) => {
    const rank = g.length < 3 ? Number.NaN : spearman(g.map((r) => r.p), g.map((r) => r.y));
    return Number.isFinite(rank) ? [rank] : [];
  });
  return { r2: total === 0 ? 0 : 1 - error / total, rank: ranks.length === 0 ? 0 : mean(ranks) };
}

const namedWeights = (weights: readonly number[]): PlacerWeights => Object.fromEntries(PLACER_TERMS.map((t, i) => [t.id, Number(weights[i]!.toPrecision(6))]));

/**
 * This function fits the route cost of a placement as a weighted sum of the terms. So the proxy is an energy, and the optimizer reads only the parts of the moved boxes.
 *
 * - The fit reads the differences inside each input, by a ridge regression with weights of 0 or more.
 * - Each fold leaves out some families. The held-out quality comes from the folds, with the penalty that has the smallest held-out error.
 */
export function fitRouteProxy(samples: readonly PlacerSample[], options: { readonly folds?: number; readonly seed?: number; readonly lambdas?: readonly number[] } = {}): RouteProxy {
  const rows = centered(samples);
  const folds = familyFolds(rows.map((r) => r.family), options.folds ?? 5, options.seed);
  const terms = PLACER_TERMS.map((_, t) => t);
  const heldOut = (lambda: number, of: readonly number[]): { weights: number[][]; predicted: number[] } => {
    const weights = folds.map((out) => fitWeights(rows.filter((r) => !out.includes(r.family)), lambda, of));
    return { weights, predicted: rows.map((r) => predictionOf(weights[folds.findIndex((f) => f.includes(r.family))]!, r.x)) };
  };
  const tries = (options.lambdas ?? PROXY_LAMBDAS).map((lambda) => {
    const out = heldOut(lambda, terms);
    return { lambda, ...out, quality: qualityOf(rows, out.predicted) };
  });
  const best = tries.reduce((a, b) => (b.quality.r2 > a.quality.r2 ? b : a));
  return {
    model: { folds: folds.map((families, f) => ({ families, weights: namedWeights(best.weights[f]!) })), all: namedWeights(fitWeights(rows, best.lambda, terms)) },
    lambda: best.lambda,
    samples: rows.length,
    inputs: new Set(rows.map((r) => r.input)).size,
    heldOut: best.quality,
    wireAlone: qualityOf(rows, heldOut(0, [PLACER_TERMS.indexOf(WIRE_TERM)]).predicted),
  };
}

/** The weights that the search can give to a term. */
export const OBJECTIVE_WEIGHTS: readonly number[] = Object.freeze([0, 0.1, 0.3, 1, 3]);

/** The space of the objectives: one weight for each term. */
export const OBJECTIVE_SPACE: StrategySpace = Object.freeze({
  schema: "strategy-space/1",
  engine: "placer-objective",
  version: "1",
  stages: [{ name: "energy", options: [{ id: "terms", params: PLACER_TERMS.map((t) => ({ name: t.id, kind: "enum" as const, values: OBJECTIVE_WEIGHTS, default: t.id === "wire" ? 1 : 0 })) }] }],
});

/** The score of an objective on one input: the natural logarithm of the route cost of its layout over the route cost of the start. Below 0 is better. */
export type ObjectiveScore = (weights: PlacerWeights, input: LayoutInput) => number;

/** The result of the search on one fold. */
export interface ObjectiveFold {
  readonly families: readonly string[];
  readonly weights: PlacerWeights;
  /** The mean score of the families of the training. */
  readonly trained: number;
  /** The score of each family that the search did not see, by family. */
  readonly heldOut: Readonly<Record<string, number>>;
}

/** This function gives the mean score of each family. */
function familyScores(inputs: readonly LayoutInput[], weights: PlacerWeights, score: ObjectiveScore): Map<string, number> {
  return new Map([...Map.groupBy(inputs, (i) => i.family ?? i.id)].map(([family, group]) => [family, mean(group.map((i) => score(weights, i)))]));
}

/**
 * This function searches the weights of a readable objective on some inputs. The score of an objective is the mean over the families of `score`.
 *
 * - The search is `evolve` of `strategy-search`, with two goals: a low score and few terms.
 * - The result is the objective with the fewest terms whose score is within one standard error of the best score. The error is the error of the paired difference over the families.
 * - Then the search takes out one term at a time, while the score stays within that error. So each term of the result has an effect that the inputs show.
 * - An objective without a term does not count.
 */
export function searchPlacerObjective(inputs: readonly LayoutInput[], score: ObjectiveScore, options: { readonly evaluations?: number; readonly seed?: number } = {}): { readonly weights: PlacerWeights; readonly score: number } {
  if (inputs.length === 0) throw new RangeError("The search of the objective needs one input or more.");
  const rows: { readonly weights: PlacerWeights; readonly terms: number; readonly score: number; readonly families: ReadonlyMap<string, number> }[] = [];
  const scored = (weights: PlacerWeights): (typeof rows)[number] => {
    const families = familyScores(inputs, weights, score);
    const row = { weights, terms: Object.values(weights).filter((w) => w > 0).length, score: mean([...families.values()]), families };
    rows.push(row);
    return row;
  };
  evolve(OBJECTIVE_SPACE, {
    objectives: [{ name: "score", goal: "min" }, { name: "terms", goal: "min" }],
    evaluations: options.evaluations ?? 40,
    population: 10,
    seed: options.seed ?? 1,
    evaluate: (config: StrategyConfig) => {
      const params = config.stages["energy"]!.params ?? {};
      const weights = Object.fromEntries(PLACER_TERMS.map((t) => [t.id, Number(params[t.id] ?? 0)]));
      if (Object.values(weights).every((w) => w === 0)) return { breaks: ["empty"], values: {} };
      const row = scored(weights);
      return { breaks: [], values: { score: row.score, terms: row.terms } };
    },
  });
  if (rows.length === 0) throw new RangeError("The search of the objective evaluated no objective with a term.");
  const best = rows.reduce((a, b) => (b.score < a.score ? b : a));
  const near = (r: (typeof rows)[number]): boolean => {
    const gaps = [...r.families].map(([family, value]) => value - best.families.get(family)!);
    return mean(gaps) <= (gaps.length < 2 ? 0 : sd(gaps) / Math.sqrt(gaps.length));
  };
  let pick = rows.filter(near).reduce((a, b) => (b.terms < a.terms || (b.terms === a.terms && b.score < a.score) ? b : a));
  while (pick.terms > 1) {
    const { weights } = pick;
    const fewer = PLACER_TERMS.filter((t) => weights[t.id]! > 0).map((t) => scored({ ...weights, [t.id]: 0 })).filter(near);
    if (fewer.length === 0) break;
    pick = fewer.reduce((a, b) => (b.score < a.score ? b : a));
  }
  return { weights: pick.weights, score: pick.score };
}

/** This function searches one objective for each fold of the families and scores it on the families of the fold. The last search reads all the families. */
export function crossSearch(inputs: readonly LayoutInput[], score: ObjectiveScore, options: { readonly evaluations?: number; readonly seed?: number; readonly folds?: number } = {}): { readonly model: PlacerModel; readonly folds: readonly ObjectiveFold[] } {
  const familyOf = (i: LayoutInput): string => i.family ?? i.id;
  const seen = new Map<string, number>();
  const once: ObjectiveScore = (weights, input) => {
    const key = `${input.id}\n${PLACER_TERMS.map((t) => weights[t.id] ?? 0).join(" ")}`;
    const old = seen.get(key);
    if (old !== undefined) return old;
    const value = score(weights, input);
    seen.set(key, value);
    return value;
  };
  const folds = familyFolds(inputs.map(familyOf), options.folds ?? 5, options.seed).map((families): ObjectiveFold => {
    const { weights, score: trained } = searchPlacerObjective(inputs.filter((i) => !families.includes(familyOf(i))), once, options);
    return { families, weights, trained, heldOut: Object.fromEntries(familyScores(inputs.filter((i) => families.includes(familyOf(i))), weights, once)) };
  });
  return { model: { folds: folds.map(({ families, weights }) => ({ families, weights })), all: searchPlacerObjective(inputs, once, options).weights }, folds };
}
