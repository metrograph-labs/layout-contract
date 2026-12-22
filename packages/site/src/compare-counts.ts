// The block of the compare page that tells how many strategies of each engine the newest cover run measured, and which strategies have no result.
// The build makes the counts (`run-counts.ts`), so this file reads no registry and no data file.
import { esc } from "./ui.ts";

/** One engine of the compare: its registry, and the strategies of it that a run measured. */
export interface EngineCount {
  readonly engine: "packing" | "highways";
  /** The word for the strategies of the engine, in the plural. */
  readonly noun: string;
  readonly measured: number;
  /** The count of the names of the registry of the pinned engine. */
  readonly of: number;
  /** The version of the engine in the build of the site. */
  readonly pinned: string;
  /** The version of the engine in the run. */
  readonly used: string;
  readonly excluded: readonly { readonly name: string; readonly reason: string }[];
}

/** The counts of the compare, with the run that they come from. */
export interface CompareCounts {
  readonly run: string;
  readonly date: string;
  /** The pairs of the run, from its record. */
  readonly pairs: number;
  readonly engines: readonly EngineCount[];
}

/** This function gives the line of one engine, and the list of its strategies with no result, in groups of the same reason. */
function engineHtml(e: EngineCount): string {
  const versions = e.used === e.pinned ? `<code>${esc(e.engine)}</code> ${esc(e.pinned)}` : `<code>${esc(e.engine)}</code> ${esc(e.pinned)}. The run used ${esc(e.used)}`;
  const line = `<strong>${e.measured}</strong> of the ${e.of} ${esc(e.noun)} of ${versions}.`;
  if (e.excluded.length === 0) return `<li>${line}</li>`;
  const reasons = [...new Set(e.excluded.map((x) => x.reason))];
  const groups = reasons.map((reason) => `<p>${esc(reason)}</p><p>${e.excluded.filter((x) => x.reason === reason).map((x) => `<code>${esc(x.name)}</code>`).join(", ")}</p>`);
  return `<li>${line}<details class="more"><summary>${e.excluded.length} ${esc(e.noun)} with no result</summary>${groups.join("")}</details></li>`;
}

/** This function gives the block of the compare page that tells what the newest cover run measured. With no run it gives an empty text. */
export function compareCountsHtml(counts: CompareCounts | undefined): string {
  if (counts === undefined) return "";
  const href = `https://github.com/metrograph-labs/layout-contract/actions/runs/${encodeURIComponent(counts.run)}`;
  return `<div class="hint" id="compare-counts"><p>The <a href="${esc(href)}">cover run of ${esc(counts.date)}</a> raced ${counts.pairs.toLocaleString("en-US")} pairs. The runs of its engine versions have results for:</p><ul>${counts.engines.map(engineHtml).join("")}</ul></div>`;
}
