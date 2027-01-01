// The section "Sweep coverage": the trend of the coverage surrogate, read from the branch `sweep-data` when the page opens.
// The build does not read the branch, so the page reads it at runtime. A failed read shows a link to the data.
import { LOST_METHOD_NOTE, nightDue, nightVerdict, spaceNameOf } from "@layout-contract/joint/browser";
import { chainLine, checkSweepIndex, type CoverageWeek, coverageWeek, epochStarts, spaceCoverage, type SpaceCoverage, type CostClaimFacts, type CostFacts, dayOf, FLAT_WEEK, mainLine, parseTrend, type StepFacts, type StepMove, type StepRouteFacts, type SweepIndex, type TrendRecord, WEEK_DAYS, type WeekView, weekView } from "./coverage.ts";
import { esc, f3, pct } from "./ui.ts";

const REPO = "https://github.com/metrograph-labs/layout-contract";
/** The raw files of the branch `sweep-data`. This host sends `Access-Control-Allow-Origin: *`. */
export const SWEEP_RAW = "https://raw.githubusercontent.com/metrograph-labs/layout-contract/sweep-data";
/** The time limit of each read, in milliseconds. */
const READ_LIMIT_MS = 15_000;

/** This function gives the options of one read, with its own time limit. A page makes them again for each read, so a slow read does not take the time of the next read. */
export const readInit = (): { readonly signal?: AbortSignal } => (typeof AbortSignal.timeout === "function" ? { signal: AbortSignal.timeout(READ_LIMIT_MS) } : {});

/** The state of the section. */
export type SweepState =
  | { readonly kind: "loading" }
  | { readonly kind: "failed"; readonly message: string }
  | {
      readonly kind: "ready";
      readonly index: SweepIndex;
      readonly line: readonly TrendRecord[];
      readonly prior?: readonly TrendRecord[];
      /** The line of the week view, over the epochs of the chain (`chainLine`). The charts draw it, with a mark at each engine step. */
      readonly weekLine?: readonly TrendRecord[];
      readonly bad: number;
      readonly week: WeekView;
    };

/** The part of `fetch` that the section uses. A test gives a fake. */
export type Fetch = (url: string, init?: { readonly signal?: AbortSignal }) => Promise<{ readonly ok: boolean; readonly status: number; text(): Promise<string> }>;

const segment = (epoch: string): string => encodeURIComponent(epoch);
/** This function gives the address of the trend file of an epoch on GitHub. */
export const trendFileUrl = (epoch: string): string => `${REPO}/blob/sweep-data/epochs/${segment(epoch)}/surrogate-trend.jsonl`;
/** This function gives the address of a CI run. */
export const runUrl = (run: string): string => `${REPO}/actions/runs/${encodeURIComponent(run)}`;

/**
 * This function reads `index.json` and the trend file of the latest epoch. It gives the state `ready` or `failed`.
 * When the epoch has no trend file yet (HTTP 404), the state is `ready` with no records of it. The week view then reads the epochs before it.
 */
