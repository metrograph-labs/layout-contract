// The part "Atlas of the joint space" of the sweep section: the leader of each region and its solved mark, the effect of one change, and the theory of each strategy.
// The sweep writes the file `atlas.json` each night on the branch `sweep-data`, so the page reads it at runtime.
import { type AtlasRegion, type AtlasStrategy, type JointAtlas, readAtlas, type TheoryClaim } from "@layout-contract/joint/browser";
import { details, type IntervalRow, intervalChart, MAP_EPOCHS, td, th } from "./efficacy.ts";
import { type Fetch, SWEEP_RAW } from "./sweep.ts";
import { esc, f3, pct } from "./ui.ts";

const BRANCH = "https://github.com/metrograph-labs/layout-contract/blob/sweep-data";
/** The time limit of each read, in milliseconds. */
const READ_LIMIT_MS = 15_000;
/** The largest count of rows in the chart of the changes. The table has each change. */
const CHART_STEPS = 16;
/** The width of the charts before the page measures the part, in pixels. */
const START_WIDTH = 520;

/** The state of the part. `latest` is the newest epoch, and the atlas can be of an older one. */
export type AtlasState =
  | { readonly kind: "loading" }
  | { readonly kind: "none"; readonly latest: string }
  | { readonly kind: "failed"; readonly message: string }
  | { readonly kind: "ready"; readonly latest: string; readonly atlas: JointAtlas };

const path = (epoch: string): string => `epochs/${encodeURIComponent(epoch)}/atlas.json`;

/**
 * This function reads the newest atlas of a chain of epochs, newest epoch first. An epoch with no file (HTTP 404) passes the read to the epoch before it.
 * A file that the parser refuses is a failure, and no older atlas hides it.
 */
export async function loadAtlas(get: Fetch, chain: readonly string[]): Promise<AtlasState> {
  const latest = chain[0] ?? "";
  try {
    for (const epoch of chain.slice(0, MAP_EPOCHS)) {
      const res = await get(`${SWEEP_RAW}/${path(epoch)}`, typeof AbortSignal.timeout === "function" ? { signal: AbortSignal.timeout(READ_LIMIT_MS) } : {});
      if (res.status === 404) continue;
      if (!res.ok) return { kind: "failed", message: `atlas.json gave HTTP ${res.status}` };
      const atlas = readAtlas(JSON.parse(await res.text()));
      return Array.isArray(atlas) ? { kind: "failed", message: atlas.slice(0, 3).join("; ") } : { kind: "ready", latest, atlas };
    }
    return { kind: "none", latest };
  } catch (error) {
    if (error instanceof SyntaxError) return { kind: "failed", message: "atlas.json is not valid JSON" };
    return { kind: "failed", message: error instanceof Error ? error.message : String(error) };
  }
}

const signed = (v: number): string => `${v >= 0 ? "+" : ""}${f3(v)}`;
const nameOf = (atlas: JointAtlas, id: string | null | undefined): string => (id === null || id === undefined ? "none" : (atlas.labels[id] ?? id));
const regionName = (r: Pick<AtlasRegion, "feature" | "value">): string => (r.feature === "all" ? "all inputs" : `${r.feature} = ${r.value}`);

/** This function gives the first date of the newest leader of a region, and the count of days from it to the newest read. A gap of more than `maxGapDays` ends the count. */
export function leadOf(region: Pick<AtlasRegion, "reads">, maxGapDays: number): { readonly since: string; readonly days: number } | undefined {
  const last = region.reads.at(-1);
  if (last === undefined) return undefined;
  const day = (date: string): number => Date.parse(`${date}T00:00:00Z`) / 86_400_000;
  let since = last.date;
  for (const read of [...region.reads].reverse()) {
    if (read.leader !== last.leader || day(since) - day(read.date) > maxGapDays) break;
    since = read.date;
  }
  return { since, days: day(last.date) - day(since) };
}

/** This function gives the words of the proof of a region, or an empty text for a region that is not solved. */
export function solvedWords(atlas: JointAtlas, region: AtlasRegion): string {
  const proof = region.solved;
  if (proof === undefined) return "";
  return proof.kind === "bound" ? `within ${proof.within} of the bound` : `${nameOf(atlas, proof.leader)} leads since ${proof.since}`;
}

