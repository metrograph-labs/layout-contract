import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { coverEntries, PACK_ENTRIES, readStalenessVerdict, readVectorFile, type StalenessVerdictFile } from "@layout-contract/joint/browser";
import { npmPublishTimes } from "@mark1russell7/site-pages";
import { siteKpi } from "@mark1russell7/site-pages/vite";
import { defineConfig, type Plugin } from "vite";
import { buildCatalog } from "./src/build-catalog.ts";
import { keyedRouterNames, registryIds } from "./src/engines.ts";
import { checkDataFile, type JointData, latestFull } from "./src/data.ts";
import { weekShown } from "./src/coverage.ts";
import { countSources, ENGINE_SCOPE, enginesOnNpm, explorerMeasure, failedReadStops, type NpmRead, packSkips, siteKpiInput, type SpaceFile, spaceConfigMeasures, startRead, type SweepRead } from "./src/kpi.ts";
import { withEngineLinks } from "./src/links.ts";
import { checkResponseFile, newestResponse, type ResponseFile, withResponseLink } from "./src/response-data.ts";
import { compareCounts } from "./src/run-counts.ts";
import { readStamps, stampFaults, startOfRun, withDataStamp } from "./src/stamps.ts";
import { loadSweep } from "./src/sweep.ts";

// The Pages workflow sets SITE_BASE to "/layout-contract". A local build uses the root.
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const base = env["SITE_BASE"] ? `${env["SITE_BASE"].replace(/\/$/, "")}/` : "/";

/** The folder of the data files of the response explorer. It does not exist before the first file. */
const RESPONSES = new URL("./data/response/", import.meta.url);

/** This function gives the names of the data files of the response explorer. */
const responseNames = (): string[] => (existsSync(RESPONSES) ? readdirSync(RESPONSES).filter((name) => name.endsWith(".json")) : []);

/** This plugin puts the links of `ENGINE_SITES` and the link of the response explorer in the navigation of each page. A page without a mark stops the build. */
function engineSites(): Plugin {
  return { name: "engine-sites", transformIndexHtml: (html, ctx) => withResponseLink(withEngineLinks(html, ctx.filename), ctx.filename, responseNames().length > 0) };
}

/** The folder of the stored measure vectors of the page "Your objective". */
const VECTORS = new URL("./data/vectors/", import.meta.url);

/** This plugin examines each data file of the response explorer and of the page "Your objective". The pages load these files by address, so the plugin `checkData` does not see them. */
function checkLoaded(): Plugin {
  return {
    name: "layout-contract-site:check-loaded",
    buildStart() {
      for (const name of responseNames()) {
        const problems = checkResponseFile(name, readFileSync(new URL(name, RESPONSES), "utf8"));
        if (problems.length > 0) this.error(`The data file data/response/${name} is not good:\n- ${problems.join("\n- ")}`);
      }
      for (const name of readdirSync(VECTORS)) {
        const file = readVectorFile(JSON.parse(readFileSync(new URL(name, VECTORS), "utf8")));
        if (Array.isArray(file)) this.error(`The data file data/vectors/${name} is not good:\n- ${file.join("\n- ")}`);
      }
    },
  };
}

/** This plugin examines each data file that the site imports. A bad file stops the build with its problems. */
function checkData(): Plugin {
  return {
    name: "layout-contract-site:check-data",
    enforce: "pre",
    transform(code, id) {
      if (id.includes("?")) return null;
      const path = id.replace(/\\/g, "/");
      const at = path.lastIndexOf("/site/data/");
      if (at < 0 || !path.endsWith(".json")) return null;
      const file = path.slice(at + "/site/data/".length);
      const problems = checkDataFile(file, code);
      if (problems.length > 0) this.error(`The data file data/${file} is not good:\n- ${problems.join("\n- ")}`);
      return null;
    },
  };
}

/** This function tells if a result in `data/joint/` is a cover run. The text "waiting for the first cover run" goes when such a file lands. */
function hasCoverRun(): boolean {
  const dir = new URL("./data/joint/", import.meta.url);
  return readdirSync(dir).some((name) => name.endsWith(".json") && (JSON.parse(readFileSync(new URL(name, dir), "utf8")) as { cover?: boolean }).cover === true);
}

/** This function gives the catalog of the joint pages. The packers of the newest full run decide which entries have no result. A short run does not (L132). */
function catalogOfTheRuns(): ReturnType<typeof buildCatalog> {
  const files = jointFiles();
  const measured = latestFull(files)?.stress.byPacker.map((p) => p.id);
  return buildCatalog(readFileSync(MANIFEST, "utf8"), engineVersions(), hasCoverRun(), measured, packSkips(files), files.map((file) => file.corpus));
}

/** The text of the stamps of the measured pages. */
const STAMPS_TEXT = readFileSync(new URL("./data/stamps.json", import.meta.url), "utf8");

/** The read of npm of this build. It stays undefined outside a build, and when npm does not answer. */
let npmRead: NpmRead | undefined;

