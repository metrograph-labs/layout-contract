// The page "Playground": one packer and one router with each of their options, on one input. The forms come from the strategy spaces.
import { checkConfig, configId, joinConfigs, splitConfig, type LayoutRecord, type StrategyConfig, type StrategySpace } from "@mark1russell7/layout-contract";
import { copyText } from "@mark1russell7/site-pages/chrome";
import { marked } from "marked";
import aboutText from "../content/playground.md?raw";
import { followAddress } from "./address.ts";
import { LANE_STAGE, laneFormSpace, LANE_NONE, LANE_TEXT, namedOf, PACK_STAGE, packPart, ROUTE_STAGE, routePart, type PackChoice, type RouterChoice } from "./catalog.ts";
import { initBuild, initTheme } from "./chrome.ts";
import { beforeHtml, compactionText } from "./compaction.ts";
import { pairSvg } from "./draw.ts";
import { configOfState, formHtml, parseValue, sliderNumber, sliderPosition, stateOfConfig, type FormState } from "./form.ts";
import { boxesOf, parsePicked, pickedText, pickerHtml, PRESETS, readPicker, refOf, shortId, type Picked } from "./inputs.ts";
import { JobWorker, jointWorker } from "./job-worker.ts";
import { catalog } from "./joint-catalog.ts";
import { crossingsText, throughText, type PairView, type WorkerMessage } from "./protocol.ts";
import { RECIPES, type Recipe } from "./recipes.ts";
import { changeConfig, firstConfig, movedStages, stagesHtml, type StageChange } from "./stage-form.ts";
import "./style.css";
import { byId, esc, f3 } from "./ui.ts";

initTheme();
initBuild();
byId("about").innerHTML = marked.parse(aboutText, { async: false });

const PACK = "pack.";
const ROUTE = "route.";
const LANE = "lane.";
const LANE_ENGINE = catalog.lanes.engine;
const laneForm = laneFormSpace(catalog.lanes);
const laneFacts = { controls: [], about: LANE_TEXT };
const packFacts = { controls: catalog.controls.filter((c) => c.engine === "packing"), about: catalog.about.packing };
const routeFacts = { controls: catalog.controls.filter((c) => c.engine === "highways"), about: catalog.about.highways };
const named = Object.keys(catalog.joint.named ?? {});
const namedById = new Map(named.map((n) => [configId(catalog.joint, catalog.joint.named![n]!), n]));
const DEFAULT_PAIR = named.includes("select+portfolio") ? "select+portfolio" : named[0]!;
let recipe: string | undefined = RECIPES[0]!.id;

