// The page "Compare all pairs": one input, each chosen packer with each chosen router, side by side and in the order of the benchmark.
import { marked } from "marked";
import aboutText from "../content/compare.md?raw";
import { followAddress } from "./address.ts";
import { exceptionNote, skipNote, skipTag, skipText, VARIANT_TEXT, type JointPair, type PackChoice, type RouterChoice } from "./catalog.ts";
import { initBuild, initTheme } from "./chrome.ts";
import { compareCountsHtml } from "./compare-counts.ts";
import runCounts from "virtual:compare-counts";
import { agreementOf, CHOICES_KEY, parseChoices, type Question, questionOf, type StoredChoice, weightsOf, withChoice } from "./choices.ts";
import { pairSvg } from "./draw.ts";
import { BENCHMARK, choiceOf, DEFAULT_SPACING, neatLeaders, OBJECTIVE_CHOICES, objectiveOf, type ObjectiveChoice, rankViews, registryOf, SPACING_RANGE, spacingOf } from "./objectives.ts";
import type { LayoutRecord } from "@mark1russell7/layout-contract";
import { boxesOf, parsePicked, pickedText, pickerHtml, PRESETS, readPicker, refOf, shortId, type Picked } from "./inputs.ts";
import { JobWorker, jointWorker } from "./job-worker.ts";
import { catalog } from "./joint-catalog.ts";
import { crossingsText, throughText, type PairView, type RankView, type WorkerMessage } from "./protocol.ts";
import { readStored } from "./stored.ts";
import "./style.css";
import { byId, esc, f3, pct } from "./ui.ts";

initTheme();
initBuild();
byId("about").innerHTML = marked.parse(aboutText, { async: false });

const root = byId("compare");
const packs: readonly PackChoice[] = [...catalog.benchPacks, ...catalog.extraPacks];
const routers: readonly RouterChoice[] = catalog.routers.map((r) => ({ id: r, router: r, options: {} }));
const onPacks = new Set(packs.map((p) => p.id));
const onRouters = new Set(routers.map((r) => r.id));
/** The lane pairs of L13, the iteration pairs of L11 and the optimizer pairs. Each one has a fixed pack entry and router, so a chip turns on one pair. */
const joints: readonly JointPair[] = catalog.jointPairs;
const jointOf = new Map(joints.map((j) => [j.pair, j]));
const onJoints = new Set(joints.map((j) => j.pair));
let picked: Picked = { kind: "preset", id: PRESETS[0]!.id };
let mode: Picked["kind"] = "preset";
/** The objective that gives the order of the cards, and the spacing of the objective `spacing`. A change ranks the finished pairs again, with no new run. */
let choice: ObjectiveChoice = choiceOf(BENCHMARK);
let spacing = DEFAULT_SPACING;
/** The measures of the objectives, and the choices of the reader from the store of the browser. */
const registry = registryOf(catalog.measures);
let choices: readonly StoredChoice[] = parseChoices(readStored(CHOICES_KEY));
let learned = weightsOf(choices, registry);
/** The question on the page, or `undefined` when the panel asks nothing. */
let question: Question | undefined;

/** This function reads the state of the page from the params of the address: the input, the packers and the routers. A param that is absent gives its default. */
function readState(h: URLSearchParams): void {
  const p = parsePicked(catalog, h.get("input") ?? "");
  picked = p !== undefined && boxesOf(catalog, p) <= catalog.compareMaxBoxes ? p : { kind: "preset", id: PRESETS[0]!.id };
  mode = picked.kind;
  choice = choiceOf(h.get("objective"));
  spacing = spacingOf(h.get("spacing"));
  const list = (key: string, all: Set<string>, ids: readonly string[]): void => {
    const v = h.get(key)?.split(",") ?? ids;
    all.clear();
    for (const id of v) if (ids.includes(id)) all.add(id);
  };
  list("packs", onPacks, packs.map((p) => p.id));
  list("routers", onRouters, routers.map((r) => r.id));
  list("joint", onJoints, joints.map((j) => j.pair));
}

