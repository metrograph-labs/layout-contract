// The part "Efficacy maps" of the sweep section: the win regions, the front of the score and the time, the profiles and the fits of an epoch.
// The sweep writes the file `efficacy.json` each night on the branch `sweep-data`, so the page reads it at runtime.
import { type EfficacyFit, type EfficacyFront, type EfficacyInterval, type EfficacyMap, type EfficacyReference, type EfficacyVersus, readEfficacyMap } from "@layout-contract/joint/browser";
import { type Fetch, SWEEP_RAW } from "./sweep.ts";
import { esc, f3, pct } from "./ui.ts";

const BRANCH = "https://github.com/metrograph-labs/layout-contract/blob/sweep-data";
/** The time limit of each read, in milliseconds. */
const READ_LIMIT_MS = 15_000;
/** The page looks for a map in at most this count of epochs, newest first. The first nights of an epoch have no map. */
export const MAP_EPOCHS = 3;

/** The state of the part. `latest` is the newest epoch, and the map can be of an older one. */
export type EfficacyState =
  | { readonly kind: "loading" }
  | { readonly kind: "none"; readonly latest: string }
  | { readonly kind: "failed"; readonly message: string }
  | { readonly kind: "ready"; readonly latest: string; readonly map: EfficacyMap };

const path = (epoch: string): string => `epochs/${encodeURIComponent(epoch)}/efficacy.json`;
/** This function gives the address of the map of an epoch on GitHub. */
export const mapFileUrl = (epoch: string): string => `${BRANCH}/${path(epoch)}`;

/**
 * This function reads the newest map of a chain of epochs, newest epoch first. An epoch with no file (HTTP 404) passes the read to the epoch before it.
 * A file that the parser refuses is a failure, and no older map hides it.
 */
export async function loadEfficacy(get: Fetch, chain: readonly string[]): Promise<EfficacyState> {
  const init = typeof AbortSignal.timeout === "function" ? { signal: AbortSignal.timeout(READ_LIMIT_MS) } : {};
  const latest = chain[0] ?? "";
  try {
    for (const epoch of chain.slice(0, MAP_EPOCHS)) {
      const res = await get(`${SWEEP_RAW}/${path(epoch)}`, init);
      if (res.status === 404) continue;
      if (!res.ok) return { kind: "failed", message: `efficacy.json gave HTTP ${res.status}` };
      let value: unknown;
      try {
        value = JSON.parse(await res.text());
      } catch {
        return { kind: "failed", message: "efficacy.json is not valid JSON" };
      }
      const map = readEfficacyMap(value);
      return Array.isArray(map) ? { kind: "failed", message: map.slice(0, 3).join("; ") } : { kind: "ready", latest, map };
    }
    return { kind: "none", latest };
  } catch (error) {
    return { kind: "failed", message: error instanceof Error ? error.message : String(error) };
  }
}

const n = (v: number): string => (Number.isFinite(v) ? String(Math.round(v * 10) / 10) : "0");
const signed = (v: number): string => `${v >= 0 ? "+" : ""}${f3(v)}`;
const range = (v: EfficacyInterval): string => `${signed(v.estimate)} [${signed(v.low)}, ${signed(v.high)}]`;
const plural = (count: number, one: string): string => `${count} ${one}${count === 1 ? "" : "s"}`;
const nameOf = (map: EfficacyMap, id: string | null): string => (id === null ? "none" : (map.labels[id] ?? id));

/** One row of an interval chart. */
export interface IntervalRow extends EfficacyInterval {
  readonly label: string;
  /** A row that stands out has the series color. Each other row is gray. */
  readonly strong: boolean;
  /** The word at the end of the row, so the color is not the only sign. */
  readonly tag: string;
  readonly note: string;
}

/** Below this width, the label of a row is above its interval. */
const NARROW_PX = 440;

