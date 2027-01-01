// The page "Your objective": the controls, and the answers of `your-objective.ts` on the stored measure vectors.
import { answerObjective, fitVectors, readVectorFile, type VectorFile, type VectorFit, vectorSkill } from "@layout-contract/joint/browser";
import { marked } from "marked";
import aboutText from "../content/objective.md?raw";
import { followAddress } from "./address.ts";
import { CHOICES_KEY, parseChoices, weightsOf } from "./choices.ts";
import { initBuild, initTheme } from "./chrome.ts";
import { catalog } from "./joint-catalog.ts";
import { DEFAULT_SPACING, registryOf } from "./objectives.ts";
import { readStored } from "./stored.ts";
import "./style.css";
import { byId, esc } from "./ui.ts";
import { ANSWER_CHOICES, answerNew, answerObjectiveOf, answerParams, type AnswerState, type ChoiceSkill, choiceSkills, countText, factsText, featureChoices, featureText, leaderCard, MAX_WEIGHT, MIX, MIX_PARTS, newAnswerHtml, readAnswerState, regionTable, skillText } from "./your-objective.ts";

initTheme();
initBuild();
byId("about").innerHTML = marked.parse(aboutText, { async: false });

/** The addresses of the vector files. Each file is an asset of its own, so no other page loads it. */
const urls = import.meta.glob<string>("../data/vectors/*.json", { eager: true, query: "?url", import: "default" });
const facts = byId("facts");
/** The wait after the last change before the page measures the prediction. That measure is the slowest part. */
const SKILL_WAIT_MS = 250;

/** This function loads the vectors. A failed read or a damaged file throws its reason. */
async function load(): Promise<VectorFile> {
  const url = Object.values(urls)[0];
  if (url === undefined) throw new Error("The build has no file of vectors.");
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The server gave the status ${response.status}.`);
  const file = readVectorFile(await response.json());
  if (Array.isArray(file)) throw new Error(file.join(" "));
  return file;
}

/** This function connects the controls to the answers. */
function start(file: VectorFile, fit: VectorFit): void {
  const registry = registryOf(catalog.measures);
  const learned = weightsOf(parseChoices(readStored(CHOICES_KEY)), registry);
  const values = featureChoices(file);
  let state: AnswerState = readAnswerState(new URLSearchParams(), values);
  let only = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  byId("choices").innerHTML = [{ id: MIX, label: "Your mix" }, ...ANSWER_CHOICES].map((c) => `<button type="button" data-choice="${esc(c.id)}">${esc(c.label)}</button>`).join("");
  byId("mix").innerHTML = MIX_PARTS.map((p) => `<label class="field"><span class="field-name">${esc(p.label)}: <output></output></span><input class="slider" type="range" min="0" max="${MAX_WEIGHT}" step="1" data-measure="${esc(p.measure)}" /><span class="field-help"><code>${esc(p.measure)}</code></span></label>`).join("");
  byId("features").innerHTML = [...values].map(([k, list]) => `<label class="field"><span class="field-name">${esc(featureText(k))}</span><select data-feature="${esc(k)}">${list.map((v) => `<option>${esc(v)}</option>`).join("")}</select></label>`).join("");
  const buttons = [...document.querySelectorAll<HTMLButtonElement>("[data-choice]")];
  const sliders = [...document.querySelectorAll<HTMLInputElement>("[data-measure]")];
  const selects = [...document.querySelectorAll<HTMLSelectElement>("[data-feature]")];

  /** This function puts the state in the controls and shows its answers. */
  const show = (): void => {
    for (const b of buttons) b.setAttribute("aria-pressed", String(b.dataset["choice"] === state.choice));
    for (const s of sliders) {
      const weight = state.weights[s.dataset["measure"]!]!;
      s.value = String(weight);
      s.closest("label")!.querySelector("output")!.textContent = weight === 0 ? "not used" : String(weight);
    }
    for (const s of selects) s.value = state.features[s.dataset["feature"]!]!;
    byId("mix").hidden = state.choice !== MIX;
    byId("note").innerHTML = marked.parseInline(ANSWER_CHOICES.find((c) => c.id === state.choice)?.note ?? "Give each part a weight. A layout with fewer boxes that do not fit always comes first. A weight of 0 removes a part.", { async: false });
    clearTimeout(timer);
    const objective = answerObjectiveOf(state, DEFAULT_SPACING, learned);
    byId("data").textContent = objective === undefined ? "" : JSON.stringify(objective, null, 2);
    if (objective === undefined) {
      byId("answer").innerHTML = `<p class="note">Each weight is 0. Give one part a weight above 0.</p>`;
      for (const id of ["regions", "new"]) byId(id).textContent = "";
      return;
    }
    const answers = answerObjective(file, objective, registry);
    byId("answer").innerHTML = leaderCard(file, answers);
    byId("regions").innerHTML = regionTable(file, answers, only);
    byId("new").innerHTML = newAnswerHtml(answerNew(file, fit, state.features, objective, registry));
    timer = setTimeout(() => {
      byId("skill").textContent = skillText(vectorSkill(file, fit, objective, registry), file.configs.length);
    }, SKILL_WAIT_MS);
  };
  /** This function takes a change of the reader, and writes it in the address. */
  const change = (next: Partial<AnswerState>): void => {
    state = { ...state, ...next };
    history.replaceState(null, "", `#${answerParams(state).toString()}`);
    show();
  };
  for (const b of buttons) b.addEventListener("click", () => change({ choice: b.dataset["choice"]! }));
  for (const s of sliders) s.addEventListener("input", () => change({ weights: { ...state.weights, [s.dataset["measure"]!]: Number(s.value) } }));
  for (const s of selects) s.addEventListener("change", () => change({ features: { ...state.features, [s.dataset["feature"]!]: s.value } }));
  byId("only").addEventListener("click", () => {
    only = !only;
    byId("only").setAttribute("aria-pressed", String(only));
    show();
  });
  byId("page").hidden = false;
  // The count does not depend on the state, so the page makes it one time, with a wait between two objectives.
  const skills = choiceSkills(file, fit, DEFAULT_SPACING, learned, registry);
  const done: ChoiceSkill[] = [];
  const count = (): void => {
    const next = skills.next();
    if (next.done === true) byId("count").textContent = countText(done);
    else {
      done.push(next.value);
      setTimeout(count);
    }
  };
  setTimeout(count, SKILL_WAIT_MS);
  followAddress((params) => {
    state = readAnswerState(params, values);
    show();
  });
}

facts.textContent = "The stored results load.";
load()
  .then((file) => {
    start(file, fitVectors(file));
    facts.textContent = factsText(file);
  })
  .catch((error: unknown) => {
    facts.setAttribute("role", "alert");
    facts.textContent = `The stored results did not load: ${error instanceof Error ? error.message : String(error)}`;
  });
