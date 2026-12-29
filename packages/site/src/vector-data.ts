/**
 * The choice of the run of measure vectors that the page "Your objective" shows (`docs/OBJECTIVE.md`, "The refresh of the site").
 * The workflow `vectors.yml` measures the vectors. The script `scripts/vector-data.ts` reads GitHub and writes the file. This module has no I/O.
 */

import { answerObjective, fitVectors, readVectorFile, type VectorFile } from "@layout-contract/joint/browser";
import type { MeasureEntry } from "@mark1russell7/layout-contract";
import { errorMessage } from "@mark1russell7/text";
import { weightsOf } from "./choices.ts";
import { DEFAULT_SPACING } from "./objectives.ts";
import type { WeeklyRun } from "./weekly-data.ts";
import { ANSWER_CHOICES, answerObjectiveOf, choiceSkills, countText, MIX, MIX_PARTS } from "./your-objective.ts";

/** GitHub deletes the files of a run after this count of days. */
export const KEPT_DAYS = 90;
const DAY_MS = 86_400_000;

/**
 * This function gives the runs that started on a later day than the day of the file, the oldest run first. The file has a day and no time.
 * The list `kept` has the runs with a file on GitHub. The list `gone` has the older runs.
 */
export function newerVectorRuns(runs: readonly WeeklyRun[], file: Pick<VectorFile, "date">, now: Date): { readonly kept: readonly WeeklyRun[]; readonly gone: readonly WeeklyRun[] } {
  const newer = runs.filter((run) => run.createdAt.slice(0, 10) > file.date).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const isKept = (run: WeeklyRun): boolean => now.getTime() - Date.parse(run.createdAt) < KEPT_DAYS * DAY_MS;
  return { kept: newer.filter(isKept), gone: newer.filter((run) => !isKept(run)) };
}

/** This function counts the texts that are in the first list only, and it names one of them. It gives no line when the second list has each text. */
function lost(what: string, before: readonly string[], after: readonly string[]): string[] {
  const have = new Set(after);
  const gone = before.filter((text) => !have.has(text));
  return gone.length === 0 ? [] : [`It does not have ${gone.length} of the ${before.length} ${what} of the shown file, for example ${gone[0]}.`];
}

/**
 * This function gives the count of the page for a file: the named objectives where the prediction beats one pair for all inputs.
 * It answers each named objective and each part of the mix. So it throws when the page cannot answer one of them.
 */
export function vectorCount(file: VectorFile, registry: readonly MeasureEntry[]): string {
  const learned = weightsOf([], registry);
  const states = [...ANSWER_CHOICES.map((c) => ({ choice: c.id, weights: {} })), ...MIX_PARTS.map((part) => ({ choice: MIX, weights: Object.fromEntries(MIX_PARTS.map((p) => [p.measure, p === part ? 1 : 0])) }))];
  for (const state of states) {
    const objective = answerObjectiveOf({ ...state, features: {} }, DEFAULT_SPACING, learned);
    if (objective !== undefined && answerObjective(file, objective, registry)[0]?.config === undefined) throw new RangeError(`No pair has a layout for each input, so the objective ${objective.id} has no answer.`);
  }
  return countText([...choiceSkills(file, fitVectors(file), DEFAULT_SPACING, learned, registry)]);
}

/** The result of a check: the good file with its count, or the faults. */
export type VectorCheck = { readonly file: VectorFile; readonly count: string } | { readonly faults: readonly string[] };

/**
 * This function tells if the file of a run can take the place of the shown file.
 * The new file has the corpus, the measures, the pairs and the inputs of the shown file, and it can have more. So a run of a smaller set does not make the page poorer.
 * The shown file is the file of the page before the run. After a good newer run, it is the file of that run.
 *
 * @param shown - The file that the site has.
 * @param value - The JSON value of the file of the run.
 * @param registry - The measures of the page, from `registryOf`.
 */
export function vectorCheck(shown: VectorFile, value: unknown, registry: readonly MeasureEntry[]): VectorCheck {
  const file = readVectorFile(value);
  if (Array.isArray(file)) return { faults: file };
  if (file.corpus !== shown.corpus) return { faults: [`Its corpus is ${file.corpus}, not ${shown.corpus}.`] };
  const ids = (of: VectorFile): string[] => of.inputs.map((input) => input.id);
  const faults = [...lost("measures", shown.measures, file.measures), ...lost("pairs", shown.configs, file.configs), ...lost("inputs", ids(shown), ids(file))];
  if (faults.length > 0) return { faults };
  try {
    return { file, count: vectorCount(file, registry) };
  } catch (error) {
    return { faults: [`The page cannot answer from it. ${errorMessage(error)}`] };
  }
}