/** This function gives an interval chart as an inline SVG: one row for each interval, with a line at 0 and one axis. The scale holds each interval. */
export function intervalChart(rows: readonly IntervalRow[], label: string, width: number): string {
  const narrow = width < NARROW_PX;
  const rowHeight = narrow ? 34 : 20;
  const m = { top: 6, right: 40, bottom: 24, left: narrow ? 8 : 204 };
  const pw = Math.max(60, width - m.left - m.right);
  const height = m.top + rows.length * rowHeight + m.bottom;
  const lo = Math.min(0, ...rows.map((r) => r.low));
  const hi = Math.max(0, ...rows.map((r) => r.high), lo + 0.01);
  const step = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10].find((s) => (hi - lo) / s <= Math.max(2, pw / 56)) ?? hi - lo;
  const x = (v: number): number => m.left + ((v - lo) / (hi - lo)) * pw;
  const parts: string[] = [];
  for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + 1e-9; k++) {
    parts.push(`<line class="grid${k === 0 ? " base" : ""}" x1="${n(x(k * step))}" x2="${n(x(k * step))}" y1="${m.top}" y2="${height - m.bottom}" />`);
    parts.push(`<text class="axis" x="${n(x(k * step))}" y="${height - 8}" text-anchor="middle">${k === 0 ? "0" : esc((k * step).toFixed(step < 0.1 ? 2 : 1))}</text>`);
  }
  rows.forEach((r, i) => {
    const top = m.top + i * rowHeight;
    const y = top + (narrow ? 24 : rowHeight / 2);
    const tone = r.strong ? "s1" : "s0";
    parts.push(narrow ? `<text class="end" x="${m.left}" y="${n(top + 13)}">${esc(r.label)}</text>` : `<text class="end" x="${m.left - 10}" y="${n(y + 4)}" text-anchor="end">${esc(r.label)}</text>`);
    parts.push(`<line class="span ${tone}" x1="${n(x(r.low))}" x2="${n(x(r.high))}" y1="${n(y)}" y2="${n(y)}" /><circle class="dot ${tone}" cx="${n(x(r.estimate))}" cy="${n(y)}" r="4.5" />`);
    if (r.tag !== "") parts.push(`<text class="end tag" x="${n(m.left + pw + 6)}" y="${n(y + 4)}">${esc(r.tag)}</text>`);
    parts.push(`<rect class="hit" x="0" y="${n(top)}" width="${n(width)}" height="${rowHeight}"><title>${esc(r.note)}</title></rect>`);
  });
  return `<svg class="trend-svg" width="${n(width)}" height="${height}" viewBox="0 0 ${n(width)} ${height}" role="img" aria-label="${esc(label)}">${parts.join("")}</svg>`;
}

const REFERENCE_WORDS: Readonly<Record<EfficacyReference, string>> = { best: "the best single config", incumbent: "the incumbent" };

/** This function gives the differences of the map from one reference, with the largest gain first. */
function differences(map: EfficacyMap, reference: EfficacyReference): { readonly label: string; readonly specs: number; readonly config: string; readonly folds: number; readonly d: EfficacyVersus }[] {
  return map.regions
    .flatMap((r) => r.versus.filter((d) => d.reference === reference).map((d) => ({ label: r.feature === "all" ? "all inputs" : `${r.feature} = ${r.value}`, specs: r.specs, config: nameOf(map, r.config), folds: r.folds, d })))
    .sort((a, b) => b.d.estimate - a.d.estimate);
}

/** This function gives the chart of the gain of each region over one reference, with the corrected intervals. */
export function regionChart(map: EfficacyMap, reference: EfficacyReference, width: number): string {
  const rows = differences(map, reference).map(({ label, specs, config, folds, d }): IntervalRow => ({
    label,
    estimate: d.estimate,
    low: d.low,
    high: d.high,
    strong: d.verdict === "win",
    tag: d.verdict === "win" ? "win" : d.verdict === "tie" ? "" : "split",
    note: `${label}, ${plural(specs, "spec")}: ${range(d)}, corrected p ${f3(d.adjusted)}, ${d.verdict}. Config: ${config}, chosen by ${folds} of ${map.folds} folds.`,
  }));
  return intervalChart(rows, `The gain of the config of each region over ${REFERENCE_WORDS[reference]}, with corrected intervals`, width);
}