/** This function gives the HTML of a line with code spans: each text in backticks becomes `<code>`. */
const codeLine = (text: string): string => esc(text).replace(/`([^`]+)`/g, "<code>$1</code>");

/** This function sets the three forms from a recipe. A recipe with a pair uses the named pair, with its joint option. */
function fromRecipe(r: Recipe): void {
  if (r.pair !== undefined) return fromNamed(r.pair);
  packState = r.pack!;
  routeState = r.route!;
  laneState = { option: LANE_NONE, params: {} };
}

/** This function draws the buttons of the recipes, and marks the recipe of the forms. */
function renderRecipes(): void {
  byId("pg-recipes").innerHTML = RECIPES.map(
    (r) => `<button type="button" class="recipe${r.id === recipe ? " on" : ""}" data-recipe="${esc(r.id)}" aria-pressed="${r.id === recipe}"><span class="recipe-title">${esc(r.title)}</span><span class="recipe-about">${codeLine(r.about)}</span></button>`,
  ).join("");
}

let picked: Picked = { kind: "preset", id: PRESETS[0]!.id };
let mode: Picked["kind"] = "preset";
let packState: FormState;
let routeState: FormState;
let laneState: FormState;
/** The value is `true` when the worker compacts the layout after its route. */
let compact = false;

/** The two sides of a pair that have a form for each stage of the engine. */
type Side = "pack" | "route";

/** The files of the spaces of the engines. The browser gets a file only when a person opens the form of its stages. */
const SPACE_FILES: Readonly<Record<Side, () => Promise<unknown>>> = {
  pack: async () => (await import("../data/spaces/packing.json")).default.space,
  route: async () => (await import("../data/spaces/highways.json")).default.space,
};

/** The stage form of one side: the space of the engine, the config of the form and the stages that the last choice also changed. */
interface StageState {
  readonly space: StrategySpace;
  readonly config: StrategyConfig;
  readonly moved: readonly string[];
}

/** The stage form of each side. A side with no entry shows the form of one strategy. */
let stageStates: Partial<Record<Side, StageState>> = {};

/** This function gives the stage form of a side with a config, or with the point of the chosen strategy. A bad config gives the point too. */
async function stageStateOf(side: Side, text: string | null): Promise<StageState> {
  const space = (await SPACE_FILES[side]()) as StrategySpace;
  let config = firstConfig(space, (side === "pack" ? packState : routeState).option);
  if (text !== null) {
    try {
      const given = JSON.parse(text) as StrategyConfig;
      if (checkConfig(space, given).length === 0) config = given;
    } catch {
      // A bad config in the address gives the point of the strategy.
    }
  }
  return { space, config, moved: [] };
}

/** This function gives the form state of the joint option of a joint config. A config without the stage `lanes.mode` has no lane pass. */
function laneStateOf(joint: StrategyConfig): FormState {
  const c = joint.stages[`${LANE_ENGINE}.${LANE_STAGE}`];
  return c === undefined || c === null ? { option: LANE_NONE, params: {} } : stateOfConfig(splitConfig(joint, LANE_ENGINE), LANE_STAGE);
}

/** This function sets the two forms from a named pair of the joint space. */
function fromNamed(name: string): void {
  const joint = catalog.joint.named![name]!;
  packState = stateOfConfig(splitConfig(joint, "packing"), PACK_STAGE);
  routeState = stateOfConfig(splitConfig(joint, "highways"), ROUTE_STAGE);
  laneState = laneStateOf(joint);
}

/** This function reads the state of the page from the params of the address. They hold the input, and a named pair or a joint config. */
function readState(h: URLSearchParams): void {
  picked = parsePicked(catalog, h.get("input") ?? "") ?? { kind: "preset", id: PRESETS[0]!.id };
  mode = picked.kind;
  compact = h.get("compact") === "1";
  const pair = h.get("pair");
  const config = h.get("config");
  const first = RECIPES.find((r) => r.pair === undefined || named.includes(r.pair));
  if (pair !== null && named.includes(pair)) {
    fromNamed(pair);
    recipe = undefined;
  } else if (first !== undefined) {
    fromRecipe(first);
    recipe = first.id;
  } else fromNamed(DEFAULT_PAIR);
  if (config === null) return;
  recipe = undefined;
  try {
    const joint = JSON.parse(config) as StrategyConfig;
    if (checkConfig(catalog.joint, joint).length > 0) return;
    packState = stateOfConfig(splitConfig(joint, "packing"), PACK_STAGE);
    routeState = stateOfConfig(splitConfig(joint, "highways"), ROUTE_STAGE);
    laneState = laneStateOf(joint);
  } catch {
    // A bad config in the address gives the default pair.
  }
}

byId("playground").innerHTML = `
  <div class="panel">
    <h2 class="panel-title">1. The input</h2>
    <div id="pg-input"></div>
    <p class="hint" id="pg-size"></p>
  </div>
  <div class="panel">
    <h2 class="panel-title">2. A starting point <span class="count-note">optional</span></h2>
    <p class="hint">Each button sets steps 3, 4 and 5. Then change any option. You can also set each step yourself and skip this step.</p>
    <div id="pg-recipes" class="recipes"></div>
    <details class="more"><summary>Or start from a pair of the benchmark</summary>
    <label class="field wide"><span class="field-name">Pair</span><select id="pg-named"><option value="" disabled selected>A custom pair</option>${named.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join("")}</select></label>
    <p class="hint">The ${named.length} pairs: ${Object.keys(catalog.pack.named ?? {}).length} pack entries × ${catalog.routers.length} routers, and ${catalog.jointPairs.filter((j) => named.includes(j.pair)).length} joint pairs with lanes. The router list of step 4 also has ${catalog.openRouters.length} open routers that the benchmark does not race.${catalog.packWaiting.length > 0 ? ` These routers and ${catalog.packWaiting.length} strategies have no bench result: they are waiting for the first cover run.` : ""}</p>
    </details>
  </div>
  <div class="two">
    <div class="panel"><h2 class="panel-title">3. The packer <span class="count-note">packing ${esc(catalog.versions["packing"] ?? "")}</span></h2><div id="pg-pack" class="stage-form"></div></div>
    <div class="panel"><h2 class="panel-title">4. The router <span class="count-note">highways ${esc(catalog.versions["highways"] ?? "")}</span></h2><div id="pg-route" class="stage-form"></div></div>
  </div>
  <div class="panel"><h2 class="panel-title">5. The joint option <span class="count-note">lanes ${esc(catalog.lanes.version)}</span></h2>
    <p class="hint">A joint option packs again after the first route, with more space for the lanes of the routes. The strategy <code>${LANE_NONE}</code> packs and routes once.</p>
    <div id="pg-lane" class="stage-form"></div></div>
  <div class="panel"><h2 class="panel-title">6. After the route <span class="count-note">optional</span></h2>
    <label class="field check"><input type="checkbox" id="pg-compact" /><span class="field-name">Compact the layout</span></label>
    <p class="hint">The compaction moves the boxes and the routes together into the free room, and it keeps each crossing. A pair with lanes has the most room.</p></div>
  <div class="panel ids" id="pg-ids"></div>
  <div class="go">
    <button type="button" class="primary" id="pg-start">Pack and route</button>
    <button type="button" class="secondary" id="pg-stop" disabled>Stop</button>
    <span id="pg-status" class="hint" role="status" aria-live="polite"></span>
  </div>
  <div id="pg-result"></div>`;

/** This function draws the input picker and the size note. */
function renderInput(): void {
  byId("pg-input").innerHTML = pickerHtml(catalog, picked, Number.POSITIVE_INFINITY);
  renderSize();
}

function renderSize(): void {
  const n = boxesOf(catalog, picked);
  byId("pg-size").innerHTML =
    n > catalog.compareMaxBoxes
      ? `<span class="badge warn">Large</span> ${n} boxes. One pair can take some seconds, and <code>portfolio</code> takes the longest. <code>compare</code> takes up to ${catalog.compareMaxBoxes} boxes.`
      : `${n} boxes. <a href="compare.html#${esc(new URLSearchParams({ input: pickedText(picked) }).toString())}">Compare each pair on this input</a>.`;
}

/** This function gives the HTML of one side: the choice of the form, then the form of one strategy or the form of each stage. */
function sideHtml(side: Side, one: () => string): string {
  const s = stageStates[side];
  const button = (stages: boolean, label: string): string => `<button type="button" role="radio" data-side="${side}" data-stages="${stages}" aria-checked="${stages === (s !== undefined)}">${label}</button>`;
  const head = `<div class="seg" role="radiogroup" aria-label="The form of the ${side === "pack" ? "packer" : "router"}">${button(false, "One strategy")}${button(true, "Each stage")}</div>`;
  if (s === undefined) return head + one();
  const moved = s.moved.length === 0 ? "" : ` Your last choice also changed ${s.moved.map((m) => `<code>${esc(m)}</code>`).join(", ")}.`;
  return `${head}<p class="hint" role="status">The stages of <code>${esc(s.space.engine)}</code> ${esc(catalog.versions[s.space.engine] ?? "")}. A choice can change another stage, because some options do not fit together.${moved}</p>${stagesHtml(s.space, s.config, `${side}.stage.`)}`;
}

/** This function draws the forms from their states. */
function renderForms(): void {
  byId("pg-pack").innerHTML = sideHtml("pack", () => formHtml(catalog.pack, PACK_STAGE, packState, packFacts, PACK));
  byId("pg-route").innerHTML = sideHtml("route", () => formHtml(catalog.route, ROUTE_STAGE, routeState, routeFacts, ROUTE));
  byId("pg-lane").innerHTML = formHtml(laneForm, LANE_STAGE, laneState, laneFacts, LANE);
}

/** This function reads the state of one form from the page. The member form of a meta option has the prefix `<prefix>m.`. */
function readForm(root: HTMLElement, prefix: string): FormState | undefined {
  const select = [...root.querySelectorAll<HTMLSelectElement>("select[data-option]")].find((s) => s.dataset["option"] === prefix);
  if (select === undefined) return undefined;
  const fields = [...root.querySelectorAll<HTMLElement>("[data-form]")].find((f) => f.dataset["form"] === prefix);
  const params: Record<string, string | number | boolean> = {};
  // The fields belong to the option of the last draw. After a change of the option, the new option starts from its defaults.
  const same = fields?.dataset["of"] === select.value;
  for (const el of same ? (fields?.querySelectorAll<HTMLInputElement>("[data-p]") ?? []) : []) params[el.dataset["p"]!] = parseValue(el.dataset["kind"] ?? "", el.value, el.checked);
  const member = readForm(root, `${prefix}m.`);
  return { option: select.value, params, ...(member === undefined ? {} : { member }) };
}

/** One side of the pair of the forms: the entry for the worker, its config, the config id and the name of a named point. */
interface Part<T> {
  readonly entry: T;
  readonly config: StrategyConfig;
  readonly id: string;
  readonly name?: string;
}

/** The pair of the forms. The field `joint` is the config of the joint space, and it is absent when a side has its stage form. */
interface Current {
  readonly pack: Part<PackChoice>;
  readonly route: Part<RouterChoice>;
  readonly lane?: StrategyConfig;
  readonly joint?: StrategyConfig;
  /** The config of the forms of one strategy. The address holds it, also when a side has its stage form. */
  readonly base: StrategyConfig;
}

/** This function gives the config id and the name of a stage form. The id of the entry is `cfg-` and the config id, as in the records of the benchmark. */
function stagePart(s: StageState): { readonly id: string; readonly entryId: string; readonly name?: string } {
  const id = configId(s.space, s.config);
  const name = namedOf(s.space, s.config);
  return { id, entryId: `cfg-${id}`, ...(name === undefined ? {} : { name }) };
}

/** This function gives the pair of the forms, or the problems of their values. */
function current(): { readonly problems: string[]; readonly pair?: Current } {
  const packConfig = configOfState(catalog.pack, PACK_STAGE, packState);
  const routeConfig = configOfState(catalog.route, ROUTE_STAGE, routeState);
  const lane = laneState.option === LANE_NONE ? undefined : configOfState(catalog.lanes, LANE_STAGE, laneState);
  const { pack: ps, route: rs } = stageStates;
  const breaks = [
    ...checkConfig(catalog.pack, packConfig),
    ...checkConfig(catalog.route, routeConfig),
    ...(lane === undefined ? [] : checkConfig(catalog.lanes, lane)),
    ...(ps === undefined ? [] : checkConfig(ps.space, ps.config)),
    ...(rs === undefined ? [] : checkConfig(rs.space, rs.config)),
  ];
  if (breaks.length > 0) return { problems: breaks.map((b) => b.detail) };
  // A config without a joint option has no stage `lanes.mode`, as the pairs of the product.
  const base = joinConfigs(catalog.joint.engine, [packConfig, routeConfig, ...(lane === undefined ? [] : [lane])]);
  const onePack = (): Part<PackChoice> => {
    const { pack, packId } = packPart(catalog, packConfig);
    return { entry: pack, config: packConfig, id: packId };
  };
  const oneRoute = (): Part<RouterChoice> => {
    const { router, routeId } = routePart(catalog, routeConfig);
    return { entry: router, config: routeConfig, id: routeId };
  };
  const stagesPack = (s: StageState): Part<PackChoice> => {
    const { entryId, ...part } = stagePart(s);
    return { ...part, config: s.config, entry: { id: entryId, strategy: "config", options: {}, config: s.config } };
  };
  const stagesRoute = (s: StageState): Part<RouterChoice> => {
    const { entryId, ...part } = stagePart(s);
    return { ...part, config: s.config, entry: { id: entryId, router: "config", options: {}, config: s.config } };
  };
  return {
    problems: [],
    pair: {
      pack: ps === undefined ? onePack() : stagesPack(ps),
      route: rs === undefined ? oneRoute() : stagesRoute(rs),
      base,
      ...(lane === undefined ? {} : { lane }),
      ...(ps === undefined && rs === undefined ? { joint: base } : {}),
    },
  };
}

/** This function gives the config of the pair as JSON. With a stage form, the text has the config of each side in place of the joint config. */
const configText = (c: Current): string => JSON.stringify(c.joint ?? { pack: c.pack.config, route: c.route.config, ...(c.lane === undefined ? {} : { lanes: c.lane }) }, null, 2);

/** This function sets the two buttons of the run. A run and a bad config disable the start. */
function renderGo(good: boolean): void {
  byId<HTMLButtonElement>("pg-start").disabled = jobs.running || !good;
  byId<HTMLButtonElement>("pg-stop").disabled = !jobs.running;
}

/** This function shows the config ids of the chosen config, and writes it in the hash of the address. With `write` as `false`, the address stays. */
function renderIds(write = true): void {
  const { problems, pair: c } = current();
  const box = byId("pg-ids");
  renderGo(c !== undefined);
  if (c === undefined) {
    box.innerHTML = `<p class="problems">The config is not good: ${problems.map((p) => esc(p)).join("; ")}.</p>`;
    return;
  }
  const id = c.joint === undefined ? undefined : configId(catalog.joint, c.joint);
  const name = id === undefined ? undefined : namedById.get(id);
  const badge = name === undefined ? `<span class="badge">custom</span>` : `<span class="badge good">the pair ${esc(name)} of the benchmark</span>`;
  const part = (p: Part<{ readonly id: string }>): string => `<code>${esc(p.entry.id)}</code> · id <code>${esc(p.id)}</code>${p.name === undefined ? "" : ` · the named point <code>${esc(p.name)}</code>`}`;
  box.innerHTML = `<dl class="facts">
      ${id === undefined ? "" : `<dt>config id</dt><dd><code class="config-id">${esc(id)}</code> ${badge}</dd>`}
      <dt>packer</dt><dd>${part(c.pack)}</dd>
      <dt>router</dt><dd>${part(c.route)}</dd>
      <dt>joint option</dt><dd>${c.lane === undefined ? `<code>${LANE_NONE}</code>: one pack and one route` : `<code>${esc(laneState.option)}</code> · id <code>${esc(configId(catalog.lanes, c.lane))}</code>`}</dd>
    </dl>
    <details class="more"><summary>The config as JSON (<code>strategy-space/1</code>)</summary><pre class="code scroll-cue" tabindex="0" aria-label="The config">${esc(configText(c))}</pre>
    <button type="button" id="pg-copy">Copy the config</button></details>`;
  // The list has an entry for a custom pair. Without it, the list shows a pair that is not the pair of the forms, and a person cannot choose that pair.
  byId<HTMLSelectElement>("pg-named").value = name ?? "";
  if (!write) return;
  const h = new URLSearchParams({ input: pickedText(picked) });
  const pairName = name ?? namedById.get(configId(catalog.joint, c.base));
  if (pairName !== undefined) h.set("pair", pairName);
  else h.set("config", JSON.stringify(c.base));
  if (compact) h.set("compact", "1");
  for (const [side, s] of Object.entries(stageStates)) h.set(`${side}Stages`, JSON.stringify(s.config));
  history.replaceState(null, "", `#${h.toString()}`);
}

