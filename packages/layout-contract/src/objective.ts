// The objective spec: a choice of what a good layout is, as data, and the one evaluator that ranks layouts by it (`docs/OBJECTIVE.md`).
import { INTERACTION_STATES, type InteractionState, type MeasureEntry, measureKey, normalizeMeasure } from "./measure-registry.ts";
import type { LayoutRecord } from "./record.ts";
import { RECORD_EPS } from "./tolerance.ts";

/** The schema of an objective. */
export const OBJECTIVE_SCHEMA = "layout-objective/1";

/** One term of a tier: a measure, its weight and an optional target. */
export interface ObjectiveTerm {
  /** The id of the measure in the registry. */
  readonly measure: string;
  /** The weight of the term in its tier. The default is 1. */
  readonly weight?: number;
  /**
   * The wanted value of the measure, for example a gap of 24 units. The loss then grows on the two sides of the target.
   * Without it, the direction of the measure gives the better side.
   */
  readonly target?: number;
  /** The distance from the target with the loss 0.5. The default is the absolute value of the target. A target of 0 needs it. */
  readonly half?: number;
  /** The interaction state of the value. Without it, the term uses the state of the objective when the measure has a value for it. */
  readonly state?: InteractionState;
}

/** The way to make the loss of a tier from the losses of its terms: a value of `TIER_COMBINES`. */
export type TierCombine = "mean" | "worst";

/** The ways to make the loss of a tier from the losses of its terms. */
export const TIER_COMBINES: readonly TierCombine[] = /* @__PURE__ */ Object.freeze(["mean", "worst"] as const);

/** The part of the weighted mean in the loss of a tier with `worst`. It decides only between layouts with almost equal worst terms. */
export const WORST_MEAN_PART = 0.01;

/** One tier of an objective. `combine` tells how the losses of its terms make the loss of the tier. */
export interface ObjectiveTier {
  /** The terms of the tier: the measures with their weights. */
  readonly terms: readonly ObjectiveTerm[];
  /**
   * The default `mean` is the weighted mean of the losses, so a good term can pay for a bad term.
   * `worst` is the achievement form: the largest weighted loss, plus the part `WORST_MEAN_PART` of the mean. No term can pay for the worst term.
   */
  readonly combine?: TierCombine;
  /**
   * The width of a band of losses that count as equal. The bands start at the lowest loss of the layouts that the tiers before left equal.
   * The default is `RECORD_EPS`, the grid of a written file.
   */
  readonly tolerance?: number;
}

/**
 * An objective as JSON. The tiers compare in their order: a tier decides only between layouts that all the tiers before leave equal.
 * The count of the hard breaks compares before the first tier, so no weight can pay for a broken rule.
 */
export interface Objective {
  /** The name of the format of the objective. */
  readonly schema: typeof OBJECTIVE_SCHEMA;
  /** The id of the objective. */
  readonly id: string;
  /**
   * The state in which the reader sees the layout, for example with one node pressed. Without it, the reader sees all of the layout.
   * A measure with no value for the state keeps its value of the full view, because the state does not change it.
   */
  readonly state?: InteractionState;
  /** The tiers, in the order of their comparison. */
  readonly tiers: readonly ObjectiveTier[];
}

/** The fields of a layout that the evaluator reads. `candidateOfRecord` makes them from a record. */
export interface ObjectiveCandidate {
  /** The value of each measure, by its id. A value in an interaction state has the key of `measureKey`. */
  readonly measures: Readonly<Record<string, number>>;
  /** The count of the hard breaks. The default is 0. */
  readonly hard?: number;
  /** The reason of a strategy that made no layout. Such a candidate gets no rank. */
  readonly skipped?: string;
}

/** The place of one candidate in the order of an objective. */
export interface ObjectiveRank {
  /** The place of the candidate in the list of the caller. */
  readonly index: number;
  /** The rank from 1. Equal candidates have one rank, and the next rank counts them. A skipped candidate has no rank. */
  readonly rank: number | undefined;
  /** The count of the hard breaks of the candidate. */
  readonly hard: number;
  /** The loss of each tier, from 0 (best) to 1. A skipped candidate has none. */
  readonly losses: readonly number[];
  /** The keys of the values that the objective reads and the candidate does not have, each one time. Each one gives its term the loss 1. */
  readonly missing: readonly string[];
}

/** The first place of one objective in a set of layouts. */
export interface ObjectiveLeader {
  /** The id of the objective. */
  readonly objective: string;
  /** The place of the leader in the list of the caller. Without a layout with a rank, the value is `undefined`. */
  readonly index: number | undefined;
  /** The places of the layouts that share the first rank with the leader. The leader is the first of them in the list. */
  readonly equal: readonly number[];
}

const byIdOf = (registry: readonly MeasureEntry[]): ReadonlyMap<string, MeasureEntry> => new Map(registry.map((e) => [e.id, e]));

/** This function gives the key of the value that a term reads. The state of the term wins. Then the state of the objective counts, when the measure has a value for it. */
function termKey(term: ObjectiveTerm, objective: Objective, entry: MeasureEntry): string {
  const state = term.state ?? (objective.state !== undefined && entry.states?.includes(objective.state) === true ? objective.state : undefined);
  return measureKey(term.measure, state);
}

