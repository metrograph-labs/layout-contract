// The compaction after the route on the site: the section with the results over the corpus, and the picture before and after of the playground.
import type { CompactPair, CompactReport, RatioSpread } from "@layout-contract/joint/browser";
import { pairSvg } from "./draw.ts";
import type { PairView } from "./protocol.ts";
import { esc, f3, pct } from "./ui.ts";

/** The data of the section: the report, and the versions of the engines of its run. */
export interface CompactionData extends CompactReport {
  readonly versions: Readonly<Record<string, string>>;
}

/** The schema of the file `data/joint-compact.json`. */
export const COMPACTION_SCHEMA = "joint-compact/1";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const isRatio = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;

/** This function tells if a value is a spread with its five ratios in order. */
function isSpread(v: unknown): v is RatioSpread {
  if (!isObj(v)) return false;
  const all = [v["least"], v["low"], v["median"], v["high"], v["most"]];
  return all.every(isRatio) && all.every((x, i) => i === 0 || (all[i - 1] as number) <= (x as number));
}

/** This function gives the faults of a file of the compaction. An empty list tells that the file is good. */
export function checkCompaction(v: unknown): string[] {
  if (!isObj(v)) return ["the file is not an object"];
  const out: string[] = [];
  if (v["schema"] !== COMPACTION_SCHEMA) out.push(`the schema is not ${COMPACTION_SCHEMA}`);
  const { versions, pairs, inputs } = v;
  if (!isObj(versions) || !Object.values(versions).every((x) => typeof x === "string")) out.push("versions is not a record of texts");
  if (typeof v["corpus"] !== "string" || !isCount(v["maxBoxes"]) || !isCount(inputs) || !isCount(v["skipped"])) out.push("corpus, maxBoxes, inputs or skipped is not good");
  if (!Array.isArray(pairs) || pairs.length === 0) return [...out, "pairs is not a list with pairs"];
  pairs.forEach((p: unknown, k) => {
    if (!isObj(p) || typeof p["pair"] !== "string" || ![p["inputs"], p["moved"], p["refused"], p["crossed"]].every(isCount) || !isSpread(p["area"]) || !isSpread(p["length"])) return void out.push(`pairs[${k}] is not a pair of the compaction`);
    const { shaped } = p;
    if (shaped !== undefined && !(isObj(shaped) && isCount(shaped["inputs"]) && isCount(shaped["moved"]) && isRatio(shaped["area"]))) out.push(`shaped of pairs[${k}] is not good`);
    if ((p["moved"] as number) > (p["inputs"] as number) || (isCount(inputs) && (p["inputs"] as number) > inputs)) out.push(`pairs[${k}] counts more inputs than it has`);
  });
  return out;
}

/** This function gives the drawing of a spread: a line for the range, a bar for the middle half and a mark at the median. The right end is the ratio 1. */
export function spreadSvg(s: RatioSpread, from: number): string {
  const x = (v: number): string => `${(Math.max(0, Math.min(1, (v - from) / (1 - from))) * 100).toFixed(1)}%`;
  const width = (a: number, b: number): string => `${Math.max(0, parseFloat(x(b)) - parseFloat(x(a))).toFixed(1)}%`;
  return `<svg class="spread" width="100%" height="14" role="img" aria-label="${esc(`from ${f3(s.least)} to ${f3(s.most)}, median ${f3(s.median)}`)}"><rect class="spread-range" x="${x(s.least)}" y="6" width="${width(s.least, s.most)}" height="2" /><rect class="spread-half" x="${x(s.low)}" y="3" width="${width(s.low, s.high)}" height="8" /><line class="spread-median" x1="${x(s.median)}" x2="${x(s.median)}" y1="0" y2="14" /></svg>`;
}

