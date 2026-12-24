/**
 * The data stamps of the measured pages. The file `data/stamps.json` names the runs of each measured page.
 * The build puts the stamp line in the page, and the freshness gate of the Pages workflow reads the same file.
 * This file runs only at build time, because the root of `@mark1russell7/site-pages` imports Node.js.
 */

import { type DataStamps, MAX_MINORS_BEHIND, parseDataStamps, renderDataStamp } from "@mark1russell7/site-pages";
import type { StalenessVerdictFile } from "@layout-contract/joint/browser";
import type { JointData } from "./data.ts";
import { ENGINE_SCOPE, type EngineOnNpm, type NpmRead, type StartRead } from "./kpi.ts";

/** The mark in the html of a measured page. The build replaces the mark with the stamp line of the page. */
const MARK = "<!-- data-stamp -->";

/** The page that shows the joint runs. Each other stamped page gets the same comparison. */
const HOME = "index.html";

/** This function reads the text of `data/stamps.json`. A bad file stops the build with its faults. */
export function readStamps(text: string): DataStamps {
  const parsed = parseDataStamps(JSON.parse(text));
  if (!parsed.ok) throw new Error(`The file data/stamps.json is not good:\n- ${parsed.faults.join("\n- ")}`);
  return parsed.stamps;
}

/**
 * This function compares the stamp of each page with the newest joint run. An empty result tells that they agree.
 * Thus a new data file cannot land with the stamp of the run before it.
 *
 * @param stamps - The content of `data/stamps.json`.
 * @param run - The newest joint run of `data/joint/`.
 */
export function stampFaults(stamps: DataStamps, run: Pick<JointData, "run" | "date" | "versions">): string[] {
  if (!stamps.pages.some((p) => p.page === HOME)) return [`The file data/stamps.json has no stamp for ${HOME}.`];
  return stamps.pages.flatMap((page) => pageFaults(page, run));
}

/** This function gives the start of a run from the stamps, in UTC, or undefined when no page names the run. */
export function startOfRun(stamps: DataStamps, run: string): string | undefined {
  return stamps.pages.flatMap((p) => p.runs).find((r) => r.id === run)?.date;
}

/** This function compares the stamp of one page with the newest joint run. */
function pageFaults(page: DataStamps["pages"][number], run: Pick<JointData, "run" | "date" | "versions">): string[] {
  const stamped = page.runs.find((r) => r.id === run.run);
  if (stamped === undefined) return [`The stamp of ${page.page} does not name the run ${run.run}, the newest joint run.`];
  const faults: string[] = [];
  if (stamped.date.slice(0, 10) > run.date) faults.push(`The stamp of the run ${run.run} has the date ${stamped.date}, after the date ${run.date} of its data.`);
  for (const [name, version] of Object.entries(run.versions)) {
    const inStamp = stamped.engines[`${ENGINE_SCOPE}${name}`];
    if (inStamp !== version) faults.push(`The stamp of the run ${run.run} gives ${name} ${String(inStamp)}, and its data gives ${version}.`);
  }
  return faults;
}

/**
 * This function finds an engine that changed while a run is in flight. An empty result tells that the repository still has the engines of the run.
 * A raise of an engine during a run makes the data old before it lands. A resume of the run then cannot start from the main branch.
 *
 * @param stamps - The content of `data/stamps.json`.
 * @param installed - The version of each engine that the joint benchmark uses, by its package name.
 */
export function inFlightFaults(stamps: DataStamps, installed: Readonly<Record<string, string>>): string[] {
  const runs = new Map(stamps.pages.flatMap((p) => (p.inFlight === undefined ? [] : [[p.inFlight.id, p.inFlight] as const])));
  return [...runs.values()].flatMap((run) =>
    Object.entries(installed)
      .filter(([name, version]) => run.engines[name] !== version)
      .map(([name, version]) => `The run ${run.id} is in flight on ${name} ${String(run.engines[name])}, and the repository has ${version}. Change the engine after the data of the run lands, or put a new run in inFlight.`),
  );
}

/** The words of a page when the build did not read npm. */
export const NPM_NOT_READ = "npm not read at this build, so the gap is unknown.";

/** The limit of what the page knows about an old engine. A count of minor versions is not a size of error. */
export const MINORS_NOT_KNOWN = "This page does not know if these minor versions change the result. A count of versions is not a size of error.";

/** This function gives the sentence on the engines at the start of the run, for example `2 of 2 engines were at most 1 minor version behind npm`. */
export function startLine(start: StartRead): string {
  const had = start.engines.map((e) => `${e.engine} ${e.latest}`).join(" and ");
  return `At the start of the run on ${start.at.slice(0, 10)}, npm had ${had}: ${start.within} of ${start.engines.length} engines were at most ${MAX_MINORS_BEHIND} minor version behind.`;
}