/** This function gives the chart of the effects of one fit: each feature value, with the largest effect first. */
export function effectChart(map: EfficacyMap, fit: EfficacyFit, width: number): string {
  const rows = [...fit.effects]
    .sort((a, b) => b.estimate - a.estimate)
    .map((e): IntervalRow => ({
      label: `${e.feature} = ${e.value}`,
      estimate: e.estimate,
      low: e.low,
      high: e.high,
      strong: e.low > 0 || e.high < 0,
      tag: "",
      note: `${e.feature} = ${e.value}, ${plural(e.specs, "spec")}: ${range(e)}`,
    }));
  return intervalChart(rows, `The effect of each feature value on the ${fit.measure} of ${nameOf(map, fit.config)}`, width);
}

/** The ticks of a logarithmic axis: 1, 2 and 5 times each power of 10. */
const LOG_TICKS = [-1, 0, 1, 2, 3, 4, 5].flatMap((p) => [1, 2, 5].map((k) => k * 10 ** p));

/** This function gives the points of a front in the order of their time, and the number of each point on the front. */
function numbered(front: EfficacyFront): { readonly number: number | null; readonly p: EfficacyFront["points"][number] }[] {
  let k = 0;
  return [...front.points].sort((a, b) => a.ms - b.ms).map((p) => ({ number: p.front ? ++k : null, p }));
}

/** This function gives the chart of a front: the time on a logarithmic axis, and the score. The line joins the configs on the front. */
export function frontChart(map: EfficacyMap, front: EfficacyFront, width: number): string {
  const height = 260;
  const m = { top: 20, right: 18, bottom: 40, left: 44 };
  const pw = Math.max(60, width - m.left - m.right);
  const ph = height - m.top - m.bottom;
  const points = numbered(front);
  const logs = points.map(({ p }) => Math.log10(Math.max(p.ms, 0.05)));
  const [x0, x1] = [Math.min(...logs) - 0.08, Math.max(...logs) + 0.08];
  const scores = points.map(({ p }) => p.score);
  const pad = Math.max(0.005, (Math.max(...scores) - Math.min(...scores)) * 0.12);
  const [y0, y1] = [Math.min(...scores) - pad, Math.max(...scores) + pad];
  const x = (ms: number): number => m.left + ((Math.log10(Math.max(ms, 0.05)) - x0) / (x1 - x0)) * pw;
  const y = (v: number): number => m.top + ((y1 - v) / (y1 - y0)) * ph;
  const step = [0.01, 0.02, 0.05, 0.1, 0.2].find((s) => (y1 - y0) / s <= 6) ?? 0.5;
  const parts: string[] = [];
  for (let k = Math.ceil(y0 / step); k * step <= y1; k++) parts.push(`<line class="grid" x1="${m.left}" x2="${n(m.left + pw)}" y1="${n(y(k * step))}" y2="${n(y(k * step))}" /><text class="axis" x="${m.left - 6}" y="${n(y(k * step) + 4)}" text-anchor="end">${(k * step).toFixed(2)}</text>`);
  for (const t of LOG_TICKS) if (Math.log10(t) >= x0 && Math.log10(t) <= x1) parts.push(`<text class="axis" x="${n(x(t))}" y="${height - 24}" text-anchor="middle">${t}</text>`);
  parts.push(`<text class="axis" x="${n(m.left + pw / 2)}" y="${height - 6}" text-anchor="middle">milliseconds for each input</text>`);
  const on = points.filter(({ p }) => p.front);
  parts.push(`<path class="line s1" d="${on.map(({ p }, i) => (i === 0 ? `M${n(x(p.ms))} ${n(y(p.score))}` : `H${n(x(p.ms))}V${n(y(p.score))}`)).join("")}" />`);
  for (const { number, p } of [...points].sort((a, b) => Number(a.p.front) - Number(b.p.front))) {
    parts.push(`<circle class="dot ${p.front ? "s1" : "s0"}" cx="${n(x(p.ms))}" cy="${n(y(p.score))}" r="5" />`);
    if (number !== null) parts.push(`<text class="end" x="${n(x(p.ms) - 8)}" y="${n(y(p.score) - 8)}" text-anchor="end">${number}</text>`);
    parts.push(`<circle class="hit" cx="${n(x(p.ms))}" cy="${n(y(p.score))}" r="12"><title>${esc(`${nameOf(map, p.config)}: score ${f3(p.score)}, ${p.ms.toFixed(0)} ms, on the front in ${pct(p.share)} of the samples`)}</title></circle>`);
  }
  return `<svg class="trend-svg" width="${n(width)}" height="${height}" viewBox="0 0 ${n(width)} ${height}" role="img" aria-label="The score and the time of the configs on or near the front of ${esc(front.kind)} inputs">${parts.join("")}</svg>`;
}