/** This function writes the state of the page in the hash of the address, so a link opens the same compare. */
function writeHash(): void {
  const h = new URLSearchParams({ input: pickedText(picked) });
  if (onPacks.size !== packs.length) h.set("packs", [...onPacks].join(","));
  if (onRouters.size !== routers.length) h.set("routers", [...onRouters].join(","));
  if (onJoints.size !== joints.length) h.set("joint", [...onJoints].join(","));
  if (choice.id !== BENCHMARK) h.set("objective", choice.id);
  if (choice.id === "spacing") h.set("spacing", String(spacing));
  history.replaceState(null, "", `#${h.toString()}`);
}

/**
 * This function gives the tag of a pack entry with no bench result.
 * The entry is an exception, or its strategy waits for the first cover run.
 * Or the newest run skipped each of its inputs, or the entry is newer than that run.
 * Each other entry has no tag.
 */
function resultTag(strategy: string, id: string): string {
  const exception = catalog.packExceptions[strategy];
  if (exception !== undefined) return ` <span class="tag" title="${esc(exception.reason)}">no joint input</span>`;
  if (catalog.packWaiting.includes(strategy)) return ` <span class="tag" title="This strategy has no bench result at this time. You can run it here on one input.">waiting for the first cover run</span>`;
  const skip = catalog.packSkips.find((s) => s.id === id);
  if (skip !== undefined) return ` <span class="tag" title="${esc(skipText(skip))}">${esc(skipTag(skip))}</span>`;
  if (catalog.packNoResult.includes(id)) return ` <span class="tag" title="The newest published run does not hold this entry. You can run it here on one input.">no result in the newest run</span>`;
  return "";
}

/** This function gives the chips of the packers: one group for each strategy of `packing`. A strategy with no bench result has a tag. */
function packChips(): string {
  const strategies = Object.keys(catalog.about.packing);
  return strategies
    .map((s) => {
      const entries = packs.filter((p) => p.strategy === s);
      const chips = entries
        .map((p) => `<button type="button" class="chip${onPacks.has(p.id) ? " on" : ""}" data-pack="${esc(p.id)}" aria-pressed="${onPacks.has(p.id)}">${esc(p.id)}${resultTag(p.strategy, p.id)}</button>`)
        .join("");
      return `<div class="strategy-row"><span class="strategy-name" title="${esc(catalog.about.packing[s] ?? "")}"><code>${esc(s)}</code></span><div class="chips">${chips}</div></div>`;
    })
    .join("");
}

/** This function gives the chips of the routers. */
function routerChips(): string {
  return routers
    .map((r) => `<button type="button" class="chip${onRouters.has(r.id) ? " on" : ""}" data-router="${esc(r.id)}" aria-pressed="${onRouters.has(r.id)}" title="${esc(catalog.about.highways[r.router] ?? "")}">${esc(r.id)}</button>`)
    .join("");
}

/** This function gives the name of the variant of a joint pair, for example `lanes-sides2`. */
function variantOf(j: JointPair): string {
  return j.lane?.variant.name ?? j.iter?.variant.name ?? j.optimize?.id.split(".")[0] ?? "";
}

/** This function gives the pack entry and the router of the base pair of a joint pair. */
function baseOf(j: JointPair): { readonly pack: string; readonly router: string } {
  const e = j.lane ?? j.iter ?? j.optimize;
  return { pack: e?.pack ?? "", router: e?.router ?? "" };
}

/** This function gives the chips of the joint pairs: one group for each variant. */
function jointChips(): string {
  const variants = [...new Set(joints.map(variantOf))];
  return variants
    .map((v) => {
      const chips = joints
        .filter((j) => variantOf(j) === v)
        .map((j) => {
          const b = baseOf(j);
          return `<button type="button" class="chip${onJoints.has(j.pair) ? " on" : ""}" data-joint="${esc(j.pair)}" aria-pressed="${onJoints.has(j.pair)}" title="${esc(j.pair)}">${esc(b.pack)} + ${esc(b.router)}</button>`;
        })
        .join("");
      return `<div class="strategy-row"><span class="strategy-name" title="${esc(VARIANT_TEXT[v] ?? "")}"><code>${esc(v)}</code></span><div class="chips">${chips}</div></div>`;
    })
    .join("");
}

