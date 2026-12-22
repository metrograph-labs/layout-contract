// The objectives of the compare page: the order of the benchmark, or an objective of the contract that the reader chooses.
import { CLARITY_OBJECTIVE, HIGHLIGHT_OBJECTIVE, type InteractionState, type LearnedWeights, learnedTier, type MeasureEntry, NEAT_OBJECTIVES, type Objective, OBJECTIVE_SCHEMA, objectiveLeaders, type ObjectiveCandidate, type ObjectiveTerm, type ObjectiveTier, type LayoutRecord, rankByObjective, surveyEntries, type EntryFacts, type MeasureSurvey } from "@mark1russell7/layout-contract";
import type { RankView } from "./protocol.ts";

/** The id of the order of the benchmark: the fewest misses, then the highest `joint.fill`. */
export const BENCHMARK = "benchmark";

/** The first spacing of the objective `spacing`, in layout units. */
export const DEFAULT_SPACING = 24;
/** The range of the spacing control, in layout units. */
export const SPACING_RANGE = Object.freeze({ min: 4, max: 80, step: 4 });

/** One choice of the page: its name, one line that tells its order, and its tiers. The order of the benchmark has no tiers. */
export interface ObjectiveChoice {
  readonly id: string;
  readonly label: string;
  readonly note: string;
  /** The state in which the reader sees the layout. Without it, the reader sees all of the layout. */
  readonly state?: InteractionState;
  readonly tiers?: (spacing: number, learned?: LearnedWeights) => readonly ObjectiveTier[];
  /** The value is `true` for the choice whose weights come from the reader. */
  readonly learned?: boolean;
}

/** The id of the objective with the weights of the reader. */
export const YOURS = "yours";

/** The terms whose weights the page learns from the choices of the reader. */
export const CHOICE_TERMS: readonly ObjectiveTerm[] = Object.freeze([
  { measure: "joint.fill" },
  { measure: "joint.aspectError" },
  { measure: "pack.balance.gapCv" },
  { measure: "route.crossings.pairs" },
  { measure: "route.overlap.share" },
  { measure: "route.turn.mean" },
  { measure: "route.detour.mean" },
]);

/** This function gives the tiers of a definition of neat of the contract. */
const neatTiers = (id: string): readonly ObjectiveTier[] => NEAT_OBJECTIVES.find((o) => o.id === id)!.tiers;

/** The choices of the page, the default first. */
export const OBJECTIVE_CHOICES: readonly ObjectiveChoice[] = [
  { id: BENCHMARK, label: "Benchmark", note: "The fewest misses of the floor, then the highest `joint.fill`. This is the order of the published runs." },
  {
    id: "densest",
    label: "Densest",
    note: "The fewest boxes that do not fit, then the highest `joint.fill`. Fills in one band of 0.01 are equal, and the better shape of the container decides.",
    tiers: () => [{ terms: [{ measure: "pack.overflow" }] }, { terms: [{ measure: "joint.fill" }], tolerance: 0.01 }, { terms: [{ measure: "joint.aspectError" }] }],
  },
  {
    id: "neat",
    label: "Neat lines",
    note: "The fewest boxes that do not fit, then few crossings and few shared lines together. Then the lines with few turns and few detours win.",
    tiers: () => [
      { terms: [{ measure: "pack.overflow" }] },
      { terms: [{ measure: "route.crossings.pairs", weight: 2 }, { measure: "route.overlap.share" }], tolerance: 0.05 },
      { terms: [{ measure: "route.turn.mean" }, { measure: "route.detour.mean" }] },
    ],
  },
  {
    id: "neat-ink",
    label: "Least line",
    note: "The fewest boxes that do not fit, then the least drawn line. A line that many routes share counts one time. Crossings, then bends, decide between near values.",
    tiers: () => neatTiers("neat-ink"),
  },
  {
    id: "neat-crossings",
    label: "Fewest crossings",
    note: "The fewest boxes that do not fit, then the fewest crossings. The least drawn line, then the bends, decide between near values.",
    tiers: () => neatTiers("neat-crossings"),
  },
  {
    id: "neat-clearance",
    label: "Clear of boxes",
    note: "The fewest boxes that do not fit, then no line through a box. Then the lines that stay far from the boxes win.",
    tiers: () => neatTiers("neat-clearance"),
  },
  {
    id: "clarity",
    label: "Clear structure",
    note: "The fewest boxes that do not fit, then one mix. Groups stay together, neighbours stay near, and a shared line holds only related edges. Then the lines of each box are easy to read.",
    tiers: () => CLARITY_OBJECTIVE.tiers,
  },
  {
    id: "highlight",
    label: "Pressed box",
    state: HIGHLIGHT_OBJECTIVE.state!,
    note: "The fewest boxes that do not fit, then the lines of one pressed box. They cross little, they do not lie on each other, and they leave the box at wide angles.",
    tiers: () => HIGHLIGHT_OBJECTIVE.tiers,
  },
  {
    id: "balanced",
    label: "Balanced",
    note: "The fewest boxes that do not fit, then one mix: the fill counts two times. The side skew, the gap spread and the offset of the center count one time each.",
    tiers: () => [
      { terms: [{ measure: "pack.overflow" }] },
      { terms: [{ measure: "joint.fill", weight: 2 }, { measure: "pack.balance.sideRange" }, { measure: "pack.balance.gapCv" }, { measure: "pack.balance.centroidOffset" }] },
    ],
  },
  {
    id: "spacing",
    label: "Spacing",
    note: "The fewest boxes that do not fit, then the mean gap nearest to your spacing. Near gaps are equal, and the highest `joint.fill` decides.",
    tiers: (spacing) => [{ terms: [{ measure: "pack.overflow" }] }, { terms: [{ measure: "pack.balance.gapMean", target: spacing }], tolerance: 0.05 }, { terms: [{ measure: "joint.fill" }] }],
  },
  {
    id: YOURS,
    label: "Yours",
    learned: true,
    note: "The fewest boxes that do not fit, then one mix with the weights of your choices below. With no choice, all the weights are equal.",
    tiers: (_spacing, learned) => [{ terms: [{ measure: "pack.overflow" }] }, learned === undefined ? { terms: CHOICE_TERMS } : learnedTier(learned)],
  },
];

