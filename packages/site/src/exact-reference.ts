// The section "The exact reference on small inputs" of the joint benchmark: the ratio of each pair to the best layout on a grid.
import type { ExactReference, ReferencePair } from "@layout-contract/joint/browser";
import { partsOfPair } from "@layout-contract/joint/pair-id";
import { esc, f3 } from "./ui.ts";

/** The data of the section: the reference, and the versions of the engines of its run. */
export interface ExactReferenceData extends ExactReference {
  readonly versions: Readonly<Record<string, string>>;
}

/** The schema of the file `data/joint-exact.json`. */
export const EXACT_REFERENCE_SCHEMA = "joint-exact/1";

/** The count of the pairs that the section shows before its list is open. */
const TOP = 8;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const isRatio = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;

/** This function gives the faults of a file of the exact reference. An empty list tells that the file is good. */
export function checkExactReference(v: unknown): string[] {
  if (!isObj(v)) return ["the file is not an object"];
  const out: string[] = [];
  if (v["schema"] !== EXACT_REFERENCE_SCHEMA) out.push(`the schema is not ${EXACT_REFERENCE_SCHEMA}`);
  const versions = v["versions"];
  if (!isObj(versions) || !Object.values(versions).every((x) => typeof x === "string")) out.push("versions is not a record of texts");
  const { inputs, pairs, none, best } = v;
  if (best !== undefined && !(isObj(best) && [best["least"], best["median"], best["most"]].every(isRatio))) out.push("best is not a median with its range");
  if (!Array.isArray(none) || !none.every((x) => typeof x === "string")) out.push("none is not a list of pairs");
  if (!Array.isArray(inputs) || inputs.length === 0) return [...out, "inputs is not a list with inputs"];
  if (!Array.isArray(pairs) || pairs.length === 0) return [...out, "pairs is not a list with pairs"];
  inputs.forEach((i: unknown, k) => {
    if (!isObj(i) || typeof i["id"] !== "string" || !isCount(i["boxes"]) || !isCount(i["edges"]) || !isRatio(i["cost"]) || !(i["best"] === undefined || isRatio(i["best"]))) out.push(`inputs[${k}] is not an input of the reference`);
  });
  pairs.forEach((p: unknown, k) => {
    if (!isObj(p) || typeof p["pair"] !== "string" || !isCount(p["inputs"]) || !isCount(p["misses"]) || !isCount(p["below"]) || ![p["least"], p["median"], p["most"]].every(isRatio)) out.push(`pairs[${k}] is not a pair of the reference`);
    else if (p["inputs"] + p["misses"] !== inputs.length) out.push(`pairs[${k}] does not count each input one time`);
  });
  return out;
}

/** This function gives the html of the section. The pairs with a layout on each input come first, and the other pairs are a count with their routers. */
export function exactReferenceHtml(d: ExactReferenceData): string {
  const all = d.pairs.filter((p) => p.misses === 0);
  const some = d.pairs.filter((p) => p.misses > 0);
  const below = d.pairs.filter((p) => p.below > 0).length;
  const sizes = d.inputs.map((i) => i.boxes);
  const row = (p: ReferencePair): string => `<tr><td><code>${esc(p.pair)}</code></td><td class="num">${f3(p.median)}</td><td class="num">${f3(p.least)}</td><td class="num">${f3(p.most)}</td></tr>`;
  const table = (list: readonly ReferencePair[], label: string): string =>
    `<div class="scroll scroll-cue" tabindex="0" aria-label="${esc(label)}"><table class="table"><thead><tr><th>Pair</th><th class="num">Median ratio</th><th class="num">Least</th><th class="num">Most</th></tr></thead><tbody>${list.map(row).join("")}</tbody></table></div>`;
  const routers = [...new Set([...some.map((p) => p.pair), ...d.none].map((pair) => partsOfPair(pair).router))].sort();
  const versions = Object.entries(d.versions).map(([name, version]) => `${esc(name)} ${esc(version)}`).join(" · ");
  return `<h3>The exact reference on small inputs</h3>
    <p>An integer program places the boxes and routes the edges together on a grid. Its solution is the best layout on that grid. The ratio of a pair is its cost divided by the best cost.</p>
    ${d.best === undefined ? "" : `<p>The best pair of each input has a median ratio of <strong>${f3(d.best.median)}</strong>, from ${f3(d.best.least)} to ${f3(d.best.most)}.</p>`}
    ${table(all.slice(0, TOP), "The first pairs of the exact reference")}
    ${all.length > TOP ? `<details class="more"><summary>All ${all.length} pairs with a layout on each input</summary>${table(all, "All pairs of the exact reference")}</details>` : ""}
    ${some.length + d.none.length === 0 ? "" : `<p class="hint">${some.length + d.none.length} more pairs break a hard rule on some inputs, so the table does not have them. Their routers are ${routers.map((r) => `<code>${esc(r)}</code>`).join(", ")}.</p>`}
    <p class="hint">${d.inputs.length} made-up inputs with ${Math.min(...sizes)} to ${Math.max(...sizes)} boxes, ${versions}. The cost is half the outline of the boxes and the length of all routes.</p>
    <p class="hint">The best layout on the grid is a reference and not a limit. A layout off the grid can have a lower cost: ${below === 0 ? "no pair has one here" : `${below} of the pairs ${below === 1 ? "has" : "have"} one here`}. The reference tells nothing about larger inputs, and no default uses it.</p>`;
}