/** The choices of a run. The forms can change during the run, so the result uses these values. */
interface Asked {
  readonly picked: Picked;
  readonly compact: boolean;
}

const jobs = new JobWorker<Asked>(jointWorker, onMessage);

/** This function draws the result of one pair: the drawing, the joint measures, the hard breaks and the record. A compacted pair also has its layout before the compaction. */
function renderResult(asked: Asked, view: PairView, record: LayoutRecord, before?: { readonly view: PairView; readonly measures: Readonly<Record<string, number>> }): void {
  const m = record.measures;
  const pass = view.breaks["route.no-pass-through"] ?? 0;
  const rows = (o: Readonly<Record<string, number>>, keys: string[]): string =>
    keys.map((k) => `<tr><td><code>${esc(k)}</code></td><td class="num">${Number.isInteger(o[k]) ? o[k] : f3(o[k]!)}</td></tr>`).join("");
  const joint = Object.keys(m).filter((k) => k.startsWith("joint."));
  const others = Object.keys(m).filter((k) => !k.startsWith("joint.") && !k.startsWith("time."));
  const fact = (label: string, value: string, bad = false): string => `<div class="tile"><div class="tile-label">${label}</div><div class="tile-value${bad ? " bad" : ""}">${value}</div></div>`;
  byId("pg-result").innerHTML =
    view.skipped !== undefined
      ? `<p class="note">The pair <code>${esc(view.pair)}</code> skipped this input: ${esc(view.skipped)}</p>`
      : `<div class="result">
      ${before === undefined ? (asked.compact ? `<p class="note">The layout is above the limit of the compaction, or it has a form that the compaction does not take.</p>` : "") : beforeHtml(before.view, view, compactionText(before.measures, m))}
      <figure class="result-figure" id="pg-layout">${pairSvg(view, `The layout of ${view.pair}`, before?.view)}<figcaption><code>${esc(view.pair)}</code> on ${esc(byId("pg-status").dataset["input"] ?? "")}</figcaption></figure>
      <div class="tiles">
        ${fact("<code>joint.fill</code>", m["joint.fill"] === undefined ? "–" : f3(m["joint.fill"]))}
        ${fact("hard breaks", String(Object.values(view.breaks).reduce((s, v) => s + v, 0)), Object.keys(view.breaks).length > 0)}
        ${fact("pass-through", throughText(view), pass > 0)}
        ${fact("overflow", `${m["pack.overflow"] ?? 0} boxes, ${m["joint.overflow.edges"] ?? 0} edges`)}
        ${fact("crossings", crossingsText(m))}
        ${fact("time", `${Math.round(view.ms)} ms`)}
      </div>
      <p class="hint">The floor and the score compare a pair with the other pairs of the input. <a href="compare.html#${esc(new URLSearchParams({ input: pickedText(asked.picked) }).toString())}">Compare each pair</a> to see them.</p>
      ${Object.keys(view.breaks).length === 0 ? `<p class="dataline"><span class="badge good">No hard breaks</span></p>` : `<h3>The hard breaks</h3><table class="table"><tbody>${rows(view.breaks, Object.keys(view.breaks))}</tbody></table>`}
      <details class="more"><summary>Each measure (${joint.length + others.length})</summary><div class="scroll scroll-cue" tabindex="0" aria-label="Each measure"><table class="table"><tbody>${rows(m, [...joint, ...others])}</tbody></table></div></details>
      <details class="more"><summary>The record (<code>layout-record/1</code>)</summary><pre class="code scroll-cue" tabindex="0" aria-label="The record">${esc(JSON.stringify(record, null, 2))}</pre></details>
    </div>`;
}

