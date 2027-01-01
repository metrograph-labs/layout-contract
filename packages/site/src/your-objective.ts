// The page "Your objective": an objective that the reader makes, and its best config for each region, from the stored measure vectors.
import { type LearnedWeights, type Objective, OBJECTIVE_SCHEMA, type MeasureEntry, rankByObjective } from "@mark1russell7/layout-contract";
import { ALL_INPUTS, featureValues, type RegionAnswer, type VectorFile, type VectorFit, type VectorSkill, vectorSkill } from "@layout-contract/joint/browser";
import { BENCHMARK, OBJECTIVE_CHOICES, type ObjectiveChoice, objectiveOf } from "./objectives.ts";
import { esc, pct } from "./ui.ts";

/** The id of the mix: the reader gives the weight of each measure. */
export const MIX = "mix";
/** The largest weight of a measure of the mix. The weight 0 removes the measure. */
export const MAX_WEIGHT = 5;

/** One slider of the mix: its measure, its words and its first weight. */
export interface MixPart {
  readonly measure: string;
  readonly label: string;
  readonly weight: number;
}

/** The sliders of the page. */
export const MIX_PARTS: readonly MixPart[] = Object.freeze([
  { measure: "joint.fill", label: "Little empty space", weight: 3 },
  { measure: "joint.aspectError", label: "The shape of the container", weight: 1 },
  { measure: "pack.balance.gapCv", label: "Even gaps", weight: 0 },
  { measure: "pack.balance.sideRange", label: "Straight sides", weight: 0 },
  { measure: "route.crossings.pairs", label: "Few crossings", weight: 3 },
  { measure: "route.overlap.share", label: "Few shared lines", weight: 0 },
  { measure: "route.ink", label: "Little drawn line", weight: 0 },
  { measure: "route.bends", label: "Few bends", weight: 1 },
  { measure: "route.detour.mean", label: "Short ways", weight: 1 },
  { measure: "route.clearance.mean", label: "Lines far from boxes", weight: 0 },
  { measure: "structure.groups.silhouette", label: "Groups that stay together", weight: 0 },
  { measure: "structure.neighbors.kept", label: "Neighbors that stay near", weight: 0 },
]);

/** The choices of the page, without the order of the benchmark. That order reads a floor, and the file of the vectors has no floor. */
export const ANSWER_CHOICES: readonly ObjectiveChoice[] = OBJECTIVE_CHOICES.filter((c) => c.id !== BENCHMARK).map((c) =>
  c.learned === true ? { ...c, label: "From your choices", note: "The fewest boxes that do not fit, then one mix with the weights that your choices on the compare page tell. With no choice, all the weights are equal." } : c,
);

/** The state of the page. It holds the mix or the id of a choice, the weights of the mix by measure, and the features of the new input. */
export interface AnswerState {
  readonly choice: string;
  readonly weights: Readonly<Record<string, number>>;
  readonly features: Readonly<Record<string, string>>;
}

/** This function gives the values of each feature with two values or more, the most common value first. The page starts with the first values. */
export function featureChoices(file: VectorFile): ReadonlyMap<string, readonly string[]> {
  const count = (k: string, v: string): number => file.inputs.filter((i) => i.features[k] === v).length;
  return new Map([...featureValues(file)].flatMap(([k, list]) => (list.length < 2 ? [] : [[k, [...list].sort((a, b) => count(k, b) - count(k, a))] as const])));
}

/** This function reads the state from the params of the address. A part that is absent or not valid gives its default. */
export function readAnswerState(h: URLSearchParams, features: ReadonlyMap<string, readonly string[]>): AnswerState {
  const given = new Map((h.get("mix") ?? "").split(",").map((p): [string, string | undefined] => [p.split(":")[0]!, p.split(":")[1]]));
  const weightOf = (p: MixPart): number => {
    const text = given.get(p.measure);
    if (text === undefined) return h.has("mix") ? 0 : p.weight;
    const v = Math.round(Number(text));
    return Number.isFinite(v) ? Math.min(MAX_WEIGHT, Math.max(0, v)) : 0;
  };
  return {
    choice: ANSWER_CHOICES.find((c) => c.id === h.get("objective"))?.id ?? MIX,
    weights: Object.fromEntries(MIX_PARTS.map((p) => [p.measure, weightOf(p)])),
    features: Object.fromEntries([...features].map(([k, values]) => [k, values.find((v) => v === h.get(k)) ?? values[0]!])),
  };
}

/** This function gives the params of the address for a state, so a link opens the same page. */
export function answerParams(state: AnswerState): URLSearchParams {
  const h = new URLSearchParams();
  if (state.choice === MIX) h.set("mix", MIX_PARTS.flatMap((p) => (state.weights[p.measure]! > 0 ? [`${p.measure}:${state.weights[p.measure]}`] : [])).join(","));
  else h.set("objective", state.choice);
  for (const [k, v] of Object.entries(state.features)) h.set(k, v);
  return h;
}