/** This function gives the sentence of the result: the solved share, and the longest lead of a region that is not solved. */
export function solvedNote(atlas: JointAtlas): string {
  const { solved, rule } = atlas;
  const open = atlas.regions
    .filter((r) => r.leader !== null && r.solved === undefined)
    .flatMap((r) => {
      const lead = leadOf(r, rule.maxGapDays);
      return lead === undefined ? [] : [{ r, lead }];
    })
    .sort((a, b) => b.lead.days - a.lead.days)[0];
  const next = open === undefined ? "" : ` The longest lead of an open region is ${open.lead.days} days: ${esc(regionName(open.r))}. The rule needs ${7 * rule.weeks} days.`;
  return `<p class="week-note${solved.regions > 0 ? " rising" : ""}"><strong>${solved.regions} of ${atlas.regions.length} regions are solved. They cover ${pct(solved.share)} of the specs.</strong>${next}</p>`;
}

/** This function gives the table of the regions with a leader. The solved regions come first, and then the regions with the smallest distance to the bound. */
export function regionTable(atlas: JointAtlas): string {
  const gap = (r: AtlasRegion): number => (r.score === undefined ? Infinity : r.score.bound - r.score.best);
  const led = atlas.regions.filter((r) => r.leader !== null).sort((a, b) => Number(b.solved !== undefined) - Number(a.solved !== undefined) || gap(a) - gap(b));
  const rows = led.map((r) => {
    const lead = leadOf(r, atlas.rule.maxGapDays);
    const mark = r.solved === undefined ? "open" : `<span class="badge good">solved</span> ${esc(solvedWords(atlas, r))}`;
    const margin = r.margin === undefined ? "" : `${signed(r.margin.estimate)} <span class="ci">[${signed(r.margin.low)}, ${signed(r.margin.high)}]</span>`;
    return `<tr>${td(esc(regionName(r)))}${td(String(r.specs), true)}${td(`<code>${esc(nameOf(atlas, r.leader))}</code>`)}${td(margin, true)}${td(r.confidence === undefined ? "" : pct(r.confidence), true)}${td(r.score === undefined ? "" : f3(r.score.best), true)}${td(r.score === undefined ? "" : f3(r.score.bound), true)}${td(r.misses === undefined ? "" : pct(r.misses), true)}${td(lead === undefined ? "" : `${lead.days} days`, true)}${td(mark)}</tr>`;
  });
  const few = atlas.regions.filter((r) => r.leader === null);
  const note = few.length === 0 ? "" : `<p class="hint">${few.length} regions have too few specs for a leader: ${few.map((r) => `${esc(regionName(r))} (${r.specs})`).join(", ")}.</p>`;
  const head = `${th("Region")}${th("Specs", true)}${th("Leader")}${th("Margin [interval]", true)}${th("Confidence", true)}${th("Score", true)}${th("Bound", true)}${th("Misses", true)}${th("Lead", true)}${th("State")}`;
  return `${details(`The regions (${led.length})`, head, rows.join(""))}${note}`;
}

/** The largest count of characters of a label in the chart of the changes. The title of the row has the full text. */
const LABEL_CHARS = 28;
const stepLabel = (s: JointAtlas["steps"][number]): string => `${s.name.split(".").length > 2 ? `${s.name.split(".").at(-1)} ` : ""}${s.from} to ${s.to}`;
const short = (text: string): string => (text.length > LABEL_CHARS ? `${text.slice(0, LABEL_CHARS - 1)}…` : text);
const isClear = (s: JointAtlas["steps"][number]): boolean => s.change.low > 0 || s.change.high < 0;

/** This function gives the chart of the changes with an interval that does not hold 0. The change with the most pairs comes first. */
export function stepChart(atlas: JointAtlas, width: number): string {
  const rows = atlas.steps
    .filter(isClear)
    .sort((a, b) => b.pairs - a.pairs || Math.abs(b.change.estimate) - Math.abs(a.change.estimate))
    .slice(0, CHART_STEPS)
    .map((s): IntervalRow => ({ ...s.change, label: short(stepLabel(s)), strong: s.change.low > 0, tag: String(s.pairs), note: `${s.name}: ${stepLabel(s)}, ${s.pairs} pairs: ${signed(s.change.estimate)} [${signed(s.change.low)}, ${signed(s.change.high)}]` }));
  return intervalChart(rows, "The change of the score when one choice changes and all other choices stay", width);
}