export async function loadSweep(get: Fetch): Promise<SweepState> {
  try {
    const res = await get(`${SWEEP_RAW}/index.json`, readInit());
    if (!res.ok) return { kind: "failed", message: `index.json gave HTTP ${res.status}` };
    let value: unknown;
    try {
      value = JSON.parse(await res.text());
    } catch {
      return { kind: "failed", message: "index.json is not valid JSON" };
    }
    const index = checkSweepIndex(value);
    if (Array.isArray(index)) return { kind: "failed", message: index.join("; ") };
    const trend = await get(`${SWEEP_RAW}/epochs/${segment(index.latest)}/surrogate-trend.jsonl`, readInit());
    if (!trend.ok && trend.status !== 404) return { kind: "failed", message: `surrogate-trend.jsonl gave HTTP ${trend.status}` };
    const file = trend.ok ? parseTrend(await trend.text()) : { records: [], bad: 0 };
    const line = mainLine(file.records.filter((r) => r.epoch === index.latest));
    const from = index.entry.step?.from;
    // A failed read of the epoch before the step is no failure of the section. The chain of the week view ends there, because a gap in the middle gives a wrong change.
    const prior = await priorLine(get, from).catch(() => undefined);
    const inChain = from !== undefined && from === index.chain[1];
    const chain = inChain && prior === undefined ? index.chain.slice(0, 1) : index.chain;
    const chained = await weekLine(get, chain, [line, ...(inChain && prior !== undefined ? [prior] : [])]);
    return { kind: "ready", index, line, prior: prior ?? [], weekLine: chained, bad: file.bad, week: weekView(chained) };
  } catch (error) {
    return { kind: "failed", message: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * This function gives the line of the week view. It starts with the lines that it has, newest epoch first.
 * It reads the next epoch of the chain until the line covers `WEEK_DAYS` days or the chain ends. A failed read of an older epoch ends the chain there, so the view is only shorter.
 */
async function weekLine(get: Fetch, chain: readonly string[], have: readonly (readonly TrendRecord[])[]): Promise<TrendRecord[]> {
  const lines = [...have];
  for (const epoch of chain.slice(lines.length)) {
    const line = chainLine(lines);
    const first = line[0];
    const last = line.at(-1);
    if (first !== undefined && last !== undefined && dayOf(last.night) - dayOf(first.night) >= WEEK_DAYS) break;
    try {
      lines.push(await priorLine(get, epoch));
    } catch {
      break;
    }
  }
  return chainLine(lines);
}

/** This function reads the line of an older epoch. An epoch with no trend file (HTTP 404) gives no records. Each other HTTP error and a read that the network cuts reject, and each caller decides what the page shows then. */
async function priorLine(get: Fetch, epoch: string | undefined): Promise<readonly TrendRecord[]> {
  if (epoch === undefined) return [];
  const res = await get(`${SWEEP_RAW}/epochs/${segment(epoch)}/surrogate-trend.jsonl`, readInit());
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`surrogate-trend.jsonl gave HTTP ${res.status}`);
  return mainLine(parseTrend(await res.text()).records.filter((r) => r.epoch === epoch));
}

// The numbers and the dates of the section.
const signed = (v: number): string => `${v >= 0 ? "+" : ""}${v.toFixed(3)}`;
/** This function gives the words for a count of engine steps, for example `2 engine steps`. */
const stepWords = (steps: number): string => `${steps} engine ${steps === 1 ? "step" : "steps"}`;

/**
 * This function gives the sentences on the engine steps of a week. They give the move of the skill at each step, the sum of the moves and the part of the change inside the epochs.
 * Each step fits the surrogate on new data, so only the part inside the epochs is a change of the sweep. A week with no step gives no sentence.
 */
export function movesNote(change: number, moves: readonly StepMove[]): string {
  if (moves.length === 0) return "";
  const each = moves.map((m) => `${esc(shortDate(m.night))}: ${m.move === null ? "no skill on one side" : signed(m.move)}`).join(", ");
  const head = ` The two nights are ${stepWords(moves.length)} apart (${each}).`;
  if (moves.some((m) => m.move === null)) return `${head} One step has no move, so the part of the change inside the epochs is not known.`;
  const atSteps = moves.reduce((sum, m) => sum + m.move!, 0);
  return `${head} The steps moved the skill by ${signed(atSteps)}, and the nights inside the epochs by ${signed(change - atSteps)}. Each step fits the surrogate on new data, so only the part inside the epochs is a change of the sweep.`;
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** This function gives a short date, for example `Nov 3`. */
export const shortDate = (date: string): string => `${MONTHS[Number(date.slice(5, 7)) - 1] ?? "?"} ${Number(date.slice(8, 10))}`;
/** This function gives a number for an SVG attribute, with at most 1 decimal. */
const n = (v: number): string => (Number.isFinite(v) ? String(Math.round(v * 10) / 10) : "0");

/** This function gives a step of 1, 2, 2.5 or 5 times a power of 10, near `span / count`. */
function niceStep(span: number, count: number): number {
  const raw = Math.max(span, 1e-9) / count;
  const p = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 2.5, 5, 10].find((m) => m * p >= raw) ?? 10) * p;
}

/** One line of a chart: its points (a `null` value is a gap), its class and its label at the end. */
interface Series {
  readonly cls: string;
  readonly label: string;
  readonly values: readonly (number | null)[];
  readonly format: (v: number) => string;
}

/** This function moves the labels at the end of the lines apart, so that two labels do not overlap. */
function spread(ys: readonly number[], gap: number, top: number, bottom: number): number[] {
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < order.length; k++) order[k]!.y = Math.max(order[k]!.y, order[k - 1]!.y + gap);
  const over = (order.at(-1)?.y ?? 0) - bottom;
  if (over > 0) for (const o of order) o.y -= over;
  for (let k = 0; k < order.length; k++) order[k]!.y = Math.max(order[k]!.y, top + k * gap);
  const out = new Array<number>(ys.length);
  for (const o of order) out[o.i] = o.y;
  return out;
}