/** The file of measures of the last deploy. A build reads it only after a failed read of npm. */
const LIVE_KPI = "https://metrograph-labs.github.io/layout-contract/kpi.json";

/** This function gives the bytes of the file of measures of the last deploy, or `undefined` when they do not load. */
async function lastKpi(): Promise<string | undefined> {
  try {
    const response = await fetch(LIVE_KPI, { signal: AbortSignal.timeout(20_000) });
    return response.ok ? await response.text() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * This plugin reads npm once at the start of a build, for the page and for `kpi.json`.
 * The daily build of the Pages workflow reads it again, so the number also follows a release with no commit here.
 * A failed read gives a warning and no measures. A blip of npm does not stop a deploy, and an old value is not a measure.
 * A second failed read in a row stops a scheduled build, so a broken read does not stay hidden.
 */
function npmEngines(): Plugin {
  const stamps = readStamps(STAMPS_TEXT);
  return {
    name: "layout-contract-site:npm-engines",
    apply: "build",
    async buildStart() {
      const latest = latestFull(jointFiles());
      if (latest === undefined) return;
      const { times, problems } = await npmPublishTimes({ packages: Object.keys(latest.versions).map((engine) => `${ENGINE_SCOPE}${engine}`) });
      for (const problem of problems) this.warn(problem);
      const startedAt = startOfRun(stamps, latest.run);
      const start = startedAt === undefined ? undefined : startRead({ at: startedAt, versions: latest.versions }, times);
      npmRead = problems.length > 0 ? undefined : { at: `${new Date().toISOString().slice(0, 19)}Z`, engines: enginesOnNpm(latest.versions, times), ...(start === undefined ? {} : { start }) };
      if (npmRead === undefined && failedReadStops(env["GITHUB_EVENT_NAME"], await lastKpi())) this.error("The scheduled build did not read npm, and the last deploy also has no read of npm.");
    },
  };
}

/** The read of the sweep coverage of this build. It stays undefined outside a build, and when the branch `sweep-data` does not answer. */
let sweepRead: SweepRead | undefined;

/**
 * This plugin reads the trend of the sweep coverage once at the start of a build, as the page reads it. The measure `coverage-shown` of `kpi.json` uses the read.
 * The daily build of the Pages workflow reads it again, so the measure follows each night of the sweep with no commit here.
 * A failed read gives a warning and no measure, because an old value is not a measure.
 */
function sweepCoverage(): Plugin {
  return {
    name: "layout-contract-site:sweep-coverage",
    apply: "build",
    async buildStart() {
      const state = await loadSweep((url, init) => fetch(url, init));
      if (state.kind !== "ready") {
        this.warn(`The build did not read the trend of the sweep coverage: ${state.kind === "failed" ? state.message : state.kind}.`);
        return;
      }
      const night = state.week.kind === "none" ? state.index.entry.last : state.week.latest.night;
      sweepRead = { shown: weekShown(state.week), night };
    },
  };
}

/** This function reads the verdict of the newest staleness read. The file does not exist before the first read. A bad file stops the build. */
function stalenessFile(): StalenessVerdictFile | undefined {
  const path = new URL("./data/staleness.json", import.meta.url);
  if (!existsSync(path)) return undefined;
  const file = readStalenessVerdict(JSON.parse(readFileSync(path, "utf8")));
  if (Array.isArray(file)) throw new Error(`The file data/staleness.json is not good:\n- ${file.join("\n- ")}`);
  return file;
}

/** This plugin puts the stamp line of `data/stamps.json` in each measured page. A stamp that does not agree with the newest full joint run stops the build. */
function dataStamps(): Plugin {
  const stamps = readStamps(STAMPS_TEXT);
  const staleness = stalenessFile();
  return {
    name: "layout-contract-site:data-stamps",
    buildStart() {
      const latest = latestFull(jointFiles());
      const faults = latest === undefined ? [] : stampFaults(stamps, latest);
      if (faults.length > 0) this.error(`The file data/stamps.json is not good:\n- ${faults.join("\n- ")}`);
    },
    transformIndexHtml: (html, ctx) => withDataStamp(html, ctx.filename, stamps, npmRead, staleness),
  };
}

/** The id of the virtual module of the catalog of the joint pages. */
const CATALOG = "virtual:joint-catalog";

/** The committed list of the inputs of the corpus. */
const MANIFEST = fileURLToPath(new URL("../joint/corpus/joint-v2/corpus.json", import.meta.url));

/** This function gives the version of each engine in the build of the site. */
function engineVersions(): { readonly packing: string; readonly highways: string; readonly contract: string } {
  const require = createRequire(import.meta.url);
  const version = (name: string): string => (require(`${name}/package.json`) as { version: string }).version;
  return { packing: version("@mark1russell7/packing"), highways: version("@mark1russell7/highways"), contract: version("@mark1russell7/layout-contract") };
}

/** This function gives the data files of `data/joint/`. */
function jointFiles(): JointData[] {
  const dir = new URL("./data/joint/", import.meta.url);
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => JSON.parse(readFileSync(new URL(name, dir), "utf8")) as JointData);
}

/** This function gives the stored engine spaces of `data/spaces/`, in the order of their file names. */
function spaceFiles(): SpaceFile[] {
  const dir = new URL("./data/spaces/", import.meta.url);
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => JSON.parse(readFileSync(new URL(name, dir), "utf8")) as SpaceFile);
}