function onMessage(m: WorkerMessage, asked: Asked): void {
  const status = byId("pg-status");
  if (m.type === "input") {
    status.dataset["input"] = `${shortId(m.input.id)} (${m.input.boxes} boxes, ${m.input.edges} edges, edge key ${m.input.edgeKey})`;
    status.textContent = `Packing and routing ${m.input.boxes} boxes…`;
  } else if (m.type === "pair") renderResult(asked, m.view, m.record, m.before);
  else if (m.type === "error") {
    finish();
    status.textContent = "";
    byId("pg-result").innerHTML = `<p class="problems">The run stopped: ${esc(m.message)}</p>`;
  } else {
    finish();
    status.textContent = `Done in ${(m.ms / 1000).toFixed(2)} s.`;
  }
}

function finish(): void {
  renderGo(current().pair !== undefined);
}

/** This function packs and routes the input with the chosen pair. */
function start(): void {
  const c = current().pair;
  const input = refOf(catalog, picked);
  if (c === undefined || input === undefined) return;
  byId("pg-status").textContent = "Making the input…";
  const lane = c.lane?.stages[LANE_STAGE];
  jobs.start({ picked, compact }, { input, packs: [c.pack.entry], routers: [c.route.entry], ...(lane === undefined || lane === null ? {} : { lane }), ...(compact ? { compact } : {}) });
  renderGo(true);
}