/** This function gives the objective of a state as data. A mix with no weight above 0 gives `undefined`, because it has no order. */
export function answerObjectiveOf(state: AnswerState, spacing: number, learned: LearnedWeights): Objective | undefined {
  const choice = ANSWER_CHOICES.find((c) => c.id === state.choice);
  if (choice !== undefined) return objectiveOf(choice, spacing, learned);
  const terms = MIX_PARTS.flatMap((p) => (state.weights[p.measure]! > 0 ? [{ measure: p.measure, weight: state.weights[p.measure]! }] : []));
  return terms.length === 0 ? undefined : { schema: OBJECTIVE_SCHEMA, id: MIX, tiers: [{ terms: [{ measure: "pack.overflow" }] }, { terms }] };
}

/** The words of each feature of an input. */
const FEATURE_TEXT: Readonly<Record<string, string>> = {
  [ALL_INPUTS]: "All inputs",
  board: "Kind of board",
  count: "Boxes",
  sizes: "Box sizes",
  containerSize: "Free side of the container",
  containerShape: "Container shape",
  obstacles: "Obstacles",
  groups: "Groups",
  edgeDensity: "Count of edges",
  edgeShape: "Shape of the edges",
  ports: "Ports",
  spacing: "Spacing",
};
/** This function gives the words of a feature. */
export const featureText = (feature: string): string => FEATURE_TEXT[feature] ?? feature;

/** This function gives the address of the playground with a config on an input of the corpus. */
export const playHref = (input: string, pair: string): string => `playground.html#${new URLSearchParams({ input: `corpus:${input}`, pair }).toString()}`;

/** This function tells if a region has another leader than all inputs. A leader of all inputs that shares the first rank of the region is not another leader. */
const otherLeader = (a: RegionAnswer, all: string | undefined): boolean => a.config !== all && !(all !== undefined && a.equal.includes(all));