/** This function tells if a value is a finite number above 0. */
const positive = (v: unknown): boolean => typeof v === "number" && Number.isFinite(v) && v > 0;

/**
 * This function gives the faults of an objective against a measure registry, as plain text. An empty list tells that the objective is good.
 * A measure that is not in the registry, a planned measure and a timed measure are faults. A timed measure gives another order at each read.
 * A term with a state that its measure does not have is a fault. So is a state of the objective that no measure of it has.
 */
export function objectiveProblems(objective: Objective, registry: readonly MeasureEntry[]): string[] {
  const out: string[] = [];
  const entries = byIdOf(registry);
  if (objective.schema !== OBJECTIVE_SCHEMA) out.push(`the schema is not ${OBJECTIVE_SCHEMA}`);
  if (typeof objective.id !== "string" || objective.id.length === 0) out.push("the id is empty");
  if (objective.state !== undefined && !INTERACTION_STATES.includes(objective.state)) out.push(`the state is not one of ${INTERACTION_STATES.join(", ")}`);
  if (!Array.isArray(objective.tiers) || objective.tiers.length === 0) return [...out, "the objective has no tiers"];
  for (const [i, tier] of objective.tiers.entries()) {
    const at = `tiers[${i}]`;
    if (tier.combine !== undefined && !TIER_COMBINES.includes(tier.combine)) out.push(`${at}: the combine is not one of ${TIER_COMBINES.join(", ")}`);
    if (tier.tolerance !== undefined && !(positive(tier.tolerance) && tier.tolerance <= 1)) out.push(`${at}: the tolerance is not above 0 and at most 1`);
    if (!Array.isArray(tier.terms) || tier.terms.length === 0) {
      out.push(`${at}: the tier has no terms`);
      continue;
    }
    for (const t of tier.terms) {
      const name = `${at}: the measure ${JSON.stringify(t.measure)}`;
      const entry = entries.get(t.measure);
      if (entry === undefined) out.push(`${name} is not in the registry`);
      else if (entry.planned !== undefined) out.push(`${name} is planned, and no code computes it`);
      else if (entry.noise === "timed") out.push(`${name} is a time of the machine`);
      if (t.state !== undefined && entry !== undefined && entry.states?.includes(t.state) !== true) out.push(`${name} has no value in the state ${JSON.stringify(t.state)}`);
      if (t.weight !== undefined && !positive(t.weight)) out.push(`${name} has a weight that is not above 0`);
      if (t.half !== undefined && t.target === undefined) out.push(`${name} has a half and no target`);
      if (t.half !== undefined && !positive(t.half)) out.push(`${name} has a half that is not above 0`);
      if (t.target === undefined) continue;
      if (!Number.isFinite(t.target)) out.push(`${name} has a target that is not a finite number`);
      else if (t.target === 0 && t.half === undefined) out.push(`${name} has the target 0, so it needs a half`);
      if (entry !== undefined && (t.target < entry.min || t.target > entry.max)) out.push(`${name} has a target outside its range`);
    }
  }
  const { state } = objective;
  if (state !== undefined && INTERACTION_STATES.includes(state) && !objective.tiers.some((tier: ObjectiveTier) => Array.isArray(tier.terms) && tier.terms.some((t: ObjectiveTerm) => entries.get(t.measure)?.states?.includes(state) === true)))
    out.push(`no measure of the objective has a value in the state ${JSON.stringify(state)}`);
  return out;
}

/** This function moves a value that is outside the range by at most `RECORD_EPS` to the edge of the range. Such a value is float noise. */
function toRange(v: number, entry: Pick<MeasureEntry, "min" | "max">): number {
  if (v < entry.min && v >= entry.min - RECORD_EPS) return entry.min;
  return v > entry.max && v <= entry.max + RECORD_EPS ? entry.max : v;
}

/** This function gives the loss of each value for one term. A value `undefined` has the loss 1. */
function termLosses(values: readonly (number | undefined)[], term: ObjectiveTerm, entry: MeasureEntry): number[] {
  const { target } = term;
  if (target !== undefined) {
    const half = term.half ?? Math.abs(target);
    return values.map((v) => {
      if (v === undefined) return 1;
      const d = Math.abs(v - target);
      return d === Infinity ? 1 : d / (d + half);
    });
  }
  if (entry.normalize.kind !== "none") return values.map((v) => (v === undefined ? 1 : normalizeMeasure(toRange(v, entry), entry)!));
  // The measure has no agreed scale, so the loss is the place of the value between the best and the worst finite value of the set.
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) {
    if (v === undefined || !Number.isFinite(v)) continue;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  const lower = entry.direction === "lower";
  return values.map((v) => {
    if (v === undefined) return 1;
    if (!Number.isFinite(v)) return v > 0 === lower ? 1 : 0;
    if (hi === lo) return 0;
    return (lower ? v - lo : hi - v) / (hi - lo);
  });
}