/** This function gives the three profiles of the chart: the best single config, the incumbent and the config with the most first places. A config has one line only. */
export function profileLines(map: EfficacyMap): { readonly cls: "s1" | "s2" | "s0"; readonly words: string; readonly config: string; readonly shares: readonly EfficacyInterval[] }[] {
  const first = [...map.profiles].sort((a, b) => (b.shares[0]?.estimate ?? 0) - (a.shares[0]?.estimate ?? 0))[0]?.config;
  const wanted = [
    { cls: "s1", words: "Best single config", config: map.best },
    { cls: "s2", words: "Most first places", config: first },
    { cls: "s0", words: "Incumbent", config: map.incumbent },
  ] as const;
  return wanted.flatMap((w, i) => {
    const profile = map.profiles.find((p) => p.config === w.config);
    return profile === undefined || wanted.slice(0, i).some((other) => other.config === w.config) ? [] : [{ cls: w.cls, words: w.words, config: profile.config, shares: profile.shares }];
  });
}

/** This function gives the chart of the performance profiles. Each step of the x axis is one factor of the map. */
export function profileChart(map: EfficacyMap, width: number): string {
  const height = 260;
  const m = { top: 14, right: 48, bottom: 40, left: 44 };
  const pw = Math.max(60, width - m.left - m.right);
  const ph = height - m.top - m.bottom;
  const x = (i: number): number => m.left + (pw * i) / Math.max(1, map.ratios.length - 1);
  const y = (v: number): number => m.top + (1 - v) * ph;
  const lines = profileLines(map);
  const parts: string[] = [];
  for (const v of [0, 0.25, 0.5, 0.75, 1]) parts.push(`<line class="grid${v === 0 ? " base" : ""}" x1="${m.left}" x2="${n(m.left + pw)}" y1="${n(y(v))}" y2="${n(y(v))}" /><text class="axis" x="${m.left - 6}" y="${n(y(v) + 4)}" text-anchor="end">${pct(v)}</text>`);
  map.ratios.forEach((t, i) => parts.push(`<text class="axis" x="${n(x(i))}" y="${height - 24}" text-anchor="middle">${esc(t)}</text>`));
  parts.push(`<text class="axis" x="${n(m.left + pw / 2)}" y="${height - 6}" text-anchor="middle">best score divided by the score, at most</text>`);
  for (const line of lines) {
    parts.push(`<path class="line ${line.cls}" d="${line.shares.map((s, i) => `${i === 0 ? "M" : "L"}${n(x(i))} ${n(y(s.estimate))}`).join("")}" />`);
    line.shares.forEach((s, i) => parts.push(`<circle class="dot ${line.cls}" cx="${n(x(i))}" cy="${n(y(s.estimate))}" r="4" />`));
  }
  map.ratios.forEach((t, i) => {
    const half = pw / Math.max(1, map.ratios.length - 1) / 2;
    const note = `Factor ${t}. ${lines.map((l) => `${l.words}: ${pct(l.shares[i]!.estimate)} [${pct(l.shares[i]!.low)}, ${pct(l.shares[i]!.high)}]`).join(". ")}`;
    const left = Math.max(0, x(i) - half);
    parts.push(`<rect class="hit" x="${n(left)}" y="${m.top}" width="${n(Math.min(width, x(i) + half) - left)}" height="${ph}"><title>${esc(note)}</title></rect>`);
  });
  return `<svg class="trend-svg" width="${n(width)}" height="${height}" viewBox="0 0 ${n(width)} ${height}" role="img" aria-label="The share of the inputs where each config is within a factor of the best score">${parts.join("")}</svg>`;
}