function stop(): void {
  jobs.stop();
  finish();
  byId("pg-status").textContent = "Stopped.";
}

const page = byId("playground");

/** This function copies the number of a slider to its number box, or the reverse. A log slider holds the log of the value. */
function syncNumber(el: HTMLInputElement): void {
  const row = el.closest(".num-pair");
  if (row === null) return;
  const slider = row.querySelector<HTMLInputElement>("input[type=range]")!;
  const box = row.querySelector<HTMLInputElement>("input[type=number]")!;
  const log = slider.dataset["log"] === "1";
  if (el === slider) {
    box.value = String(sliderNumber(Number(slider.value), { min: Number(box.min), max: Number(box.max), log, ...(box.step === "any" ? {} : { step: Number(box.step) }) }));
  } else {
    // An empty box and a 0 on a log scale have no position, so the slider stays.
    const position = sliderPosition(box.value, log);
    if (position !== undefined) slider.value = String(position);
  }
}

/** This function reads the two forms again. With `redraw`, it draws them again, so a changed option or condition shows its params. */
function update(redraw: boolean): void {
  packState = readForm(byId("pg-pack"), PACK) ?? packState;
  routeState = readForm(byId("pg-route"), ROUTE) ?? routeState;
  laneState = readForm(byId("pg-lane"), LANE) ?? laneState;
  if (redraw) renderForms();
  renderIds();
}