/** The limit of a staleness read. The sample has one input for each pair, so a match proves nothing about the other inputs. */
export const SAMPLE_LIMIT = "The sample has one input for each pair, so a match does not prove that the other inputs match.";

/** This function gives the minor line of a version, for example `0.20` for `0.20.3`. */
const minorOf = (version: string | undefined): string | undefined => version?.split(".").slice(0, 2).join(".");

/**
 * This function gives the sentences on what the minor versions after the run change.
 * A staleness read answers for its run only, and only when it ran the minor versions of npm at the time of the build. If not, the page does not know.
 *
 * @param behind - The engines with a later minor version on npm.
 * @param read - The file `data/staleness.json`, or `undefined` when there is none.
 * @param run - The id of the run of the page.
 */
export function stalenessLine(behind: readonly EngineOnNpm[], read: StalenessVerdictFile | undefined, run: string | undefined): string {
  if (read === undefined || read.run !== run || !behind.every((e) => minorOf(read.engines[e.engine]) === minorOf(e.latest))) return MINORS_NOT_KNOWN;
  const start = `On ${read.at.slice(0, 10)}, a staleness read ran a fixed sample of ${read.cases} pairs on ${Object.entries(read.engines).map(([name, version]) => `${name} ${version}`).join(" and ")}.`;
  if (read.outcome === "no read") return `${start} It gave no verdict. ${MINORS_NOT_KNOWN}`;
  const result = read.moved === 0 ? `Each of the ${read.compared} compared pairs has the same result as this run.` : `${read.moved} of the ${read.compared} compared pairs have another result than this run${read.measuresOnly === 0 ? "" : `, and ${read.measuresOnly} of them have the same boxes and routes`}.`;
  return `${start} ${result} ${SAMPLE_LIMIT}`;
}

/** This function gives the sentence on the minor versions after the run, with the limit of what the page knows. With no minor version behind, it gives an empty text. */
function minorsLine(engines: readonly EngineOnNpm[], read: StalenessVerdictFile | undefined, run: string | undefined): string {
  const behind = engines.filter((e) => e.minors > 0);
  if (behind.length === 0) return "";
  const parts = behind.map((e) => (Number.isFinite(e.minors) ? `${e.engine} is ${e.minors} minor ${e.minors === 1 ? "version" : "versions"} behind now` : `${e.engine} is a major version behind now`));
  return ` ${parts.join(", and ")}. ${stalenessLine(behind, read, run)}`;
}

/**
 * This function gives the line that puts the versions of the run beside npm, in words. It tells which versions close the gap.
 * The file `kpi.json` has the same numbers, so the page and the file do not disagree.
 * With no read of npm, the line tells that, because a page with no line says nothing to a reader.
 * The line tells if the engines were current at the start of the run, and what the page knows about the later versions (`stalenessLine`).
 */
export function npmLine(npm: Pick<NpmRead, "engines" | "start"> | undefined, read?: StalenessVerdictFile, run?: string): string {
  if (npm === undefined) return `<p class="data-stamp">${NPM_NOT_READ}</p>`;
  const { engines, start } = npm;
  const behind = engines.filter((e) => e.used !== e.latest);
  const parts = engines.map((e) => `${e.engine} ${e.used}, npm ${e.latest}${e.behind === 0 ? "" : `, ${e.behind} ${e.behind === 1 ? "release" : "releases"} behind`}`);
  const end = behind.length === 0 ? "Each engine has the newest version on npm." : `A run on ${behind.map((e) => `${e.engine} ${e.latest}`).join(" and ")} closes the gap.`;
  return `<p class="data-stamp">The engines of this data: ${parts.join(". ")}. ${end}${start === undefined ? "" : ` ${startLine(start)}`}${minorsLine(engines, read, run)}</p>`;
}

/**
 * This function puts the stamp line in the html of a page.
 * A page with a mark and no stamp, or a stamp and no mark, stops the build.
 *
 * @param html - The html of the page.
 * @param filename - The path of the page.
 * @param stamps - The content of `data/stamps.json`.
 * @param npm - The engines of the newest run beside npm, or `undefined` when the build did not read npm.
 * @param read - The verdict of the newest staleness read, or `undefined` when there is none.
 */
export function withDataStamp(html: string, filename: string, stamps: DataStamps, npm?: Pick<NpmRead, "engines" | "start">, read?: StalenessVerdictFile): string {
  const page = filename.replace(/\\/g, "/").split("/").pop() ?? filename;
  const stamp = stamps.pages.find((p) => p.page === page);
  const marked = html.includes(MARK);
  if (stamp === undefined && marked) throw new Error(`The page ${page} has the mark of a data stamp, and data/stamps.json has no stamp for it.`);
  if (stamp === undefined) return html;
  if (!marked) throw new Error(`The file data/stamps.json has a stamp for the page ${page}, and the page has no mark.`);
  return html.replace(MARK, () => `${renderDataStamp(stamp)}${npmLine(npm, read, stamp.runs[0]?.id)}`);
}