/** This function gives the table of the regions. A region with another leader than all inputs has a tag. With `only`, the table has these regions alone. */
export function regionTable(file: VectorFile, answers: readonly RegionAnswer[], only = false): string {
  const all = answers.find((a) => a.feature === ALL_INPUTS)?.config;
  let last = "";
  const shown = answers.filter((a) => a.feature !== ALL_INPUTS && (!only || otherLeader(a, all)));
  if (shown.length === 0) return `<p class="empty">No region has another leader.</p>`;
  const rows = shown.map((a) => {
    const name = a.feature === last ? "" : esc(featureText(a.feature));
    last = a.feature;
    const leader = a.config === undefined ? "no pair has a layout for each input" : `<a href="${esc(playHref(file.inputs[a.inputs[0]!]!.id, a.config))}"><code>${esc(a.config)}</code></a>${a.equal.length > 0 ? ` <span class="tag">${a.equal.length + 1} equal</span>` : ""}${otherLeader(a, all) ? ` <span class="tag other">another leader</span>` : ""}`;
    return `<tr${name === "" ? "" : ' class="group"'}><th scope="row">${name}</th><td><code>${esc(a.value)}</code></td><td>${leader}</td><td class="num">${a.firsts} of ${a.inputs.length}</td><td>${a.next === undefined ? "" : `<code>${esc(a.next)}</code>`}</td></tr>`;
  });
  return `<div class="scroll scroll-cue" tabindex="0" aria-label="The best pair for each region"><table class="table regions"><thead><tr><th>Feature</th><th>Value</th><th>Best pair</th><th class="num">First on</th><th>Next pair</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
}

/** This function gives the words of the answer for all inputs. They count the inputs where the config is first, and the regions with another leader. */
export function leaderText(answers: readonly RegionAnswer[]): string {
  const [all, ...rest] = answers;
  if (all?.config === undefined) return "No pair has a layout for each input.";
  const other = rest.filter((a) => otherLeader(a, all.config)).length;
  return `Best over all ${all.inputs.length} inputs. On the single inputs, it is first ${all.firsts} times. ${other} of ${rest.length} regions have another leader.`;
}

/** This function gives the card of the best config over all inputs, with a link to the playground. */
export function leaderCard(file: VectorFile, answers: readonly RegionAnswer[]): string {
  const config = answers[0]?.config;
  const name = config === undefined ? "" : `<p class="hero-pair"><code>${esc(config)}</code></p>`;
  const link = config === undefined ? "" : `<p><a href="${esc(playHref(file.inputs[0]!.id, config))}">Open it in the playground</a></p>`;
  return `<div class="hero-main"><div class="tile-label">Best pair for all inputs</div>${name}<p class="hero-sub">${esc(leaderText(answers))}</p>${link}</div>`;
}

/** The configs that a prediction puts first, and the ids of the measured inputs with the largest weights in it. */
export interface NewAnswer {
  readonly configs: readonly string[];
  readonly near: readonly string[];
}

/** This function gives the first `count` configs for the features of a new input, from the predicted vectors. */
export function answerNew(file: VectorFile, fit: Pick<VectorFit, "predict" | "weights">, features: Readonly<Record<string, string>>, objective: Objective, registry: readonly MeasureEntry[], count = 3): NewAnswer {
  const near = fit
    .weights(features)
    .map((weight, i) => ({ id: file.inputs[i]!.id, weight }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 3)
    .map((n) => n.id);
  const ranks = rankByObjective(fit.predict(features), objective, registry).filter((r) => r.rank !== undefined);
  return { configs: ranks.slice(0, count).map((r) => file.configs[r.index]!), near };
}

/** This function gives the predicted configs as HTML, and the measured inputs that the prediction reads most. */
export function newAnswerHtml(answer: NewAnswer): string {
  if (answer.configs.length === 0) return `<p class="empty">No pair has a prediction for these features.</p>`;
  const near = answer.near.map((id) => `<code>${esc(id)}</code>`).join(", ");
  return `<ol>${answer.configs.map((c) => `<li><code>${esc(c)}</code></li>`).join("")}</ol><p class="hint">The measured inputs with the most weight are ${near}.</p><p id="skill" class="note" role="status">The page measures how good this prediction is.</p>`;
}

/** The safer choice for a new input: the prediction, the one pair for all inputs, or no difference. It is `undefined` when no held-out input has a prediction. */
export type SkillVerdict = "prediction" | "single" | "equal" | undefined;

/** This function gives the safer choice. A difference of less than one place among the `configs` is no difference. */
export function skillVerdict(skill: VectorSkill, configs: number): SkillVerdict {
  if (skill.inputs === 0) return undefined;
  const d = skill.model - skill.single;
  const step = 1 / configs;
  return d > step ? "prediction" : d < -step ? "single" : "equal";
}

const VERDICT_TEXT: Readonly<Record<Exclude<SkillVerdict, undefined>, string>> = {
  prediction: "For this objective, the prediction is the better choice.",
  single: "For this objective, the one pair for all inputs is the safer choice.",
  equal: "For this objective, the two choices are equally good.",
};

/** This function tells how good the prediction is on inputs that it did not see, and which choice is the safer one. */
export function skillText(skill: VectorSkill, configs: number): string {
  const verdict = skillVerdict(skill, configs);
  if (verdict === undefined) return "No held-out input has a prediction, so its quality is not known.";
  return `On ${skill.inputs} inputs that it did not see, the predicted choice beats or equals ${pct(skill.model)} of the other pairs. The one pair for all inputs does this for ${pct(skill.single)}. ${VERDICT_TEXT[verdict]}`;
}

/** The quality of the prediction for one named objective. */
export interface ChoiceSkill {
  readonly id: string;
  readonly label: string;
  readonly verdict: SkillVerdict;
}

/** This function measures the prediction for each choice of `ANSWER_CHOICES`, one at a time. So the page can draw between two of them. */
export function* choiceSkills(file: VectorFile, fit: Pick<VectorFit, "heldOut" | "heldOutMean">, spacing: number, learned: LearnedWeights, registry: readonly MeasureEntry[]): Generator<ChoiceSkill, void, undefined> {
  for (const { id, label } of ANSWER_CHOICES) {
    const objective = answerObjectiveOf({ choice: id, weights: {}, features: {} }, spacing, learned);
    if (objective !== undefined) yield { id, label, verdict: skillVerdict(vectorSkill(file, fit, objective, registry), file.configs.length) };
  }
}

/** This function tells in how many of the named objectives the prediction beats one pair for all inputs, and it names them. */
export function countText(skills: readonly ChoiceSkill[]): string {
  const better = skills.filter((s) => s.verdict === "prediction");
  const names = better.length === 0 ? "" : ` They are: ${better.map((s) => s.label).join(", ")}.`;
  return `The prediction beats one pair for all inputs in ${better.length} of ${skills.length} named objectives.${names}`;
}

/** This function tells what the stored file holds. */
export function factsText(file: VectorFile): string {
  const engines = Object.entries(file.versions).map(([name, version]) => `${name} ${version}`).join(" and ");
  const most = Math.max(...file.inputs.map((i) => Number(i.features["count"])).filter(Number.isFinite));
  const boxes = Number.isFinite(most) ? `, each with ${most} boxes or fewer` : "";
  return `${file.configs.length} pairs on ${file.inputs.length} inputs of ${file.corpus}${boxes}. Measured on ${file.date} with ${engines}.`;
}