/** The scale of `joint.aspectError`, as the registry of the contract gives it. The survey holds no scales. */
const FACTS: Readonly<Record<string, Omit<EntryFacts, "source">>> = {
  "joint.aspectError": { normalize: { kind: "scale", half: Math.LN2, reason: "An aspect at a factor of 2 from the target has the loss 0.5." } },
};

/** This function gives the choice of an id, or the order of the benchmark for an id that the page does not know. */
export function choiceOf(id: string | null): ObjectiveChoice {
  return OBJECTIVE_CHOICES.find((c) => c.id === id) ?? OBJECTIVE_CHOICES[0]!;
}

/** This function gives a spacing in the range of the control, at one of its steps. A text that is not a number gives the default. */
export function spacingOf(text: string | null): number {
  const v = text === null || text.trim() === "" ? Number.NaN : Number(text);
  if (!Number.isFinite(v)) return DEFAULT_SPACING;
  const { min, max, step } = SPACING_RANGE;
  return Math.min(max, Math.max(min, Math.round(v / step) * step));
}

/** This function gives the objective of a choice as data, or `undefined` for the order of the benchmark. The choice `yours` reads the learned weights. */
export function objectiveOf(choice: ObjectiveChoice, spacing: number, learned?: LearnedWeights): Objective | undefined {
  return choice.tiers === undefined ? undefined : { schema: OBJECTIVE_SCHEMA, id: choice.id, ...(choice.state === undefined ? {} : { state: choice.state }), tiers: choice.tiers(spacing, learned) };
}

/** This function gives the part of a survey that the objectives of the page read. The page does not load the other measures. */
export function objectiveSurvey(survey: MeasureSurvey): MeasureSurvey {
  const used = new Set(OBJECTIVE_CHOICES.flatMap((c) => (c.tiers?.(DEFAULT_SPACING) ?? []).flatMap((t) => t.terms.map((x) => x.measure))));
  return { ...survey, sources: survey.sources.map((s) => ({ ...s, measures: s.measures.filter((m) => used.has(m.id)) })) };
}

/** The leader of one definition of neat: its choice on the page, its pair, and the count of pairs that share the first rank. `highlight` is its rank when the reader presses a box. */
export interface NeatLeader {
  readonly choice: ObjectiveChoice;
  readonly pair: string;
  readonly equal: number;
  readonly highlight: number | undefined;
}

/** This function gives the leader of each definition of neat on the finished pairs. Without a pair that has a rank, the list is empty. */
export function neatLeaders(ranks: readonly RankView[], records: ReadonlyMap<string, LayoutRecord>, registry: readonly MeasureEntry[]): readonly NeatLeader[] {
  const candidates = ranks.map((r) => candidateOf(r, records));
  const pressed = new Map(rankByObjective(candidates, HIGHLIGHT_OBJECTIVE, registry).map((r) => [r.index, r.rank]));
  return objectiveLeaders(candidates, NEAT_OBJECTIVES, registry).flatMap((l) => (l.index === undefined ? [] : [{ choice: choiceOf(l.objective), pair: ranks[l.index]!.pair, equal: l.equal.length, highlight: pressed.get(l.index) }]));
}

/** This function gives the registry entries of a survey, with the scales that the survey does not hold. */
export function registryOf(survey: MeasureSurvey): readonly MeasureEntry[] {
  return surveyEntries(survey, FACTS);
}

/** This function gives the candidate of a pair. The hard count is the count of the benchmark: its hard breaks and its routes above the stretch cap. */
function candidateOf(r: RankView, records: ReadonlyMap<string, LayoutRecord>): ObjectiveCandidate {
  const record = records.get(r.pair);
  return r.rank === undefined || record === undefined ? { measures: {}, skipped: "no result" } : { measures: record.measures, hard: r.hard };
}

/**
 * This function gives the ranks of the pairs in the order of an objective. Without an objective, it gives the ranks of the benchmark.
 */
export function rankViews(ranks: readonly RankView[], records: ReadonlyMap<string, LayoutRecord>, objective: Objective | undefined, survey: MeasureSurvey): readonly RankView[] {
  if (objective === undefined) return ranks;
  return rankByObjective(ranks.map((r) => candidateOf(r, records)), objective, registryOf(survey)).map((o) => ({ ...ranks[o.index]!, rank: o.rank }));
}