/** This function gives the chart of the share of the variance that each stage explains. */
export function sensitivityChart(atlas: JointAtlas, width: number): string {
  const rows = atlas.sensitivity.map((s): IntervalRow => ({ label: s.stage, estimate: s.estimate, low: s.low, high: s.high, strong: s.low > 0, tag: "", note: `${s.stage}: ${f3(s.estimate)} [${f3(s.low)}, ${f3(s.high)}]` }));
  return intervalChart(rows, "The share of the variance of the score that each stage explains alone", width);
}

const BASIS_WORDS: Readonly<Record<TheoryClaim["basis"], string>> = { engine: "engine", method: "method, not proven for this code", none: "" };
const claim = (c: TheoryClaim | undefined): string => (c === undefined || c.basis === "none" ? `<span class="ci">not known</span>` : `${esc(c.text)} <span class="ci">(${BASIS_WORDS[c.basis]})</span>`);
/** This function gives a link only for an address with `https`. */
const method = (s: AtlasStrategy): string => {
  const t = s.theory;
  if (t === undefined) return "";
  return t.url?.startsWith("https://") === true ? `<a href="${esc(t.url)}">${esc(t.method)}</a>` : esc(t.method);
};

/** This function gives the table of the strategies with their theory. */
export function strategyTable(atlas: JointAtlas): string {
  const rows = [...Map.groupBy(atlas.strategies, (s) => s.stage)].map(
    ([stage, list]) => `<tr><th colspan="6" scope="rowgroup">${esc(stage)}</th></tr>${list.map((s) => `<tr>${td(`<code>${esc(s.option)}</code>`)}${td(f3(s.mean), true)}${td(String(s.configs), true)}${td(method(s))}${td(s.theory === undefined ? "" : claim(s.theory.cost))}${td(s.theory === undefined ? "" : claim(s.theory.guarantee))}</tr>`).join("")}`,
  );
  return details(`The strategies and their theory (${atlas.strategies.length})`, `${th("Option")}${th("Best mean score", true)}${th("Configs", true)}${th("Method")}${th("Cost")}${th("Guarantee")}`, rows.join(""));
}

/** This function gives the rows of the response of one strategy. Each row has its score at one value of one feature, and the score of the leader there. */
export function responseRows(atlas: JointAtlas, strategy: AtlasStrategy): string {
  return Object.entries(strategy.response)
    .flatMap(([feature, values]) =>
      Object.entries(values).map(([value, score]) => {
        const lead = atlas.regions.find((r) => r.feature === feature && r.value === value)?.score?.best;
        return `<tr>${td(esc(`${feature} = ${value}`))}${td(f3(score), true)}${td(lead === undefined ? "" : f3(lead), true)}${td(lead === undefined ? "" : signed(score - lead), true)}</tr>`;
      }),
    )
    .join("");
}