/** This function gives the HTML of the section. The pairs with the smallest median area come first. */
export function compactionHtml(d: CompactionData): string {
  const pairs = [...d.pairs].sort((a, b) => a.area.median - b.area.median || (a.pair < b.pair ? -1 : 1));
  const from = Math.floor(Math.min(...pairs.map((p) => p.area.least)) * 10) / 10;
  const best = pairs[0]!;
  const row = (p: CompactPair): string =>
    `<tr><td><code>${esc(p.pair)}</code></td><td class="spread-cell">${spreadSvg(p.area, from)}</td><td class="num">${f3(p.area.median)}</td><td class="num">${f3(p.length.median)}</td><td class="num">${p.moved} of ${p.inputs}</td><td class="num">${p.shaped === undefined ? "–" : f3(p.shaped.area)}</td></tr>`;
  const kept = pairs.every((p) => p.refused === 0 && p.crossed === 0);
  const versions = Object.entries(d.versions).map(([name, version]) => `${esc(name)} ${esc(version)}`).join(" · ");
  return `<h3>The compaction after the route</h3>
    <p>After the route, this pass moves the boxes and the routes together into the free room. No route gets a new bend. ${kept ? "In this run, no crossing changed and no layout broke a hard rule more." : "In this run, some layouts had a changed crossing or kept their old layout."}</p>
    <p>The best result is for <code>${esc(best.pair)}</code>: half of its layouts take ${pct(1 - best.area.median)} less area or more. <a href="playground.html#pair=${encodeURIComponent(best.pair)}&amp;compact=1">See one layout before and after</a>.</p>
    <div class="scroll scroll-cue" tabindex="0" aria-label="The compaction of each pair"><table class="table"><thead><tr><th>Pair</th><th>Area, from ${from.toFixed(1)} to 1</th><th class="num">Median area</th><th class="num">Median route length</th><th class="num">Inputs with a move</th><th class="num">Median area in a shape</th></tr></thead><tbody>${pairs.map(row).join("")}</tbody></table></div>
    <p class="hint">Each number is the new value divided by the old value, so a value below 1 is a gain. The line is the range, the bar is the middle half of the inputs, and the mark is the median.</p>
    <p class="hint">${d.inputs} inputs of <code>${esc(d.corpus)}</code> with ${d.maxBoxes} boxes or fewer, ${versions}. ${d.skipped === 0 ? "" : `${d.skipped} layouts are above the limit of the pass. `}The table tells nothing about larger inputs, and no default uses the pass.</p>`;
}

/** This function gives the words of the compaction of one layout, from the measures of its record. */
export function compactionText(before: Readonly<Record<string, number>>, after: Readonly<Record<string, number>>): string {
  if (after["compact.refused"] === 1) return "The new layout broke a hard rule more, so the pair keeps its layout.";
  const moved = after["compact.moved"] ?? 0;
  if (moved === 0) return "The layout has no free room, so no box moved.";
  const change = (name: string): string | undefined => {
    const [a, b] = [before[name], after[name]];
    if (a === undefined || b === undefined || a <= 0) return undefined;
    const d = (1 - b / a) * 100;
    return `${Math.abs(d).toFixed(1)}% ${d >= 0 ? "less" : "more"}`;
  };
  const [area, length] = [change("pack.area"), change("joint.route.length")];
  return `${moved} ${moved === 1 ? "box" : "boxes"} moved.${area === undefined ? "" : ` The layout has ${area} area.`}${length === undefined ? "" : ` The routes have ${length} length.`}`;
}

/** This function gives the picture of a pair before its compaction, with the words of the change. The two pictures have one scale, so a reader can compare them. */
export function beforeHtml(before: PairView, after: PairView, words: string): string {
  const scale = { w: Math.max(before.w, after.w), h: Math.max(before.h, after.h) };
  return `<figure class="result-figure" id="pg-before">${pairSvg(before, `The layout of ${before.pair} before the compaction`, scale)}<figcaption>Before the compaction: <code>${esc(before.pair)}</code>. ${esc(words)}</figcaption></figure>`;
}