/** This function gives the side of a control of a stage form, or `undefined` for each other control. */
function stageSideOf(el: HTMLElement): Side | undefined {
  if (el.closest("[data-stage], [data-member], [data-add-member]") === null) return undefined;
  return el.closest("#pg-pack") !== null ? "pack" : "route";
}

/** This function gives the change of a control of a stage form. A slider gives the value of its number box. */
function changeOf(el: HTMLElement): StageChange | undefined {
  if (el.dataset["addMember"] !== undefined) return { kind: "add" };
  if (el.dataset["removeMember"] !== undefined) return { kind: "remove", member: Number(el.dataset["removeMember"]) };
  const stage = el.closest<HTMLElement>("[data-stage]")?.dataset["stage"];
  if (stage === undefined) return undefined;
  const block = el.closest<HTMLElement>("[data-member]")?.dataset["member"];
  const at = block === undefined ? { stage } : { stage, member: Number(block) };
  if (el.dataset["pick"] !== undefined) return { kind: "option", ...at, option: (el as HTMLSelectElement).value || null };
  const box = (el.dataset["p"] === undefined ? el.closest(".num-pair")?.querySelector<HTMLInputElement>("[data-p]") : (el as HTMLInputElement)) ?? undefined;
  if (box === undefined) return undefined;
  return { kind: "param", ...at, param: box.dataset["p"]!, value: parseValue(box.dataset["kind"] ?? "", box.value, box.checked) };
}