/** This function gives the time of the commit of the build, in UTC. Two builds of one commit give the same time, so a rebuild does not make old data look new. */
function commitTime(): string {
  const seconds = Number(execFileSync("git", ["log", "-1", "--format=%ct"], { encoding: "utf8" }).trim());
  return `${new Date(seconds * 1000).toISOString().slice(0, 19)}Z`;
}

/** This function gives the input of `kpi.json`. A build without a joint run has no data to report, so it stops. */
function kpiInput(): NonNullable<ReturnType<typeof siteKpiInput>> {
  const input = siteKpiInput(jointFiles(), catalogOfTheRuns(), npmRead, [...PACK_ENTRIES, ...coverEntries()], commitTime(), keyedRouterNames(), sweepRead);
  if (input === undefined) throw new Error("data/joint/ has no run, so kpi.json has no time of the data.");
  const newest = newestResponse(responseNames());
  input.measures.push(explorerMeasure(newest === undefined ? undefined : (JSON.parse(readFileSync(new URL(newest, RESPONSES), "utf8")) as ResponseFile), commitTime()), ...spaceConfigMeasures(spaceFiles()));
  return input;
}

/** The id of the virtual module of the sources of the coverage counts. */
const COUNT_SOURCES = "virtual:count-sources";

/** This function gives the source of each name that packers-measured and routers-on-compare count. */
function sourcesOfTheCounts(): ReturnType<typeof countSources> {
  return countSources(jointFiles(), catalogOfTheRuns(), [...PACK_ENTRIES, ...coverEntries()], keyedRouterNames());
}

/**
 * This plugin gives the sources of the coverage counts as the module `virtual:count-sources`, and as the file `kpi-sources.json` beside `kpi.json` (L140).
 * The format `kpi/1` of `kpi.json` has no field for them, so they have their own file.
 */
function coverageSources(): Plugin {
  return {
    name: "layout-contract-site:count-sources",
    resolveId: (id) => (id === COUNT_SOURCES ? `\0${COUNT_SOURCES}` : null),
    load(id) {
      if (id !== `\0${COUNT_SOURCES}`) return null;
      return `export default ${JSON.stringify(sourcesOfTheCounts())};`;
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "kpi-sources.json", source: `${JSON.stringify(sourcesOfTheCounts(), null, 2)}\n` });
    },
  };
}

/** The id of the virtual module of the counts of the compare page. */
const COMPARE_COUNTS = "virtual:compare-counts";

/** This plugin gives the counts of the compare page as the module `virtual:compare-counts`. It uses the names that `kpi-sources.json` lists, so the page and the measures agree. */
function runCounts(): Plugin {
  return {
    name: "layout-contract-site:compare-counts",
    resolveId: (id) => (id === COMPARE_COUNTS ? `\0${COMPARE_COUNTS}` : null),
    load(id) {
      if (id !== `\0${COMPARE_COUNTS}`) return null;
      const names = { packing: registryIds().packing, highways: keyedRouterNames() };
      return `export default ${JSON.stringify(compareCounts(jointFiles(), sourcesOfTheCounts(), { names, versions: { ...engineVersions() } }))};`;
    },
  };
}

/**
 * This plugin gives the catalog of the joint pages as the module `virtual:joint-catalog`.
 * It reads the registries of the engines and makes each input of `joint-v2` at build time. A new strategy or option shows up after the next build.
 */
function jointCatalog(): Plugin {
  return {
    name: "layout-contract-site:joint-catalog",
    resolveId: (id) => (id === CATALOG ? `\0${CATALOG}` : null),
    load(id) {
      if (id !== `\0${CATALOG}`) return null;
      this.addWatchFile(MANIFEST);
      return `export default ${JSON.stringify(catalogOfTheRuns())};`;
    },
  };
}

// The site has 5 pages: the home page with four sections, the compare of each pair, the playground, the answer for your objective and the response explorer. The data comes from data/ at build time.
export default defineConfig({
  base,
  build: {
    target: "es2022",
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
        compare: fileURLToPath(new URL("./compare.html", import.meta.url)),
        playground: fileURLToPath(new URL("./playground.html", import.meta.url)),
        objective: fileURLToPath(new URL("./objective.html", import.meta.url)),
        response: fileURLToPath(new URL("./response.html", import.meta.url)),
      },
    },
  },
  worker: { format: "es" },
  define: {
    __BUILD__: JSON.stringify({ sha: (env["GITHUB_SHA"] ?? "local").slice(0, 7), date: new Date().toISOString().slice(0, 10) }),
  },
  plugins: [checkData(), checkLoaded(), jointCatalog(), coverageSources(), runCounts(), engineSites(), npmEngines(), sweepCoverage(), dataStamps(), siteKpi(kpiInput, env)],
});
