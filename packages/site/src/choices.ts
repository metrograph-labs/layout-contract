// The choices of a reader between two layouts of the compare page: the stored form, the questions and the weights that they give.
import { isRecord } from "@mark1russell7/optional/read";
import {
  type LayoutChoice,
  type LayoutRecord,
  type LearnedWeights,
  type MeasureEntry,
  type ObjectiveAgreement,
  type ObjectiveCandidate,
  randomInt,
  stepRandom,
} from "@mark1russell7/layout-contract";
import { learnWeights, nextChoice, objectiveAgreement } from "@mark1russell7/layout-contract/preference";
import { CHOICE_TERMS, OBJECTIVE_CHOICES, type ObjectiveChoice, objectiveOf } from "./objectives.ts";
import type { RankView } from "./protocol.ts";

/** The key of the choices in `localStorage`. The choices stay in the browser of the reader. */
export const CHOICES_KEY = "layout-choices/1";
/** The most choices that the page keeps. A new choice then replaces the oldest one. */
export const MAX_CHOICES = 500;
/** The most pairs that the page examines for one question. The cost of a question grows with the square of this number. */
export const MAX_ASKED = 80;

/** One stored choice: the text of its input, the names of the two pairs, and the choice with the measures of the two layouts. */
export interface StoredChoice extends LayoutChoice {
  readonly input: string;
  readonly pairs: readonly [string, string];
}

/** This function gives the layout of a stored value, or `undefined` for a value of another form. */
function layoutOf(value: unknown): ObjectiveCandidate | undefined {
  if (!isRecord(value) || !isRecord(value["measures"])) return undefined;
  const measures: Record<string, number> = {};
  for (const [id, v] of Object.entries(value["measures"])) {
    if (typeof v !== "number" || !Number.isFinite(v)) return undefined;
    measures[id] = v;
  }
  const hard = value["hard"];
  return typeof hard === "number" && Number.isFinite(hard) ? { measures, hard } : undefined;
}

/** This function reads the stored choices. It drops a choice of another form, so a damaged store does not stop the page. */
export function parseChoices(text: string | null): readonly StoredChoice[] {
  let value: unknown;
  try {
    value = JSON.parse(text ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  return (value as readonly unknown[])
    .flatMap((c): StoredChoice[] => {
      if (!isRecord(c) || typeof c["input"] !== "string" || !Array.isArray(c["pairs"])) return [];
      const [p, q] = c["pairs"] as readonly unknown[];
      const [a, b, picked] = [layoutOf(c["a"]), layoutOf(c["b"]), c["picked"]];
      if (typeof p !== "string" || typeof q !== "string" || a === undefined || b === undefined || (picked !== "a" && picked !== "b" && picked !== "tie")) return [];
      return [{ input: c["input"], pairs: [p, q], a, b, picked }];
    })
    .slice(-MAX_CHOICES);
}

/** This function adds a choice to the list, and drops the oldest choices above `MAX_CHOICES`. */
export function withChoice(choices: readonly StoredChoice[], choice: StoredChoice): readonly StoredChoice[] {
  return [...choices, choice].slice(-MAX_CHOICES);
}

/** This function gives the weights that the choices tell. With no choice, all the weights are equal. */
export function weightsOf(choices: readonly StoredChoice[], registry: readonly MeasureEntry[]): LearnedWeights {
  return learnWeights(choices, CHOICE_TERMS, registry);
}

/** One question of the page: the left layout and the right layout, each with the name of its pair. */
export interface Question {
  readonly left: { readonly pair: string; readonly layout: ObjectiveCandidate };
  readonly right: { readonly pair: string; readonly layout: ObjectiveCandidate };
}

/** The parts of a finished compare that a question reads. */
export interface Finished {
  readonly input: string;
  readonly ranks: readonly RankView[];
  readonly records: ReadonlyMap<string, LayoutRecord>;
  readonly registry: readonly MeasureEntry[];
}

/**
 * This function gives the next question, or `undefined` when no two layouts of the input tell more about the weights.
 *
 * - It reads at most `MAX_ASKED` pairs with the lowest hard count, in a seeded draw. The seed is the input and the count of the choices.
 * - It does not ask for two pairs that the reader already compared on this input.
 * - The side of each layout is a seeded draw too. With a fixed side, one measure is always on the left.
 */
export function questionOf(finished: Finished, choices: readonly StoredChoice[]): Question | undefined {
  const random = stepRandom(choices.length, finished.input);
  const least = finished.ranks.reduce((m, r) => (r.rank === undefined ? m : Math.min(m, r.hard)), Infinity);
  const live = finished.ranks.filter((r) => r.rank !== undefined && r.hard === least && finished.records.has(r.pair)).map((r) => r.pair);
  for (let i = live.length - 1; i > 0; i--) {
    const j = randomInt(random, 0, i);
    [live[i], live[j]] = [live[j]!, live[i]!];
  }
  const pairs = live.slice(0, MAX_ASKED);
  const layouts = pairs.map((p): ObjectiveCandidate => ({ measures: usedMeasures(finished.records.get(p)!, finished.registry), hard: least }));
  const key = (p: string, q: string): string => (p < q ? `${p}|${q}` : `${q}|${p}`);
  const done = new Set(choices.filter((c) => c.input === finished.input).map((c) => key(...c.pairs)));
  const next = nextChoice(layouts, weightsOf(choices, finished.registry), finished.registry, { seed: randomInt(random, 0, 0x7fffffff), asked: (a, b) => done.has(key(pairs[a]!, pairs[b]!)) });
  if (next === undefined) return undefined;
  const [left, right] = randomInt(random, 0, 1) === 0 ? [next.a, next.b] : [next.b, next.a];
  return { left: { pair: pairs[left]!, layout: layouts[left]! }, right: { pair: pairs[right]!, layout: layouts[right]! } };
}

/** This function gives the measures of a record that the objectives of the page read. The store keeps only these values. */
function usedMeasures(record: LayoutRecord, registry: readonly MeasureEntry[]): Readonly<Record<string, number>> {
  return Object.fromEntries(registry.flatMap((e): [string, number][] => {
    const v = record.measures[e.id];
    return v === undefined || !Number.isFinite(v) ? [] : [[e.id, v]];
  }));
}

/** The agreement of one named objective with the choices of the reader. */
export interface NamedAgreement extends ObjectiveAgreement {
  readonly choice: ObjectiveChoice;
}

/**
 * This function counts, for each named objective of the page, the choices that agree with it, the best share first.
 * It leaves out the learned weights: they come from the same choices, so their share is too high.
 */
export function agreementOf(choices: readonly StoredChoice[], spacing: number, registry: readonly MeasureEntry[]): readonly NamedAgreement[] {
  return OBJECTIVE_CHOICES.flatMap((choice): NamedAgreement[] => {
    const objective = choice.learned === true ? undefined : objectiveOf(choice, spacing);
    return objective === undefined ? [] : [{ choice, ...objectiveAgreement(choices, objective, registry) }];
  }).sort((x, y) => (y.share ?? -1) - (x.share ?? -1));
}