/**
 * This function gives the leader of each objective on one set of layouts. Objectives of one family can have different leaders.
 * It throws the errors of `rankByObjective`.
 */
export function objectiveLeaders(candidates: readonly ObjectiveCandidate[], objectives: readonly Objective[], registry: readonly MeasureEntry[]): ObjectiveLeader[] {
  return objectives.map((objective) => {
    const equal = rankByObjective(candidates, objective, registry).flatMap((r) => (r.rank === 1 ? [r.index] : []));
    return { objective: objective.id, index: equal[0], equal };
  });
}

/** This function makes the candidate of a record: its measures, the sum of its hard breaks and the reason of its skip. */
export function candidateOfRecord(record: Pick<LayoutRecord, "measures" | "hard" | "skipped">): ObjectiveCandidate {
  let hard = 0;
  for (const n of Object.values(record.hard)) hard += n;
  return { measures: record.measures, hard, ...(record.skipped === undefined ? {} : { skipped: record.skipped }) };
}

/** The slack of a band in band widths. It absorbs only the float noise of the division. */
const BAND_NOISE = 1e-9;

/**
 * This function ranks layouts of one input by an objective, best first. `docs/OBJECTIVE.md` gives the rules.
 *
 * - A lower count of hard breaks wins. Then each tier compares in its order, with the bands of its tolerance.
 * - Candidates that are equal in each tier keep the order of the list, and they share one rank.
 * - A skipped candidate comes last, without a rank.
 *
 * The result does not change when the caller changes the order of the list, but for the order of the equal candidates.
 * A measure with the rule `none` has a loss that depends on the set of the candidates. The other losses depend only on the layout.
 * The function throws a `RangeError` when `objectiveProblems` finds a fault, or when a value is outside the range of its measure.
 */
export function rankByObjective(candidates: readonly ObjectiveCandidate[], objective: Objective, registry: readonly MeasureEntry[]): ObjectiveRank[] {
  const problems = objectiveProblems(objective, registry);
  if (problems.length > 0) throw new RangeError(`rankByObjective: ${problems.join("; ")}`);
  const entries = byIdOf(registry);
  const live = candidates.flatMap((c, index) => (c.skipped === undefined ? [{ c, index }] : []));
  const valueOf = (c: ObjectiveCandidate, id: string): number | undefined => {
    const v = Object.hasOwn(c.measures, id) ? c.measures[id] : undefined;
    return v === undefined || Number.isNaN(v) ? undefined : v;
  };
  const tierLosses = objective.tiers.map((tier) => {
    const total = tier.terms.reduce((s, t) => s + (t.weight ?? 1), 0);
    const heaviest = tier.terms.reduce((m, t) => Math.max(m, t.weight ?? 1), 0);
    const parts = tier.terms.map((t) => ({ share: (t.weight ?? 1) / total, scale: (t.weight ?? 1) / heaviest, losses: termLosses(live.map((x) => valueOf(x.c, termKey(t, objective, entries.get(t.measure)!))), t, entries.get(t.measure)!) }));
    return live.map((_, i) => {
      const mean = Math.min(1, parts.reduce((s, p) => s + p.share * p.losses[i]!, 0));
      if (tier.combine !== "worst") return mean;
      const worst = parts.reduce((m, p) => Math.max(m, p.scale * p.losses[i]!), 0);
      return Math.min(1, (worst + WORST_MEAN_PART * mean) / (1 + WORST_MEAN_PART));
    });
  });
  const ids = [...new Set(objective.tiers.flatMap((t) => t.terms.map((x) => termKey(x, objective, entries.get(x.measure)!))))];

  /** This function divides a group of equal candidates by a key, the lowest key first. */
  const split = (group: readonly number[], key: (i: number) => number): number[][] => {
    const at = new Map<number, number[]>();
    for (const i of group) {
      const k = key(i);
      const list = at.get(k);
      if (list === undefined) at.set(k, [i]);
      else list.push(i);
    }
    return [...at].sort((a, b) => a[0] - b[0]).map(([, list]) => list);
  };
  let groups = split(live.map((_, i) => i), (i) => live[i]!.c.hard ?? 0);
  for (const [k, tier] of objective.tiers.entries()) {
    const width = tier.tolerance ?? RECORD_EPS;
    const losses = tierLosses[k]!;
    groups = groups.flatMap((g) => {
      const best = g.reduce((m, i) => Math.min(m, losses[i]!), Infinity);
      return split(g, (i) => Math.floor((losses[i]! - best) / width + BAND_NOISE));
    });
  }

  const out: ObjectiveRank[] = [];
  for (const g of groups) {
    const rank = out.length + 1;
    for (const i of g) {
      const { c, index } = live[i]!;
      out.push({ index, rank, hard: c.hard ?? 0, losses: tierLosses.map((l) => l[i]!), missing: ids.filter((id) => valueOf(c, id) === undefined) });
    }
  }
  candidates.forEach((c, index) => {
    if (c.skipped !== undefined) out.push({ index, rank: undefined, hard: c.hard ?? 0, losses: [], missing: [] });
  });
  return out;
}