/** This function gives the sentence of the result: the count of the wins over each reference. */
export function winsNote(map: EfficacyMap): string {
  const wins = (reference: EfficacyReference): string[] => differences(map, reference).filter((r) => r.d.verdict === "win").map((r) => r.label);
  const [best, incumbent] = [wins("best"), wins("incumbent")];
  const words = (labels: readonly string[], reference: EfficacyReference): string => `${labels.length === 0 ? "No region" : plural(labels.length, "region")} ${labels.length > 1 ? "win" : "wins"} over ${REFERENCE_WORDS[reference]}${labels.length === 0 ? "" : ` (${labels.map((l) => `<code>${esc(l)}</code>`).join(", ")})`}.`;
  const advice = best.length === 0 ? " So a choice by these features has no proven gain over one config for all inputs." : "";
  return `<p class="week-note${best.length > 0 ? " rising" : ""}"><strong>${words(best, "best")}</strong>${advice} ${words(incumbent, "incumbent")}</p>`;
}

/** This function gives a closed part of the page with one table. */
export const details = (summary: string, head: string, rows: string): string =>
  `<details class="more"><summary>${esc(summary)}</summary><div class="scroll scroll-cue" tabindex="0" aria-label="${esc(summary)}"><table class="table"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div></details>`;
/** This function gives a head cell of a table. */
export const th = (text: string, num = false): string => `<th${num ? ` class="num"` : ""}>${text}</th>`;
/** This function gives a cell of a table. */
export const td = (html: string, num = false): string => `<td${num ? ` class="num"` : ""}>${html}</td>`;

function regionTable(map: EfficacyMap): string {
  const rows = (["best", "incumbent"] as const).flatMap((reference) =>
    differences(map, reference).map(({ label, specs, config, folds, d }) => `<tr>${td(esc(label))}${td(String(specs), true)}${td(`<code>${esc(config)}</code>`)}${td(`${folds} of ${map.folds}`, true)}${td(reference === "best" ? "best single" : "incumbent")}${td(range(d), true)}${td(signed(d.heldOut), true)}${td(f3(d.adjusted), true)}${td(esc(d.verdict))}</tr>`),
  );
  const none = map.regions.filter((r) => r.noRead !== undefined);
  const note = none.length === 0 ? "" : `<p class="hint">${plural(none.length, "region")} with fewer than ${map.minSpecs} specs ${none.length === 1 ? "has" : "have"} no read: ${none.map((r) => `${esc(r.feature)} = ${esc(r.value)} (${r.specs})`).join(", ")}.</p>`;
  return `${details(`The numbers of each region (${rows.length})`, `${th("Region")}${th("Specs", true)}${th("Config")}${th("Folds", true)}${th("Against")}${th("Gain [interval]", true)}${th("Held-out gain", true)}${th("Corrected p", true)}${th("Verdict")}`, rows.join(""))}${note}`;
}

/** This function gives the rows of a front. With `move`, each row has the mean move after a change. */
function frontRows(map: EfficacyMap, front: EfficacyFront, move: boolean): string {
  return numbered(front)
    .map(({ number, p }) => `<tr>${td(number === null ? "" : String(number), true)}${td(`<code>${esc(nameOf(map, p.config))}</code>`)}${td(f3(p.score), true)}${td(p.ms.toFixed(p.ms < 10 ? 1 : 0), true)}${move ? td(p.stability === undefined ? "no read" : f3(p.stability), true) : ""}${td(pct(p.share), true)}</tr>`)
    .join("");
}
const frontHead = (move: boolean): string => `${th("#", true)}${th("Config")}${th("Score", true)}${th("ms", true)}${move ? th("Move", true) : ""}${th("Share of samples", true)}`;