/** This function gives the config of a stage form its change. With `redraw`, it draws the forms again, so the options of the other stages show their new notes. */
function updateStages(side: Side, change: StageChange | undefined, redraw: boolean): void {
  const s = stageStates[side];
  if (s === undefined || change === undefined) return;
  const config = changeConfig(s.space, s.config, change);
  const moved = change.kind === "option" && change.member === undefined ? movedStages(s.space, s.config, config, change.stage) : [];
  stageStates = { ...stageStates, [side]: { ...s, config, moved } };
  if (redraw) renderForms();
  renderIds();
}

/** This function shows that a file of the site did not load, for example a space of an engine after a cut of the network. */
function showFault(fault: unknown): void {
  byId("pg-result").innerHTML = `<p class="problems">The page did not open the stages of the engine: ${esc(fault instanceof Error ? fault.message : String(fault))}</p>`;
}

/** The count of the changes of each stage form. A form that waits for its space stays closed when a newer change came. */
const opens: Record<Side, number> = { pack: 0, route: 0 };

/** The count of the reads of an address and of the starting points. An address that waits for a space stops when a newer one came. */
let reads = 0;

/** This function closes the two stage forms, also a form or an address that waits for a space. */
function closeStages(): void {
  reads++;
  opens.pack++;
  opens.route++;
  stageStates = {};
}

/** This function opens the stage form of a side, or goes back to the form of one strategy. */
async function setForm(side: Side, stages: boolean): Promise<void> {
  const mine = ++opens[side];
  if (stages === (stageStates[side] !== undefined)) return;
  if (stages) {
    // The address keeps the form of one strategy, so a bad value of that form goes back to its default.
    const [space, stage, state] = side === "pack" ? [catalog.pack, PACK_STAGE, packState] : [catalog.route, ROUTE_STAGE, routeState];
    if (checkConfig(space, configOfState(space, stage, state)).length > 0) {
      if (side === "pack") packState = { option: state.option, params: {} };
      else routeState = { option: state.option, params: {} };
    }
    const next = await stageStateOf(side, null);
    if (mine !== opens[side]) return;
    stageStates = { ...stageStates, [side]: next };
  } else {
    const { [side]: _, ...rest } = stageStates;
    stageStates = rest;
  }
  renderForms();
  renderIds();
}