/** This function draws the control of the objective: one button for each choice, the spacing control and the line that tells the order. */
function renderObjective(): void {
  const { min, max, step } = SPACING_RANGE;
  const buttons = OBJECTIVE_CHOICES.map((c) => `<button type="button" data-objective="${esc(c.id)}" aria-pressed="${c.id === choice.id}">${esc(c.label)}</button>`).join("");
  const slider = `<label><input type="range" id="spacing" min="${min}" max="${max}" step="${step}" value="${spacing}" aria-label="The spacing in layout units"> <output id="spacing-value">${spacing}</output></label>`;
  byId("objective").innerHTML = `Best by: ${buttons}${choice.id === "spacing" ? slider : ""}`;
  byId("objective-note").innerHTML = marked.parseInline(choice.note, { async: false });
}

/** This function draws the panel "Which layout is better?": the question, the weights of the choices and the named objective that agrees most. */
function renderChoose(): void {
  const side = (s: Question["left"], name: string): string => {
    const view = views.get(s.pair);
    return `<div class="choose-side">${view === undefined ? "" : pairSvg(view, `The ${name} layout`)}</div>`;
  };
  const ask =
    question === undefined
      ? `<p class="hint">${!jobs.alive || jobs.running ? "The questions start after the compare." : "No two layouts of this input tell more about your weights. Try another input."}</p>`
      : `<div class="choose-pair">${side(question.left, "left")}${side(question.right, "right")}</div>
        <div class="filter choose-buttons"><button type="button" data-pick-side="a">The left one</button><button type="button" data-pick-side="tie">They are equal</button><button type="button" data-pick-side="b">The right one</button></div>`;
  const rows = [...learned.weights]
    .sort((x, y) => y.weight - x.weight)
    .map((w) => `<tr><td><code>${esc(w.term.measure)}</code></td><td class="num">${pct(w.weight)}</td><td class="num">${pct(w.low)} to ${pct(w.high)}</td><td class="num">${w.told}</td></tr>`)
    .join("");
  const best = agreementOf(choices, spacing, registry)[0];
  const nearest = best?.share === undefined ? "" : `<p class="hint">The objective <strong>${esc(best.choice.label)}</strong> agrees with ${best.agree} of ${best.agree + best.disagree} choices (${pct(best.low)} to ${pct(best.high)}).</p>`;
  const table =
    choices.length === 0
      ? ""
      : `<div class="scroll scroll-cue" tabindex="0" aria-label="The weight of each measure"><table class="table"><thead><tr><th>Measure</th><th class="num">Your weight</th><th class="num">95% interval</th><th class="num">Choices</th></tr></thead><tbody>${rows}</tbody></table></div>${nearest}
        <div class="filter"><button type="button" data-forget="choices">Forget my choices</button></div>`;
  byId("choose-body").innerHTML = `${ask}${table}`;
  byId("choose-count").textContent = choices.length === 0 ? "" : `(${choices.length} ${choices.length === 1 ? "choice" : "choices"})`;
}

/** This function keeps the choices in the browser, and learns the weights again. A browser that refuses the store keeps them until the page closes. */
function setChoices(next: readonly StoredChoice[]): void {
  choices = next;
  learned = weightsOf(choices, registry);
  try {
    localStorage.setItem(CHOICES_KEY, JSON.stringify(choices));
  } catch {
    // The store is full or the browser does not permit it. The choices of this visit still count.
  }
  ask();
  if (choice.learned === true) reorder();
}

/** This function makes the next question from the finished pairs, and draws the panel. */
function ask(): void {
  question = jobs.running ? undefined : questionOf({ input: pickedText(asked), ranks: benchmarkRanks, records, registry }, choices);
  renderChoose();
}