/** This function gives the HTML of the part for a state. The charts have the width `width`, in pixels. */
export function atlasHtml(state: AtlasState, width: number = START_WIDTH): string {
  if (state.kind === "loading") return `<p class="dataline"><span class="badge">Loading</span> The page reads the atlas from the branch <code>sweep-data</code>.</p>`;
  if (state.kind === "failed") return `<div class="note trend-failed" role="status"><strong>The page did not get the atlas.</strong> ${esc(state.message)}.</div>`;
  if (state.kind === "none") return `<p class="week-note" role="status"><span class="badge warn">No atlas yet</span> The epoch <code>${esc(state.latest)}</code> has no atlas. The sweep makes one on each night where two configs or more have a score on each input.</p>`;
  const { atlas, latest } = state;
  const old = atlas.epoch === latest ? "" : `<p class="week-note flat" role="status"><span class="badge warn">Older engines</span> The newest epoch <code>${esc(latest)}</code> has no atlas yet. This atlas is of the epoch before it.</p>`;
  const first = atlas.strategies[0];
  const options = atlas.strategies.map((s, i) => `<option value="${i}">${esc(`${s.stage}: ${s.option}`)}</option>`).join("");
  const steps = atlas.steps.map((s) => `<tr>${td(esc(s.name))}${td(esc(s.from))}${td(esc(s.to))}${td(String(s.pairs), true)}${td(`${signed(s.change.estimate)} <span class="ci">[${signed(s.change.low)}, ${signed(s.change.high)}]</span>`, true)}</tr>`).join("");
  return `
    <p class="dataline">Data of <a href="${BRANCH}/${path(atlas.epoch)}"><code>atlas.json</code></a>, night ${esc(atlas.night)} · epoch <code>${esc(atlas.epoch)}</code> · ${atlas.configs} configs on ${atlas.inputs} inputs of ${atlas.specs} specs</p>
    ${old}${solvedNote(atlas)}
    <p class="hint">A region is all inputs with one value of one feature. It is solved when its leader is within ${atlas.rule.within} of a proven bound of the score, or leads for ${atlas.rule.weeks} weeks. The confidence is the share of the bootstrap samples with the same leader.</p>
    ${regionTable(atlas)}
    <div class="two trend-charts">
      <figure class="chart"><figcaption>What one change does to the score</figcaption>
        <div class="trend-plot" data-atlas="steps">${stepChart(atlas, width)}</div>
        <p class="hint">Each row changes one choice and keeps all others. The number is the count of the pairs of configs. The intervals have no correction for many tests.</p>
      </figure>
      <figure class="chart"><figcaption>Which stage changes the score most</figcaption>
        <div class="trend-plot" data-atlas="sensitivity">${sensitivityChart(atlas, width)}</div>
        <p class="hint">Each row is the share of the variance of the score that one stage explains alone.</p>
      </figure>
    </div>
    ${details(`Each change of one choice (${atlas.steps.length})`, `${th("Choice")}${th("From")}${th("To")}${th("Pairs", true)}${th("Change [interval]", true)}`, steps)}
    ${strategyTable(atlas)}
    ${
      first === undefined
        ? ""
        : `<details class="more"><summary>The response of one strategy to the input</summary>
      <p><label>Strategy <select data-atlas-option>${options}</select></label></p>
      <div class="scroll scroll-cue" tabindex="0" aria-label="The response of one strategy"><table class="table"><thead><tr>${th("Region")}${th("Score", true)}${th("Leader", true)}${th("Difference", true)}</tr></thead><tbody data-atlas-response aria-live="polite">${responseRows(atlas, first)}</tbody></table></div>
    </details>`
    }`;
}

/** This function shows the part in the element `root`. The epochs come newest first. No epoch means that the page did not get the index of the sweep. */
export async function renderAtlas(root: HTMLElement, get: Fetch, epochs: Promise<readonly string[]>): Promise<void> {
  root.innerHTML = atlasHtml({ kind: "loading" });
  const chain = await epochs;
  const state: AtlasState = chain.length === 0 ? { kind: "failed", message: "The page did not get the index of the sweep" } : await loadAtlas(get, chain);
  root.innerHTML = atlasHtml(state);
  if (state.kind !== "ready") return;
  const { atlas } = state;
  root.querySelector<HTMLSelectElement>("[data-atlas-option]")?.addEventListener("change", (event) => {
    const strategy = atlas.strategies[Number((event.currentTarget as HTMLSelectElement).value)];
    const body = root.querySelector<HTMLElement>("[data-atlas-response]");
    if (strategy !== undefined && body !== null) body.innerHTML = responseRows(atlas, strategy);
  });
  // This function draws each chart again when the width of its box changed.
  const fitWidth = (): void => {
    for (const box of root.querySelectorAll<HTMLElement>("[data-atlas]")) {
      const width = Math.floor(box.clientWidth);
      if (width <= 0 || box.dataset["width"] === String(width)) continue;
      box.dataset["width"] = String(width);
      box.innerHTML = box.dataset["atlas"] === "steps" ? stepChart(atlas, width) : sensitivityChart(atlas, width);
    }
  };
  fitWidth();
  new ResizeObserver(fitWidth).observe(root);
}