/** This function gives one table with each front that has no chart. These are the front of each kind, and the front with the move after a change. */
function otherFronts(map: EfficacyMap, fronts: readonly EfficacyFront[]): string {
  if (fronts.length === 0) return "";
  const rows = fronts.map((f) => `<tr><th colspan="6" scope="rowgroup">${esc(f.kind === "all" ? "all inputs" : f.kind)}: ${f.objectives.map((o) => (o === "stability" ? "move" : o)).join(", ")} (${plural(f.specs, "spec")})</th></tr>${frontRows(map, f, true)}`);
  return details(`The fronts of each kind, and the front with the move after a change (${fronts.length})`, frontHead(true), rows.join(""));
}

function profileTable(map: EfficacyMap): string {
  const rows = map.profiles.map((p) => `<tr>${td(`<code>${esc(nameOf(map, p.config))}</code>`)}${p.shares.map((s) => td(`${pct(s.estimate)} <span class="ci">[${pct(s.low)}, ${pct(s.high)}]</span>`, true)).join("")}</tr>`);
  return details(`The profiles of ${plural(map.profiles.length, "config")}`, `${th("Config")}${map.ratios.map((t) => th(esc(t), true)).join("")}`, rows.join(""));
}

/** This function gives the line on the held-out quality of a fit. */
export function fitNote(fit: EfficacyFit): string {
  const words = fit.r2 === null ? "The measure has one value, so the fit has no R²." : fit.r2 < 0.05 ? `Held-out R² ${f3(fit.r2)}: the features do not explain this measure.` : `Held-out R² ${f3(fit.r2)}: the features explain ${pct(fit.r2)} of the spread on new specs.`;
  return `Mean ${f3(fit.mean)} over ${plural(fit.specs, "spec")}. ${words}`;
}

/** The fit that the page shows first: the score of the best single config. */
const firstFit = (map: EfficacyMap): number => Math.max(0, map.fits.findIndex((f) => f.config === map.best && f.measure === "score"));

/** The width of the charts before the page measures the part, in pixels. */
const START_WIDTH = 520;

/** This function gives the HTML of the part for a state. The charts have the width `width`, in pixels. */
export function efficacyHtml(state: EfficacyState, width: number = START_WIDTH): string {
  if (state.kind === "loading") return `<p class="dataline"><span class="badge">Loading</span> The page reads the maps from the branch <code>sweep-data</code>.</p>`;
  if (state.kind === "failed") return `<div class="note trend-failed" role="status"><strong>The page did not get the efficacy maps.</strong> ${esc(state.message)}.</div>`;
  if (state.kind === "none")
    return `<p class="week-note" role="status"><span class="badge warn">No map yet</span> The epoch <code>${esc(state.latest)}</code> has no efficacy map. The sweep makes one on the first night where two configs or more have a score on each input.</p>`;
  const { map, latest } = state;
  const old = map.epoch === latest ? "" : `<p class="week-note flat" role="status"><span class="badge warn">Older engines</span> The newest epoch <code>${esc(latest)}</code> has no map yet. This map is of the epoch before it.</p>`;
  const all = map.fronts.find((f) => f.kind === "all" && !f.objectives.includes("stability"));
  const others = map.fronts.filter((f) => f !== all);
  const options = map.fits.map((f, i) => `<option value="${i}"${i === firstFit(map) ? " selected" : ""}>${esc(`${f.measure} of ${nameOf(map, f.config)}`)}</option>`).join("");
  const fit = map.fits[firstFit(map)];
  return `
    <p class="dataline">Data of <a href="${mapFileUrl(map.epoch)}"><code>efficacy.json</code></a>, night ${esc(map.night)} · epoch <code>${esc(map.epoch)}</code> · ${map.configs} configs on ${map.inputs} inputs of ${map.specs} specs · ${map.tests} tests</p>
    ${old}${winsNote(map)}
    <div class="two trend-charts">
      ${(["incumbent", "best"] as const)
        .map(
          (reference) => `<figure class="chart"><figcaption>The gain of each region over ${REFERENCE_WORDS[reference]}</figcaption>
        <div class="trend-plot" data-efficacy="${reference}">${regionChart(map, reference, width)}</div>
      </figure>`,
        )
        .join("")}
    </div>
    <p class="hint">Each row compares the best config of one region with the reference, on the mean score. The line is the interval after the correction for all tests and for the choice of the config. A blue row is a win. "Split" is a gain where the folds do not agree on one config.</p>
    ${regionTable(map)}
    <div class="two trend-charts">
      ${
        all === undefined
          ? ""
          : `<figure class="chart"><figcaption>The score against the time</figcaption>
        <div class="trend-plot" data-efficacy="front">${frontChart(map, all, width)}</div>
        <p class="hint">No other config is better and faster than a numbered config. A gray config is on the front in ${pct(map.frontShare)} of the samples or more.</p>
      </figure>`
      }
      <figure class="chart"><figcaption>How often a config is near the best score</figcaption>
        <div class="legend">${profileLines(map).map((l) => `<span class="item"><span class="key ${l.cls}"></span>${l.words}</span>`).join("")}</div>
        <div class="trend-plot" data-efficacy="profile">${profileChart(map, width)}</div>
        <p class="hint">Higher is better. At 1, the line gives the share of the inputs where the config has the best score of all configs.</p>
      </figure>
    </div>
    ${all === undefined ? "" : details(`The configs of the front (${all.points.length})`, frontHead(false), frontRows(map, all, false))}
    ${otherFronts(map, others)}
    ${profileTable(map)}
    ${
      fit === undefined
        ? ""
        : `<details class="more"><summary>What each feature changes: the fits</summary>
      <p><label>Fit <select data-efficacy-fit>${options}</select></label></p>
      <p class="hint" data-efficacy-note aria-live="polite">${fitNote(fit)}</p>
      <div class="trend-plot" data-efficacy="effect">${effectChart(map, fit, width)}</div>
      <p class="hint">Each row is the mean difference of one feature value from the mean of the config. These 95 % intervals have no correction for many tests, so a blue row is a description, not a result.</p>
    </details>`
    }`;
}