/** This function draws the leader of each definition of neat, with the measures that the definitions read. */
function renderNeat(): void {
  const leaders = jobs.running ? [] : neatLeaders(benchmarkRanks, records, registry);
  const pairs = new Set(leaders.map((l) => l.pair)).size;
  byId("neat-count").textContent = leaders.length === 0 ? "" : pairs === 1 ? "(one layout leads each definition)" : `(${pairs} different leaders)`;
  const cell = (pair: string, id: string, digits: number): string => `<td class="num">${records.get(pair)?.measures[id]?.toFixed(digits) ?? "–"}</td>`;
  const rows = leaders
    .map((l) => `<tr><td><button type="button" class="chip" data-objective="${esc(l.choice.id)}">${esc(l.choice.label)}</button></td><td><code>${esc(l.pair)}</code>${l.equal > 1 ? ` <span class="tag">${l.equal} equal</span>` : ""}</td>${cell(l.pair, "route.ink", 0)}${cell(l.pair, "route.crossings.pairs", 0)}${cell(l.pair, "route.clearance.mean", 1)}${cell(l.pair, "route.bends", 1)}<td class="num">${l.highlight === undefined ? "–" : `#${l.highlight}`}</td></tr>`)
    .join("");
  byId("neat-body").innerHTML =
    leaders.length === 0
      ? `<p class="hint">The leaders show after the compare.</p>`
      : `<div class="scroll scroll-cue" tabindex="0" aria-label="The numbers of each definition"><table class="table"><thead><tr><th>Definition</th><th>Leader</th><th class="num">Drawn line</th><th class="num">Crossings</th><th class="num">Clearance</th><th class="num">Bends</th><th class="num">Pressed box</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

/** The cost of a joint pair in pairs without lanes. A lane pass packs and routes again, and an iteration chain has up to 3 rounds. */
const JOINT_COST = 3;

/** This function gives an estimate of the time of a compare, from the times in Node of `docs/SITE.md`. A pair takes 6 ms on 10 boxes, and 48 ms on 100 boxes. */
function estimate(pairs: number, boxes: number): string {
  const ms = pairs * (5 + 0.0045 * boxes * boxes);
  return ms < 1500 ? "approximately 1 second" : `approximately ${Math.round(ms / 1000)} seconds`;
}

/** This function sets the two buttons of the compare. A run and a setup with no pair disable the start. */
function renderGo(): void {
  byId<HTMLButtonElement>("start").disabled = jobs.running || onPacks.size * onRouters.size + onJoints.size === 0;
  byId<HTMLButtonElement>("stop").disabled = !jobs.running;
}

/** This function draws the setup panel: the input, the packers, the routers and the start button. */
function renderSetup(): void {
  const plain = onPacks.size * onRouters.size;
  const pairs = plain + onJoints.size;
  const boxes = boxesOf(catalog, picked);
  byId("setup-input").innerHTML = pickerHtml(catalog, picked, catalog.compareMaxBoxes);
  byId("setup-packs").innerHTML = packChips();
  byId("setup-routers").innerHTML = routerChips();
  byId("setup-joints").innerHTML = jointChips();
  byId("setup-count").innerHTML = `<strong>${onPacks.size}</strong> packers × <strong>${onRouters.size}</strong> routers + <strong>${onJoints.size}</strong> joint pairs = <strong>${pairs}</strong> pairs on ${boxes} boxes, ${estimate(plain + JOINT_COST * onJoints.size, boxes)}.`;
  renderGo();
}

root.innerHTML = `
  <div class="panel setup">
    <h2 class="panel-title">1. The input</h2>
    <div id="setup-input"></div>
    <p class="hint">The full compare takes inputs of up to ${catalog.compareMaxBoxes} boxes. An input of 1000 boxes takes minutes for all the pairs, so <a href="playground.html">the playground</a> runs it one pair at a time.</p>
    <h2 class="panel-title">2. The packers <span class="count-note">(${packs.length})</span></h2>
    <div class="filter"><button type="button" data-all="packs">All</button><button type="button" data-bench="packs">Default bench</button><button type="button" data-none="packs">None</button></div>
    <div id="setup-packs" class="strategy-rows"></div>
    ${exceptionNote(catalog.packExceptions)}
    ${skipNote(catalog.packSkips)}
    <h2 class="panel-title">3. The routers <span class="count-note">(${routers.length})</span></h2>
    <div class="filter"><button type="button" data-all="routers">All</button><button type="button" data-none="routers">None</button></div>
    <div id="setup-routers" class="chips"></div>
    ${compareCountsHtml(runCounts)}
    <h2 class="panel-title">4. The joint pairs <span class="count-note">(${joints.length}: ${joints.filter((j) => j.kind === "lanes").length} lane pairs, ${joints.filter((j) => j.kind === "iter").length} iteration pairs, ${joints.filter((j) => j.kind === "optimize").length} optimizer pairs)</span></h2>
    <p class="hint">A joint pair packs, routes, then packs again with more space where the routes are crowded. Each chip is one pack entry and one router.</p>
    <div class="filter"><button type="button" data-all="joint">All</button><button type="button" data-none="joint">None</button></div>
    <div id="setup-joints" class="strategy-rows"></div>
    <div class="go">
      <button type="button" class="primary" id="start">Start the compare</button>
      <button type="button" class="secondary" id="stop" disabled>Stop</button>
      <span id="setup-count" class="hint"></span>
    </div>
  </div>
  <div id="status" class="status" role="status" aria-live="polite"></div>
  <div id="summary" class="tiles"></div>
  <div class="filter view-filter" id="objective" role="group" aria-label="The objective"></div>
  <p id="objective-note" class="hint"></p>
  <details class="more" id="neat">
    <summary>Which layout is the neatest? <span id="neat-count" class="count-note"></span></summary>
    <p class="hint">Neat has more than one meaning. Each row is one definition and its best layout. Press a row name to order the cards by it.</p>
    <div id="neat-body"><p class="hint">The leaders show after the compare.</p></div>
  </details>
  <details class="more" id="choose">
    <summary>Which layout is better? <span id="choose-count" class="count-note"></span></summary>
    <p class="hint">Pick the better drawing. Your choices give the weights of the objective <strong>Yours</strong>. They stay in your browser, and a link does not hold them.</p>
    <div id="choose-body"></div>
  </details>
  <div class="filter view-filter" id="show" hidden>Show:
    <button type="button" data-show="all" aria-pressed="true">All</button>
    <button type="button" data-show="floor" aria-pressed="false">Reach the floor</button>
    <button type="button" data-show="miss" aria-pressed="false">Miss the floor</button>
    <button type="button" data-show="skip" aria-pressed="false">Skipped</button>
  </div>
  <ol id="cards" class="pair-cards"></ol>`;

const jobs = new JobWorker<Picked>(jointWorker, onMessage);
let views = new Map<string, PairView>();
/** The ranks of the benchmark, as the worker gives them, and the ranks of the chosen objective. */
let benchmarkRanks: readonly RankView[] = [];
let ranks: readonly RankView[] = [];
let records = new Map<string, LayoutRecord>();
let cards = new Map<string, HTMLLIElement>();
let started = 0;
/** The input of the pairs on the page. The setup can show another input before the next start. */
let asked: Picked = picked;
let frame = 0;

/** This function gives the verdict of a pair: it reaches the floor, it misses it, or it skipped. */
function verdictOf(rank: RankView | undefined, view: PairView): "floor" | "miss" | "skip" {
  if (view.skipped !== undefined || rank === undefined || rank.rank === undefined) return "skip";
  return rank.misses === 0 ? "floor" : "miss";
}

const VERDICT_TEXT = { floor: "reaches the floor", miss: "misses the floor", skip: "skipped" } as const;
const VERDICT_BADGE = { floor: "good", miss: "bad", skip: "warn" } as const;

/** This function gives the HTML of the card of one pair, without its rank. Each value goes through `esc` or is a number. */
function cardHtml(view: PairView): string {
  const m = view.measures;
  const pass = view.breaks["route.no-pass-through"] ?? 0;
  const others = Object.entries(view.breaks).filter(([k]) => k !== "route.no-pass-through");
  const j = jointOf.get(view.pair);
  // The joint space has no config of an optimizer pair, so its card opens the base pair.
  const opens = j?.optimize === undefined ? view.pair : `${view.pack}+${view.router}`;
  const href = `playground.html#${new URLSearchParams({ input: pickedText(asked), pair: opens }).toString()}`;
  const variant = j === undefined ? "" : ` <span class="tag">${esc(variantOf(j))}</span>`;
  const head = `<div class="pc-head"><span class="pc-rank">–</span><span class="pc-name"><code>${esc(view.pack)}</code> + <code>${esc(view.router)}</code>${variant}</span><span class="badge pc-verdict"></span></div>`;
  if (view.skipped !== undefined) return `${head}<p class="pc-skip">${esc(view.skipped)}</p>`;
  return `${head}${pairSvg(view, `The layout of ${view.pair}`)}
    <dl class="facts pc-facts">
      <dt>score</dt><dd class="pc-score">–</dd>
      <dt>hard count</dt><dd class="pc-hard">–</dd>
      <dt><code>joint.fill</code></dt><dd>${m["joint.fill"] === undefined ? "–" : f3(m["joint.fill"])}</dd>
      <dt>pass-through</dt><dd class="${pass > 0 ? "bad" : ""}">${throughText(view)}</dd>
      <dt>overflow</dt><dd>${m["pack.overflow"] ?? 0} boxes, ${m["joint.overflow.edges"] ?? 0} edges</dd>
      <dt>crossings</dt><dd>${crossingsText(m)}</dd>
      <dt>time</dt><dd>${Math.round(view.ms)} ms</dd>
    </dl>
    ${others.length === 0 ? "" : `<p class="pc-breaks">Other hard breaks: ${others.map(([k, v]) => `<code>${esc(k)}</code> ${v}`).join(", ")}</p>`}
    <a class="pc-open" href="${esc(href)}">${j?.optimize === undefined ? "Open in the playground" : "Open the base pair in the playground"}</a>`;
}

/** This function sets the rank, the verdict, the score and the hard count of a card. It writes text only. */
function updateCard(li: HTMLLIElement, view: PairView, rank: RankView | undefined): void {
  const verdict = verdictOf(rank, view);
  li.dataset["verdict"] = verdict;
  li.className = `pair-card ${verdict}`;
  const set = (sel: string, text: string, cls?: string): void => {
    const el = li.querySelector<HTMLElement>(sel);
    if (el === null) return;
    el.textContent = text;
    if (cls !== undefined) el.className = cls;
  };
  set(".pc-rank", rank?.rank === undefined ? "–" : `#${rank.rank}`);
  set(".pc-verdict", VERDICT_TEXT[verdict], `badge pc-verdict ${VERDICT_BADGE[verdict]}`);
  set(".pc-score", f3(rank?.score ?? 0));
  set(".pc-hard", String(rank?.hard ?? 0), `pc-hard${(rank?.hard ?? 0) > 0 ? " bad" : ""}`);
}

/** This function puts the cards in the order of the ranks, and refreshes the rank, the verdict and the score of each card. */
function reorder(): void {
  frame = 0;
  ranks = rankViews(benchmarkRanks, records, objectiveOf(choice, spacing, learned), catalog.measures);
  const list = byId("cards");
  const byPair = new Map(ranks.map((r) => [r.pair, r]));
  const order = [...ranks.map((r) => r.pair).filter((p) => cards.has(p)), ...[...cards.keys()].filter((p) => !byPair.has(p))];
  for (const pair of order) {
    const li = cards.get(pair)!;
    const view = views.get(pair)!;
    const rank = byPair.get(pair);
    if (li.childElementCount === 0) li.innerHTML = cardHtml(view);
    const key = `${rank?.rank}:${rank?.misses}:${rank?.score}:${rank?.hard}`;
    if (li.dataset["key"] !== key) {
      li.dataset["key"] = key;
      updateCard(li, view, rank);
    }
    if (list.lastElementChild !== li) list.appendChild(li);
  }
  applyShow();
  renderSummary();
}

let show = "all";
function applyShow(): void {
  for (const li of cards.values()) li.hidden = show !== "all" && li.dataset["verdict"] !== show;
}

/** This function draws the tiles of the summary: the best pair, the counts of the verdicts and the time. */
function renderSummary(): void {
  const counts = { floor: 0, miss: 0, skip: 0 };
  for (const li of cards.values()) counts[(li.dataset["verdict"] ?? "skip") as keyof typeof counts]++;
  const best = ranks.find((r) => r.rank === 1);
  const tile = (label: string, value: string, hint: string): string => `<div class="tile"><div class="tile-label">${label}</div><div class="tile-value">${value}</div><div class="tile-hint">${hint}</div></div>`;
  byId("summary").innerHTML = [
    tile("Best pair", best === undefined ? "–" : `<code>${esc(best.pair)}</code>`, best === undefined ? "" : choice.id === BENCHMARK ? `score ${f3(best.score)}` : `by the objective ${esc(choice.label)}`),
    tile("Reach the floor", String(counts.floor), "the lowest hard count"),
    tile("Miss the floor", String(counts.miss), "a higher hard count"),
    tile("Skipped", String(counts.skip), "the packer or the router does not support the input"),
  ].join("");
}

function onMessage(m: WorkerMessage): void {
  const status = byId("status");
  if (m.type === "input") {
    status.dataset["input"] = `${shortId(m.input.id)}: ${m.input.boxes} boxes, ${m.input.edges} edges, edge key ${m.input.edgeKey}`;
    return;
  }
  if (m.type === "error") {
    finish();
    status.innerHTML = `<p class="problems">The compare stopped: ${esc(m.message)}</p>`;
    return;
  }
  if (m.type === "done") {
    finish();
    status.innerHTML = `<p class="dataline"><span class="badge good">Done</span> ${cards.size} pairs in ${(m.ms / 1000).toFixed(1)} s · ${esc(status.dataset["input"] ?? "")}</p>`;
    return;
  }
  views.set(m.view.pair, m.view);
  if (!cards.has(m.view.pair)) {
    const li = document.createElement("li");
    li.className = "pair-card";
    cards.set(m.view.pair, li);
  }
  benchmarkRanks = m.ranks;
  records.set(m.view.pair, m.record);
  const s = ((performance.now() - started) / 1000).toFixed(1);
  status.innerHTML = `<div class="progress-line"><progress max="${m.total}" value="${m.done}"></progress><span>${m.done} of ${m.total} pairs · ${s} s · ${esc(status.dataset["input"] ?? "")}</span></div>`;
  if (frame === 0) frame = requestAnimationFrame(reorder);
}

/** This function sets the buttons after the end of a job. */
function finish(): void {
  renderGo();
  if (frame !== 0) cancelAnimationFrame(frame);
  reorder();
  renderNeat();
  ask();
}

/** This function starts a compare of the chosen pairs on the chosen input. */
function start(): void {
  picked = readPicker(byId("setup-input"), mode, picked.kind === "preset" ? picked.id : PRESETS[0]!.id);
  const input = refOf(catalog, picked);
  if (input === undefined) return;
  writeHash();
  views = new Map();
  records = new Map();
  benchmarkRanks = [];
  ranks = [];
  cards = new Map();
  byId("cards").innerHTML = "";
  byId("show").hidden = false;
  started = performance.now();
  asked = picked;
  byId("status").innerHTML = `<p class="dataline">Making the input…</p>`;
  const chosen = joints.filter((j) => onJoints.has(j.pair));
  const lanes = chosen.flatMap((j) => (j.lane === undefined ? [] : [j.lane]));
  const iterate = chosen.flatMap((j) => (j.iter === undefined ? [] : [j.iter]));
  const optimized = chosen.flatMap((j) => (j.optimize === undefined ? [] : [j.optimize]));
  jobs.start(picked, { input, packs: packs.filter((p) => onPacks.has(p.id)), routers: routers.filter((r) => onRouters.has(r.id)), lanes, iterate, optimized });
  renderGo();
  renderNeat();
  ask();
}

/** This function stops the job: it ends the worker. The next start makes a new worker. */
function stop(): void {
  jobs.stop();
  finish();
  byId("status").innerHTML = `<p class="dataline"><span class="badge warn">Stopped</span> ${cards.size} pairs done.</p>`;
}

/** This function gives the set of the chosen ids of a chip list: `packs`, `routers` or `joint`. */
function setOf(list: string): Set<string> {
  return list === "packs" ? onPacks : list === "routers" ? onRouters : onJoints;
}

/** This function gives each id of a chip list. */
function idsOf(list: string): readonly string[] {
  return list === "packs" ? packs.map((p) => p.id) : list === "routers" ? routers.map((r) => r.id) : joints.map((j) => j.pair);
}

root.addEventListener("click", (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>("button");
  if (t === null) return;
  const d = t.dataset;
  if (t.id === "start") return start();
  if (t.id === "stop") return stop();
  if (d["inputMode"] !== undefined) {
    picked = readPicker(byId("setup-input"), mode, picked.kind === "preset" ? picked.id : PRESETS[0]!.id);
    mode = d["inputMode"] as Picked["kind"];
    if (mode === "preset" && picked.kind !== "preset") picked = { kind: "preset", id: PRESETS[0]!.id };
    if (mode === "corpus" && picked.kind !== "corpus") picked = { kind: "corpus", id: catalog.inputs.find((r) => r.boxes <= catalog.compareMaxBoxes && r.boxes >= 10)?.id ?? "" };
    if (mode === "build" && picked.kind !== "build") picked = readPicker(byId("setup-input"), "build", "");
  } else if (d["preset"] !== undefined) picked = { kind: "preset", id: d["preset"] };
  else if (d["pack"] !== undefined) onPacks.has(d["pack"]) ? onPacks.delete(d["pack"]) : onPacks.add(d["pack"]);
  else if (d["router"] !== undefined) onRouters.has(d["router"]) ? onRouters.delete(d["router"]) : onRouters.add(d["router"]);
  else if (d["joint"] !== undefined) onJoints.has(d["joint"]) ? onJoints.delete(d["joint"]) : onJoints.add(d["joint"]);
  else if (d["all"] !== undefined) for (const id of idsOf(d["all"])) setOf(d["all"]).add(id);
  else if (d["none"] !== undefined) setOf(d["none"]).clear();
  else if (d["bench"] !== undefined) {
    onPacks.clear();
    for (const p of catalog.benchPacks) onPacks.add(p.id);
  } else if (d["objective"] !== undefined) {
    choice = choiceOf(d["objective"]);
    renderObjective();
    writeHash();
    reorder();
    return;
  } else if (d["pickSide"] !== undefined) {
    if (question === undefined) return;
    const { left, right } = question;
    setChoices(withChoice(choices, { input: pickedText(asked), pairs: [left.pair, right.pair], a: left.layout, b: right.layout, picked: d["pickSide"] as StoredChoice["picked"] }));
    byId("choose-body").querySelector<HTMLButtonElement>(`[data-pick-side="${d["pickSide"]}"]`)?.focus();
    return;
  } else if (d["forget"] !== undefined) {
    setChoices([]);
    return;
  } else if (d["show"] !== undefined) {
    show = d["show"];
    for (const b of byId("show").querySelectorAll<HTMLButtonElement>("button")) b.setAttribute("aria-pressed", String(b.dataset["show"] === show));
    applyShow();
    return;
  } else return;
  renderSetup();
});

root.addEventListener("input", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id !== "spacing") return;
  spacing = spacingOf(t.value);
  byId("spacing-value").textContent = String(spacing);
  writeHash();
  if (frame === 0) frame = requestAnimationFrame(reorder);
});

root.addEventListener("change", (e) => {
  const t = e.target as HTMLElement;
  if (t.closest("#setup-input") === null) return;
  picked = readPicker(byId("setup-input"), mode, picked.kind === "preset" ? picked.id : PRESETS[0]!.id);
  renderSetup();
});

// The page starts the compare of its address at once, so the first view shows results. A link to another compare in the same tab starts that compare.
followAddress((params) => {
  if (jobs.running) stop();
  readState(params);
  renderSetup();
  renderObjective();
  start();
});