page.addEventListener("input", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.type === "range" || t.type === "number") {
    syncNumber(t);
    const side = stageSideOf(t);
    if (side === undefined) update(false);
    else updateStages(side, changeOf(t), false);
  }
});

page.addEventListener("change", (e) => {
  const t = e.target as HTMLElement;
  if (t.id === "pg-compact") {
    compact = (t as HTMLInputElement).checked;
    renderIds();
    return;
  }
  if (t.id === "pg-named") {
    fromNamed((t as HTMLSelectElement).value);
    closeStages();
    recipe = undefined;
    renderRecipes();
    renderForms();
    renderIds();
    return;
  }
  if (t.closest("#pg-input") !== null) {
    picked = readPicker(byId("pg-input"), mode, picked.kind === "preset" ? picked.id : PRESETS[0]!.id);
    renderSize();
    renderIds();
    return;
  }
  if (t.closest(".stage-form") !== null) {
    if (recipe !== undefined) {
      recipe = undefined;
      renderRecipes();
    }
    const side = stageSideOf(t);
    if (side !== undefined) return updateStages(side, changeOf(t), t.tagName === "SELECT" || (t as HTMLInputElement).type === "checkbox");
    update(t.tagName === "SELECT" || (t as HTMLInputElement).type === "checkbox");
  }
});

page.addEventListener("click", (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>("button");
  if (t === null) return;
  const d = t.dataset;
  if (t.id === "pg-start") return start();
  if (d["recipe"] !== undefined) {
    const r = RECIPES.find((x) => x.id === d["recipe"]);
    if (r === undefined) return;
    fromRecipe(r);
    closeStages();
    recipe = r.id;
    renderRecipes();
    renderForms();
    renderIds();
    return;
  }
  if (t.id === "pg-stop") return stop();
  if (d["side"] !== undefined) return void setForm(d["side"] as Side, d["stages"] === "true").catch(showFault);
  const side = stageSideOf(t);
  if (side !== undefined) return updateStages(side, changeOf(t), true);
  if (t.id === "pg-copy") {
    const c = current().pair;
    if (c !== undefined) void copyText(t as HTMLButtonElement, configText(c));
    return;
  }
  if (d["inputMode"] !== undefined) {
    mode = d["inputMode"] as Picked["kind"];
    if (mode === "preset" && picked.kind !== "preset") picked = { kind: "preset", id: PRESETS[0]!.id };
    if (mode === "corpus" && picked.kind !== "corpus") picked = { kind: "corpus", id: catalog.inputs.find((r) => r.boxes >= 10)?.id ?? "" };
    if (mode === "build" && picked.kind !== "build") picked = readPicker(byId("pg-input"), "build", "");
    renderInput();
    renderIds();
  } else if (d["preset"] !== undefined) {
    picked = { kind: "preset", id: d["preset"] };
    renderInput();
    renderIds();
  }
});

/** This function draws the state of an address and starts its pair. The stage forms of the address wait for the spaces of their engines. */
async function openAddress(params: URLSearchParams): Promise<void> {
  if (jobs.running) stop();
  closeStages();
  const mine = reads;
  readState(params);
  const sides = (["pack", "route"] as const).flatMap((side) => {
    const text = params.get(`${side}Stages`);
    return text === null ? [] : [{ side, text }];
  });
  if (sides.length > 0) recipe = undefined;
  // The page draws its forms before it waits. So a file that does not load leaves a page with forms.
  renderInput();
  renderRecipes();
  renderForms();
  byId<HTMLInputElement>("pg-compact").checked = compact;
  try {
    for (const { side, text } of sides) {
      const next = await stageStateOf(side, text);
      if (mine !== reads) return;
      stageStates = { ...stageStates, [side]: next };
    }
  } catch (fault) {
    if (mine !== reads) return;
    // The forms do not hold the pair of the address. The address stays, so a new load of the page can open that pair.
    stageStates = {};
    renderIds(false);
    throw fault;
  }
  if (sides.length > 0) renderForms();
  renderIds();
  start();
}

// The page starts the pair of its address at once. A link to another pair in the same tab starts that pair.
followAddress((params) => void openAddress(params).catch(showFault));