/** This function shows the part in the element `root`. The epochs come newest first. No epoch means that the page did not get the index of the sweep. */
export async function renderEfficacy(root: HTMLElement, get: Fetch, epochs: Promise<readonly string[]>): Promise<void> {
  root.innerHTML = efficacyHtml({ kind: "loading" });
  const chain = await epochs;
  const state: EfficacyState = chain.length === 0 ? { kind: "failed", message: "The page did not get the index of the sweep" } : await loadEfficacy(get, chain);
  root.innerHTML = efficacyHtml(state);
  if (state.kind !== "ready") return;
  const { map } = state;
  const all = map.fronts.find((f) => f.kind === "all" && !f.objectives.includes("stability"));
  let fit = map.fits[firstFit(map)];
  const draw = (box: HTMLElement, width: number): string => {
    const kind = box.dataset["efficacy"];
    if (kind === "best" || kind === "incumbent") return regionChart(map, kind, width);
    if (kind === "front") return all === undefined ? "" : frontChart(map, all, width);
    if (kind === "profile") return profileChart(map, width);
    return fit === undefined ? "" : effectChart(map, fit, width);
  };
  // This function draws each chart again when the width of its box changed. With `again`, it draws the chart of the fit in each case.
  const fitWidth = (again = false): void => {
    for (const box of root.querySelectorAll<HTMLElement>("[data-efficacy]")) {
      const width = Math.floor(box.clientWidth);
      if (width <= 0 || (box.dataset["width"] === String(width) && !(again && box.dataset["efficacy"] === "effect"))) continue;
      box.dataset["width"] = String(width);
      box.innerHTML = draw(box, width);
    }
  };
  root.querySelector<HTMLSelectElement>("[data-efficacy-fit]")?.addEventListener("change", (event) => {
    fit = map.fits[Number((event.currentTarget as HTMLSelectElement).value)];
    const note = root.querySelector<HTMLElement>("[data-efficacy-note]");
    if (note !== null && fit !== undefined) note.textContent = fitNote(fit);
    fitWidth(true);
  });
  fitWidth();
  new ResizeObserver(() => fitWidth()).observe(root);
}