/** The input of a line chart. */
interface ChartSpec {
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly nights: readonly string[];
  readonly lo: number;
  readonly hi: number;
  readonly yFormat: (v: number) => string;
  readonly series: readonly Series[];
  /** The band of the first series: q10 and q90 for each night. */
  readonly band?: readonly ({ readonly lo: number; readonly hi: number } | null)[];
  /** The value of a stronger grid line, for example 0. */
  readonly base?: number;
  /** The text of the hover note of each night. */
  readonly notes: readonly string[];
  /** The index of the first night of each new epoch. The lines stop before each of them, and a marked line shows each step. */
  readonly stepsAt?: readonly number[];
}

/** A label of a step mark needs this count of pixels. A step closer than this to the last label has a mark with no label. */
const STEP_LABEL_PX = 72;

/**
 * This function gives a line chart as an inline SVG of `width` pixels. The x axis is the night, the y axis is one measure.
 * Each night has a hover target with a note. Each line has its label at its last point.
 */
function lineChart(spec: ChartSpec): string {
  const { width, height, nights } = spec;
  const m = { top: 14, right: 104, bottom: 26, left: 44 };
  const pw = Math.max(40, width - m.left - m.right);
  const ph = height - m.top - m.bottom;
  const days = nights.map(dayOf);
  const d0 = days[0] ?? 0;
  const d1 = days.at(-1) ?? 0;
  const x = (i: number): number => m.left + (d1 === d0 ? pw / 2 : ((days[i]! - d0) / (d1 - d0)) * pw);
  const step = niceStep(spec.hi - spec.lo, 4);
  const lo = Math.floor(spec.lo / step) * step;
  const hi = Math.max(lo + step, Math.ceil(spec.hi / step) * step);
  const y = (v: number): number => m.top + ((hi - v) / (hi - lo)) * ph;
  const parts: string[] = [];
  // The grid and the y axis.
  for (let k = 0; lo + k * step <= hi + step / 1000; k++) {
    const v = lo + k * step;
    const strong = spec.base !== undefined && Math.abs(v - spec.base) < step / 1000;
    parts.push(`<line class="grid${strong ? " base" : ""}" x1="${m.left}" x2="${n(m.left + pw)}" y1="${n(y(v))}" y2="${n(y(v))}" />`);
    parts.push(`<text class="axis" x="${m.left - 6}" y="${n(y(v) + 4)}" text-anchor="end">${esc(spec.yFormat(Math.abs(v) < 1e-9 ? 0 : v))}</text>`);
  }
  // The x axis: at most one date for each 64 pixels, and always the last night.
  const room = Math.max(1, Math.floor(pw / 64));
  const every = Math.max(1, Math.ceil(nights.length / room));
  nights.forEach((night, i) => {
    if ((nights.length - 1 - i) % every !== 0) return;
    parts.push(`<text class="axis" x="${n(x(i))}" y="${height - 8}" text-anchor="middle">${esc(shortDate(night))}</text>`);
  });
  // The band: a polygon over each run of nights with a value, or a bar for a single night.
  if (spec.band) {
    let run: number[] = [];
    const flush = (): void => {
      if (run.length === 1) {
        const i = run[0]!;
        const b = spec.band![i]!;
        parts.push(`<rect class="band" x="${n(x(i) - 9)}" y="${n(y(b.hi))}" width="18" height="${n(Math.max(1, y(b.lo) - y(b.hi)))}" rx="4" />`);
      } else if (run.length > 1) {
        const top = run.map((i) => `${n(x(i))},${n(y(spec.band![i]!.hi))}`);
        const bottom = [...run].reverse().map((i) => `${n(x(i))},${n(y(spec.band![i]!.lo))}`);
        parts.push(`<polygon class="band" points="${[...top, ...bottom].join(" ")}" />`);
      }
      run = [];
    };
    spec.band.forEach((b, i) => (b === null ? flush() : run.push(i)));
    flush();
  }
  const stepsAt = (spec.stepsAt ?? []).filter((i) => i > 0 && i < nights.length);
  let labelEnd = Number.NEGATIVE_INFINITY;
  for (const i of stepsAt) {
    const at = (x(i - 1) + x(i)) / 2;
    parts.push(`<line class="epoch-step" x1="${n(at)}" x2="${n(at)}" y1="${m.top}" y2="${m.top + ph}" />`);
    if (at < labelEnd || at + STEP_LABEL_PX > width) continue;
    parts.push(`<text class="axis" x="${n(at + 4)}" y="${m.top + 10}">new engines</text>`);
    labelEnd = at + STEP_LABEL_PX;
  }
  // The lines, their points and their labels.
  const ends: { readonly cls: string; readonly text: string; readonly x: number; readonly y: number }[] = [];
  for (const s of spec.series) {
    let d = "";
    let pen = false;
    s.values.forEach((v, i) => {
      if (stepsAt.includes(i)) pen = false;
      if (v === null) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${n(x(i))} ${n(y(v))}`;
      pen = true;
    });
    if (d !== "") parts.push(`<path class="line ${s.cls}" d="${d}" />`);
    s.values.forEach((v, i) => {
      if (v !== null) parts.push(`<circle class="dot ${s.cls}" cx="${n(x(i))}" cy="${n(y(v))}" r="4" />`);
    });
    const last = s.values.reduce<number>((acc, v, i) => (v === null ? acc : i), -1);
    if (last >= 0) ends.push({ cls: s.cls, text: `${s.label} ${s.format(s.values[last]!)}`, x: x(last), y: y(s.values[last]!) });
  }
  const ly = spread(
    ends.map((e) => e.y + 4),
    14,
    m.top + 4,
    m.top + ph + 4,
  );
  ends.forEach((e, i) => parts.push(`<text class="end ${e.cls}" x="${n(e.x + 10)}" y="${n(ly[i]!)}">${esc(e.text)}</text>`));
  // The hover targets: one column for each night, from the middle to the night before to the middle to the night after.
  nights.forEach((_, i) => {
    const left = i === 0 ? m.left : (x(i - 1) + x(i)) / 2;
    const right = i === nights.length - 1 ? m.left + pw : (x(i) + x(i + 1)) / 2;
    parts.push(`<rect class="hit" x="${n(left)}" y="${m.top}" width="${n(Math.max(1, right - left))}" height="${n(ph)}"><title>${esc(spec.notes[i] ?? "")}</title></rect>`);
  });
  return `<svg class="trend-svg" width="${n(width)}" height="${height}" viewBox="0 0 ${n(width)} ${height}" role="img" aria-label="${esc(spec.label)}">${parts.join("")}</svg>`;
}

/** This function gives the chart of the held-out median skill, its q10 to q90 band and the in-sample median. */
export function skillChart(line: readonly TrendRecord[], width: number, stepsAt: readonly number[] = []): string {
  const vals = line.flatMap((r) => [r.skill?.q10, r.skill?.q90, r.inSampleSkill?.median].filter((v): v is number => v !== undefined));
  return lineChart({
    label: "The held-out median skill of each night, with the band from q10 to q90, and the in-sample median skill",
    width,
    height: 240,
    stepsAt,
    nights: line.map((r) => r.night),
    lo: Math.min(0, ...vals),
    hi: Math.max(0, ...vals),
    yFormat: (v) => v.toFixed(2),
    base: 0,
    band: line.map((r) => (r.skill ? { lo: r.skill.q10, hi: r.skill.q90 } : null)),
    series: [
      { cls: "s2", label: "in-sample", values: line.map((r) => r.inSampleSkill?.median ?? null), format: f3 },
      { cls: "s1", label: "held-out", values: line.map((r) => r.skill?.median ?? null), format: f3 },
    ],
    notes: line.map((r) =>
      r.skill
        ? `${r.night}: held-out median ${f3(r.skill.median)} (q10 ${f3(r.skill.q10)}, q90 ${f3(r.skill.q90)}), in-sample median ${r.inSampleSkill ? f3(r.inSampleSkill.median) : "none"}`
        : `${r.night}: no held-out skill, because no cell has 20 rows or more`,
    ),
  });
}

/** This function gives the chart of the guard lines: the cells with rows, the cells with 20 rows or more and the covered cells. */
export function guardChart(line: readonly TrendRecord[], width: number, stepsAt: readonly number[] = []): string {
  const count = (v: number): string => String(Math.round(v));
  return lineChart({
    label: "The count of the cells with rows, of the cells with 20 rows or more, and of the covered cells, for each night",
    width,
    height: 190,
    stepsAt,
    nights: line.map((r) => r.night),
    lo: 0,
    hi: Math.max(1, ...line.map((r) => r.withRows)),
    yFormat: count,
    series: [
      { cls: "s0", label: "with rows", values: line.map((r) => r.withRows), format: count },
      { cls: "s2", label: "20+ rows", values: line.map((r) => r.eligible), format: count },
      { cls: "s1", label: "covered", values: line.map((r) => r.covered), format: count },
    ],
    notes: line.map((r) => `${r.night}: ${r.covered} covered of ${r.withRows} cells with rows (${pct(r.share)}), ${r.eligible} cells with 20 rows or more`),
  });
}

const tile = (label: string, value: string, hint: string): string =>
  `<div class="tile"><div class="tile-label">${esc(label)}</div><div class="tile-value">${value}</div><div class="tile-hint">${hint}</div></div>`;

const grouped = (v: number): string => v.toLocaleString("en");
/** This function gives a count with its sign, for example `+133`. */
const signedCount = (v: number): string => `${v > 0 ? "+" : ""}${grouped(v)}`;
/** This function gives a share of the whole space with 1 decimal, because the first shares are only a few percent. */
const spaceShare = (share: number): string => `${(100 * share).toFixed(1)}%`;
/** This function gives the covered cells of a night, with their share of the whole space when the record states the space. */
const spaceText = (c: SpaceCoverage): string => (c.total === null || c.share === null ? grouped(c.covered) : `${grouped(c.covered)} (${spaceShare(c.share)} of the space)`);

/** The words of each cause of a skill that did not rise (`CoverageWeek`). */
const CAUSE_TEXT: Readonly<Record<NonNullable<CoverageWeek["cause"]>, string>> = {
  "new-engines": "The engines changed in this week, so the sweep started its counts again.",
  "no-rows": "The sweep added no rows, so the fit has no new data.",
  wider: "The sweep covered new cells, and the skill is a median over all of them. So the model is wider, and it is not better inside one cell.",
  "same-cells": "The sweep added rows, but no new covered cell. More rows of the same cells do not make the model better.",
};

/** This function gives the line on the coverage of the whole space over the week, and the cause of a skill that did not rise. */
export function coverageNote(week: WeekView, line: readonly TrendRecord[]): string {
  const c = coverageWeek(week, line);
  if (c === null) return "";
  const [badge, word] = c.covered > 0 ? ["good", "Coverage up"] : ["warn", c.covered === 0 ? "Coverage flat" : "Coverage down"];
  const cause = c.cause === null ? "" : ` <strong>Why the skill did not rise:</strong> ${CAUSE_TEXT[c.cause]}`;
  return `<p class="week-note"><span class="badge ${badge}">${word}</span> The covered cells went from ${spaceText(c.prior)} to ${spaceText(c.latest)}: ${signedCount(c.covered)}. The cells with rows changed by ${signedCount(c.withRows)}, and the rows by ${signedCount(c.rows)}.${cause}</p>`;
}

function tiles(r: TrendRecord, line: readonly TrendRecord[]): string {
  const space = spaceCoverage(r, line);
  const gap = r.skill && r.inSampleSkill ? r.inSampleSkill.median - r.skill.median : null;
  return `<div class="tiles trend-tiles">
    ${tile("Held-out median skill", r.skill ? f3(r.skill.median) : "none", r.skill ? `q10 ${f3(r.skill.q10)} to q90 ${f3(r.skill.q90)}, over ${r.eligible} cells` : "No cell has 20 rows or more")}
    ${tile("Overfit gap", gap === null ? "none" : f3(gap), r.inSampleSkill ? `In-sample median ${f3(r.inSampleSkill.median)} minus held-out` : "No in-sample skill")}
    ${tile("Covered share", pct(r.share), `${r.covered} of ${r.withRows} cells with rows`)}
    ${space.share === null || space.total === null ? "" : tile("Share of the whole space", spaceShare(space.share), `${grouped(space.covered)} of ${grouped(space.total)} cells`)}
    ${tile("λ (penalty)", `${esc(r.lambda)}${r.lambdaAtEdge ? ` <span class="badge warn">at the edge</span>` : ""}`, r.lambdaAtEdge ? "The smallest or largest value of the list" : "Inside the list of the fit")}
    ${tile("Rows", r.rows.toLocaleString("en"), "One config on one input, with a score")}
    ${tile("Configs", r.configs.toLocaleString("en"), `With ${r.withRows} cells with rows`)}
  </div>`;
}

/** This function gives the note of an epoch with no trend record. An epoch of the engine spaces gets none at any time, so its note does not name a next night. */
export function noTrendNote(epoch: string): string {
  if (spaceNameOf({ epoch }) === "bench") return weekNote({ kind: "none" });
  return `<p class="week-note"><span class="badge">No trend</span> The nights of this epoch search the spaces of the two engines. The coverage surrogate reads only the bench space, so this epoch gets no trend record.</p>`;
}

/** This function gives the note of the week view. */
export function weekNote(week: WeekView): string {
  switch (week.kind) {
    case "none":
      return `<p class="week-note">This epoch has no trend record yet. The first record comes with the next night.</p>`;
    case "one":
      return `<p class="week-note">One night so far. The trend starts with the next night.</p>`;
    case "young":
      return `<p class="week-note">${week.nights} nights so far, from ${esc(week.first.night)} to ${esc(week.latest.night)}${week.steps > 0 ? `, over ${stepWords(week.steps)}` : ""}. The week view starts on ${esc(week.startsOn)}.</p>`;
    case "no-skill":
      return `<p class="week-note">No week view: the night ${esc(week.latest.skill === null ? week.latest.night : week.prior.night)} has no held-out skill, because no cell has 20 rows or more.</p>`;
    default: {
      const from = `${f3(week.prior.skill!.median)} on ${esc(week.prior.night)}`;
      const to = `${f3(week.latest.skill!.median)} on ${esc(week.latest.night)}`;
      const change = `The held-out median skill changed by ${signed(week.change)}, from ${from} to ${to}.${movesNote(week.change, week.moves)}`;
      if (week.kind === "flat")
        return `<p class="week-note flat"><span class="badge warn">Flat week</span> <strong>Flat week: a finding to explain.</strong> ${change} A change below ${FLAT_WEEK} is flat.</p>`;
      if (week.kind === "rising") return `<p class="week-note rising"><span class="badge good">Rising</span> ${change}</p>`;
      return `<p class="week-note falling"><span class="badge bad">Falling</span> ${change}</p>`;
    }
  }
}

function table(line: readonly TrendRecord[]): string {
  const q = (s: TrendRecord["skill"]): string => (s ? `${f3(s.median)} <span class="ci">[${f3(s.q10)}, ${f3(s.q90)}]</span>` : "none");
  const rows = [...line]
    .reverse()
    .map(
      (r) =>
        `<tr><td>${esc(r.night)}</td><td class="num">${q(r.skill)}</td><td class="num">${r.inSampleSkill ? f3(r.inSampleSkill.median) : "none"}</td><td class="num">${r.covered} / ${r.withRows} (${pct(r.share)})</td><td class="num">${r.eligible}</td><td class="num">${esc(r.lambda)}${r.lambdaAtEdge ? " edge" : ""}</td><td class="num">${r.rows.toLocaleString("en")}</td><td class="num"><a href="${runUrl(r.run)}">${esc(r.run)}</a></td></tr>`,
    )
    .join("");
  return `<details class="more"><summary>The numbers of each night (${line.length})</summary>
    <div class="scroll scroll-cue" tabindex="0" aria-label="The numbers of each night"><table class="table"><thead><tr><th>Night</th><th class="num">Held-out skill [q10, q90]</th><th class="num">In-sample</th><th class="num">Covered</th><th class="num">20+ rows</th><th class="num">λ</th><th class="num">Rows</th><th class="num">CI run</th></tr></thead><tbody>${rows}</tbody></table></div>
  </details>`;
}

/** This function gives the line about the result of the last night of the sweep. The rule is the rule of the job `night-check.yml`. */
export function nightNote(index: SweepIndex, now: Date): string {
  const v = nightVerdict(index.entry.last, index.entry.missing, nightDue(now));
  const runs = `<a href="${REPO}/actions/workflows/sweep.yml">the runs of the sweep</a>`;
  if (v.state === "late") {
    const nights = v.lateNights === 1 ? "1 night has" : `${v.lateNights} nights have`;
    return `<p class="week-note falling" role="status"><span class="badge bad">Late</span> <strong>${nights} no result.</strong> The last night is ${shortDate(v.last)}, and the night of ${shortDate(v.due)} is due. See ${runs}.</p>`;
  }
  if (v.state === "partial") return `<p class="week-note flat"><span class="badge warn">Partial</span> The last night is ${shortDate(v.last)}. ${v.missing} planned pairs of it gave no value. See ${runs}. ${esc(LOST_METHOD_NOTE)}</p>`;
  return `<p class="week-note rising"><span class="badge good">On time</span> The last night is ${shortDate(v.last)}.</p>`;
}

/** This function gives the line on the step between two epochs. The step is a measure of the engines, not a part of the skill line. */
export function stepNote(step: StepFacts | null): string {
  if (step === null) return "";
  const ratio = (v: number | null): string => (v === null ? "no ratio" : `×${v.toFixed(3)}`);
  if (step.pairs === 0) return `<p class="week-note flat"><span class="badge warn">Step</span> The engines changed, and no pair passed the rule: ${step.dropped} pairs dropped.</p>`;
  const zeros = step.zeros.length === 0 ? "" : ` The ratios leave out the pairs with an old value of 0: ${step.zeros.map((z) => `${z.label} ${z.pairs} pairs, ${z.above} now above 0`).join("; ")}.`;
  return `<p class="week-note"><span class="badge">Step</span> The engines changed. On the baseline arm, the median ratio of new to old is fill ${ratio(step.fill)}, hard constraints ${ratio(step.hard)} and crossings ${ratio(step.crossings)}, over ${step.pairs} pairs, with ${step.dropped} dropped.${zeros}</p>${stepRoutesNote(step)}`;
}

/** This function gives the words of one route value of a step. A value with no ratio says why, and it does not read as a pass. */
function stepRouteText(route: StepRouteFacts): string {
  const counts = [
    [route.noOld, "no old value"],
    [route.noNew, "no new value"],
    [route.oldZero, "an old value of 0"],
    [route.mixed, "a sample on one side only"],
  ] as const;
  const present = counts.filter(([n]) => n > 0);
  const reasons = present.map(([n, text]) => `${n} with ${text}`).join(", ");
  if (route.median === null) return `${route.label}: no ratio${present.length === 0 ? "" : ` (${reasons})`}`;
  return `${route.label} ×${route.median.toFixed(3)} over ${route.n} pairs${present.length === 0 ? "" : `, ${reasons}`}`;
}

/** This function gives the line of the route values of a step, with the limits of each. */
function stepRoutesNote(step: StepFacts): string {
  const limit = "The step reads routes only by violation and cap counts.";
  if (step.routes.every((r) => r.median === null)) {
    const what = step.routes.length === 0 ? "This step has no route values." : `${step.routes.map(stepRouteText).join("; ")}.`;
    return `<p class="week-note flat"><span class="badge warn">Routes</span> ${what} ${limit}</p>`;
  }
  return `<p class="week-note"><span class="badge">Routes</span> ${step.routes.map(stepRouteText).join("; ")}. A pack change also moves a detour, because the straight length is its denominator, so a move in a detour alone is no change of a router. A router that shares segments cuts the crossings, so that count alone is no win.</p>`;
}

/** This function gives the line on the cost of the last night. The whole night comes first, and each miss states its side. */
export function costNote(cost: CostFacts | null): string {
  if (cost === null) return "";
  const claim = (name: string, c: CostClaimFacts | null, status: string): string =>
    c === null ? `${name}: ${esc(status)}.` : `${name}: ${Math.round(c.real)} minutes, claim ${Math.round(c.lo)} to ${Math.round(c.hi)}${c.side === "hit" ? "" : c.side === "low" ? ", under the claim" : ", over the claim"}.`;
  const shards = cost.shards === null ? "Shards: no history." : `Shards: ${cost.shards.hits} of ${cost.shards.shards} in the claim, ${cost.shards.low} under and ${cost.shards.high} over.`;
  const missed = cost.jobMinutes?.side === "low" || cost.jobMinutes?.side === "high" || cost.wall?.side === "low" || cost.wall?.side === "high";
  const badge = cost.thin || missed ? "warn" : "good";
  const budget = cost.budget === null ? "" : ` ${esc(cost.budget)}`;
  return `<p class="week-note"><span class="badge ${badge}">Cost</span> The night of ${shortDate(cost.date)}, at probability 0.8. ${claim("Job time", cost.jobMinutes, cost.jobMinutesStatus)} ${claim("Wall time", cost.wall, cost.wallStatus)} ${shards}${budget}</p>`;
}

/** The width of the charts before the page measures the section, in pixels. */
const START_WIDTH = 640;

/** This function gives the HTML of the section for a state. The charts have the width `width`, in pixels. */
export function sweepHtml(state: SweepState, width: number = START_WIDTH, now: Date = new Date()): string {
  if (state.kind === "loading")
    return `<p class="dataline"><span class="badge">Loading</span> The page reads the trend from the branch <code>sweep-data</code>.</p><div class="trend-wait" aria-hidden="true"></div>`;
  if (state.kind === "failed")
    return `<div class="note trend-failed" role="status"><strong>The page did not get the trend.</strong> ${esc(state.message)}. The data is on the branch <a href="${REPO}/tree/sweep-data"><code>sweep-data</code></a>.</div>`;
  const { index, line, bad, week } = state;
  const joined = chartLine(state);
  const stepsAt = epochStarts(joined);
  const latest = line.at(-1);
  const bads = bad > 0 ? `<p class="hint">${bad} ${bad === 1 ? "line" : "lines"} of the file did not pass the check. The page skips them.</p>` : "";
  const source = `<a href="${trendFileUrl(index.latest)}"><code>surrogate-trend.jsonl</code></a>`;
  const night = `${nightNote(index, now)}${stepNote(index.entry.step)}${costNote(index.entry.cost)}`;
  if (latest === undefined)
    return `<p class="dataline"><span class="badge">L52</span> Data of ${source} · epoch <code>${esc(index.latest)}</code></p>${night}${noTrendNote(index.latest)}${week.kind === "none" ? "" : `<p class="hint">The next note is of the epochs before it.</p>${weekNote(week)}`}${bads}`;
  return `
    <p class="dataline"><span class="badge">L52</span> Data of ${source}, night ${esc(latest.night)} · <a href="${runUrl(latest.run)}">CI run ${esc(latest.run)}</a> · epoch <code>${esc(index.latest)}</code> · ${line.length} trend ${line.length === 1 ? "record" : "records"} in ${index.entry.nights} ${index.entry.nights === 1 ? "night" : "nights"}</p>
    ${night}
    ${weekNote(week)}
    ${coverageNote(week, joined)}
    ${tiles(latest, joined)}
    <div class="two trend-charts">
      <figure class="chart"><figcaption>Skill inside the cells, each night</figcaption>
        <div class="legend"><span class="item"><span class="key s1"></span>Held-out median</span><span class="item"><span class="key band"></span>q10 to q90</span><span class="item"><span class="key s2"></span>In-sample median</span></div>
        <div class="trend-plot" data-chart="skill">${skillChart(joined, width, stepsAt)}</div>
        <p class="hint">Higher is better. On the line 0, the model is as good as the mean of each cell. The gap between the two lines is the overfit.</p>
      </figure>
      <figure class="chart"><figcaption>The guard lines: the cells, each night</figcaption>
        <div class="legend"><span class="item"><span class="key s1"></span>Covered</span><span class="item"><span class="key s2"></span>20 rows or more</span><span class="item"><span class="key s0"></span>With rows</span></div>
        <div class="trend-plot" data-chart="guard">${guardChart(joined, width, stepsAt)}</div>
        <p class="hint">A rise of the skill with a drop of the covered cells is no gain. The guard lines show such a drop.</p>
      </figure>
    </div>
    ${table(line)}
    ${bads}`;
}

/** This function gives the line of the charts, which is the line of the week view. A state with no week line gives the epoch before the step and the latest epoch. */
function chartLine(state: Extract<SweepState, { kind: "ready" }>): readonly TrendRecord[] {
  return state.weekLine !== undefined && state.weekLine.length > 0 ? state.weekLine : [...(state.prior ?? []), ...state.line];
}

/** This function draws the charts again at the width of their boxes. */
function fit(root: HTMLElement, line: readonly TrendRecord[], stepsAt: readonly number[]): void {
  for (const box of root.querySelectorAll<HTMLElement>("[data-chart]")) {
    const width = Math.floor(box.clientWidth);
    if (width <= 0 || box.dataset["width"] === String(width)) continue;
    box.dataset["width"] = String(width);
    box.innerHTML = box.dataset["chart"] === "skill" ? skillChart(line, width, stepsAt) : guardChart(line, width, stepsAt);
  }
}

/** This function shows the section in the element `root`: first the loading state, then the trend or the failure. It gives the epochs of the index, newest first, or none after a failed read. */
export async function renderSweep(root: HTMLElement, get: Fetch): Promise<readonly string[]> {
  root.innerHTML = sweepHtml({ kind: "loading" });
  const state = await loadSweep(get);
  root.innerHTML = sweepHtml(state);
  if (state.kind !== "ready") return [];
  if (state.line.length === 0) return state.index.chain;
  const joined = chartLine(state);
  const stepsAt = epochStarts(joined);
  fit(root, joined, stepsAt);
  new ResizeObserver(() => fit(root, joined, stepsAt)).observe(root);
  return state.index.chain;
}
