// The strategy catalog of the joint strategies: `strategy-catalog.json` of this package (`docs/STRATEGY-CATALOG.md`).
// A chooser reads the pack entries, the routers and the pairs of the joint benchmark from it, with no code for each strategy.
import { catalogKey, optionIssue, type AnyOption, type CatalogEntry, type CatalogLimit, type StrategyCatalogSource } from "@mark1russell7/layout-contract";
import { listStrategies, OPT_IN_STRATEGIES, portfolioStrategy, STRATEGIES, strategyCatalog as routeCatalog, type Strategy } from "@mark1russell7/highways";
import { err, isErr, ok, type Result } from "@mark1russell7/optional";
import { formatPointer, isRecord, type Path } from "@mark1russell7/optional/read";
import { strategyCatalog as packCatalog } from "@mark1russell7/packing/strategy-catalog";
import { chosenOptions } from "./cover.ts";
import { ITER_ROUNDS, ITER_VARIANTS, LANE_CAP, LANE_CLEARANCE, LANE_SEPARATOR, LANE_SPACE, type IterEntry, type LaneEntry, type LaneMode } from "./lanes.ts";
import { optimizeEntries, type OptimizeEntry } from "./optimize-pairs.ts";
import { pairId, partsOfPair } from "./pair-id.ts";
import { HIGHWAY_ROUTERS, highwayRouterOf, PACK_ENTRIES, PORTFOLIO_ROUTER, ROUTERS, type PackEntry, type RouterEntry } from "./runner.ts";
import { ITER_OPTION, ITER_PARAMS, JOINT_ENGINE, LANE_PARAMS, laneVariantName } from "./space.ts";

/** The version in `strategy-catalog.json`: the version of this private package. */
export const JOINT_CATALOG_VERSION = "0.1.0";

/** The step of the pack entries in the joint catalog. */
export const CATALOG_PACK_STEP = "pack";
/** The step of the routers in the joint catalog. */
export const CATALOG_ROUTE_STEP = "route";
/** The step of the joint strategies: each one takes a pack entry and a router. */
export const CATALOG_PAIR_STEP = "pair";

/** The id of the pair with no lane pass: pack one time, then route one time. */
export const PLAIN_PAIR = "plain";
/** The id of the pair that packs again with the margins of the lanes. */
export const LANES_PAIR = "lanes";

/** The id of the pair whose boxes the optimizer moves after the pack. */
export const OPTIMIZE_PAIR = "optimize";

/** The default pack entry of a pair in the catalog. */
const DEFAULT_PACK = "rows";
/** The default router of a pair in the catalog. */
const DEFAULT_ROUTER = "corners";

/** One line about each param of the lane pairs and of the iteration pairs. */
const PARAM_TEXT: Readonly<Record<string, string>> = {
  passes: "The count of the passes after the first pack. Each pass counts the lanes of the last layout.",
  clearance: "The space between a box and the first lane, in units.",
  space: "The space between two lanes, in units.",
  cap: "The largest count of lanes that a side gets space for.",
  rounds: "The largest count of rounds. The rounds stop earlier when a round gives no gain.",
};

/** This function gives the option declarations of the number params of a stage of the joint space. */
function numberOptions(params: typeof LANE_PARAMS): Record<string, AnyOption> {
  return Object.fromEntries(
    params.map((p) => {
      if (p.kind !== "int" || p.min === undefined || p.max === undefined || typeof p.default !== "number") throw new RangeError(`The param ${p.name} is not a whole number with a range and a default.`);
      return [p.name, { type: "integer", min: p.min, max: p.max, step: 1, default: p.default, describe: PARAM_TEXT[p.name] ?? "" } satisfies AnyOption];
    }),
  );
}

/** This function gives the text of the options of a pack entry: each member by its id, and a table by its name. */
function optionText(options: PackEntry["options"]): string {
  const text = (value: unknown): string => {
    if (typeof value !== "object" || value === null) return String(value);
    return "id" in value && typeof value.id === "string" ? value.id : "the choice of pack()";
  };
  return Object.entries(options)
    .map(([key, value]) => `\`${key}\` ${text(value)}`)
    .join(", ");
}

/** This function gives the catalog entry of a pack entry. The facts come from the catalog of `packing`, because the entry is that strategy with fixed options. */
function packCatalogEntry(entry: PackEntry): CatalogEntry {
  const base = packCatalog.strategies.find((s) => s.id === entry.strategy);
  if (base === undefined) throw new RangeError(`The catalog of packing has no strategy "${entry.strategy}" for the pack entry "${entry.id}".`);
  const options = optionText(entry.options);
  return {
    key: catalogKey(entry.id, CATALOG_PACK_STEP),
    id: entry.id,
    step: CATALOG_PACK_STEP,
    family: base.family,
    kind: base.kind,
    describe: options === "" ? base.describe : `${base.describe} Its options are ${options}.`,
    supports: base.supports as CatalogEntry["supports"],
    limits: base.limits,
    deterministic: base.deterministic,
    ...(base.determinismNote === undefined ? {} : { determinismNote: base.determinismNote }),
    optIn: false,
    options: {},
  };
}

/** The facts of a router that the catalog reads. */
type RouterFacts = Pick<Strategy<"router", object>, "describe" | "maxNodes">;

/** This function gives the strategy of a router of the joint benchmark. */
function routerFactsOf(name: string): RouterFacts {
  if (name === PORTFOLIO_ROUTER) return portfolioStrategy as RouterFacts;
  if (HIGHWAY_ROUTERS.includes(name)) return highwayRouterOf(name);
  const found = listStrategies(STRATEGIES, "router").find((s) => s.name === name);
  if (found === undefined) throw new RangeError(`The registry of highways has no router "${name}".`);
  return found as RouterFacts;
}

/** This function gives the limit of the nodes of a router. An engine without a limit gives an empty record. */
function routerLimits(name: string): Record<string, CatalogLimit> {
  const max = routerFactsOf(name).maxNodes;
  return max === undefined || !Number.isFinite(max) ? {} : { nodes: { max, describe: "The router refuses a graph with more nodes." } };
}

/** This function gives the catalog entry of a router. */
function routeCatalogEntry(name: string): CatalogEntry {
  const facts = routerFactsOf(name);
  const composite = name === PORTFOLIO_ROUTER;
  // The runner gives the options of `portfolio` to `portfolioRouter`, so the entry has the typed options of the engine.
  const engine = composite ? routeCatalogOf(name) : undefined;
  return {
    key: catalogKey(name, CATALOG_ROUTE_STEP),
    id: name,
    step: CATALOG_ROUTE_STEP,
    family: HIGHWAY_ROUTERS.includes(name) ? "highway" : composite ? "portfolio" : "router",
    kind: composite ? "composite" : "single",
    describe: facts.describe,
    supports: {},
    limits: routerLimits(name),
    deterministic: true,
    ...(engine?.determinismNote === undefined ? {} : { determinismNote: engine.determinismNote }),
    optIn: false,
    options: (engine?.options ?? {}) as CatalogEntry["options"],
  };
}

/** This function gives the entry of a router in the catalog of `highways`. */
function routeCatalogOf(name: string): (typeof routeCatalog.strategies)[number] {
  const found = routeCatalog.strategies.find((s) => s.step === "router" && s.id === name);
  if (found === undefined) throw new RangeError(`The catalog of highways has no router "${name}".`);
  return found;
}

/**
 * The opt-in routers of `highways` that `ROUTERS` does not have, from the export `OPT_IN_STRATEGIES`.
 * A new opt-in router is thus in the catalog with no change here.
 * The router `portfolio` is in `ROUTERS`, so the default pairs of the bench use it. Its entry has typed options too, but it is not opt-in here.
 */
export const OPT_IN_ROUTERS: readonly string[] = Object.freeze(OPT_IN_STRATEGIES.map((s) => s.name).filter((name) => !ROUTERS.includes(name)));

/** This function gives the catalog entry of an opt-in router. The facts and the typed options come from the catalog of `highways`. */
function optInCatalogEntry(name: string): CatalogEntry {
  const base = routeCatalogOf(name);
  return {
    key: catalogKey(name, CATALOG_ROUTE_STEP),
    id: name,
    step: CATALOG_ROUTE_STEP,
    family: base.family,
    kind: base.kind,
    describe: base.describe,
    supports: base.supports as CatalogEntry["supports"],
    limits: base.limits,
    deterministic: base.deterministic,
    ...(base.determinismNote === undefined ? {} : { determinismNote: base.determinismNote }),
    optIn: true,
    options: base.options as CatalogEntry["options"],
  };
}

/** The two options that each pair has: its pack entry and its router. */
const PAIR_OPTIONS: Readonly<Record<string, AnyOption>> = {
  pack: { type: "strategy", step: CATALOG_PACK_STEP, default: catalogKey(DEFAULT_PACK, CATALOG_PACK_STEP), describe: "The pack entry that places the boxes." },
  router: { type: "strategy", step: CATALOG_ROUTE_STEP, default: catalogKey(DEFAULT_ROUTER, CATALOG_ROUTE_STEP), describe: "The router that draws the edges." },
};

/** This function gives the catalog entry of a joint strategy. */
function pairCatalogEntry(id: string, describe: string, options: Readonly<Record<string, AnyOption>>): CatalogEntry {
  return {
    key: catalogKey(id, CATALOG_PAIR_STEP),
    id,
    step: CATALOG_PAIR_STEP,
    family: CATALOG_PAIR_STEP,
    kind: "composite",
    describe,
    supports: {},
    limits: {},
    deterministic: true,
    optIn: false,
    options: { ...PAIR_OPTIONS, ...options },
  };
}

/** The modes of the option `mode` of the pair `lanes`. */
const LANE_MODES: readonly LaneMode[] = ["max", "sides"];

/** The strategy catalog of the joint benchmark: the entries of `PACK_ENTRIES`, the routers of `ROUTERS`, the routers of `OPT_IN_ROUTERS`, and the pairs that use them. */
export const jointCatalog: StrategyCatalogSource = Object.freeze({
  engine: JOINT_ENGINE,
  strategies: [
    ...PACK_ENTRIES.map(packCatalogEntry),
    ...ROUTERS.map(routeCatalogEntry),
    ...OPT_IN_ROUTERS.map(optInCatalogEntry),
    pairCatalogEntry(PLAIN_PAIR, "This strategy packs the boxes one time, then it routes the edges one time.", {}),
    pairCatalogEntry(LANES_PAIR, "This strategy counts the lanes of a first route, then it packs again with space for them.", {
      mode: { type: "enum", values: [...LANE_MODES], default: "sides", describe: "With `max`, all boxes get the largest lane need of the board. With `sides`, each side gets its own need." },
      ...numberOptions(LANE_PARAMS),
    }),
    pairCatalogEntry(ITER_OPTION, "This strategy packs and routes in rounds. It widens the crowded sides and narrows the empty sides.", numberOptions(ITER_PARAMS)),
    pairCatalogEntry(OPTIMIZE_PAIR, "This strategy packs the boxes, then the optimizer moves them for shorter edges with fewer crossings. A router draws the edges of the result.", {}),
  ],
});

/** One fault of a router and its options. The path starts at the record `{ router, options }`, for example `["options", "lane"]`. */
export interface RouterFault {
  readonly path: Path;
  readonly message: string;
}

/**
 * This function gives the entry of the runner for a router of the catalog with its options. An option that the caller leaves out has its default.
 * The options come from the caller as JSON, so the function checks each value against its declaration. It gives each fault with its path, and it throws nothing.
 * An entry with only default values has the name of the router as its id. Each other value is a part of the id, so the records of two entries stay apart.
 */
export function catalogRouterEntry(router: string, options: unknown = {}): Result<RouterEntry, readonly RouterFault[]> {
  const entry = jointCatalog.strategies.find((s) => s.step === CATALOG_ROUTE_STEP && s.id === router);
  if (entry === undefined) return err([{ path: ["router"], message: `The joint catalog has no router "${router}".` }]);
  if (!isRecord(options)) return err([{ path: ["options"], message: "The options are not a record." }]);
  const faults: RouterFault[] = [];
  const own: [string, unknown][] = [];
  for (const [key, value] of Object.entries(options)) {
    const declared = Object.hasOwn(entry.options, key) ? entry.options[key] : undefined;
    const message = declared === undefined ? `The router "${router}" has no option "${key}".` : optionIssue(key, value, declared)?.message;
    if (message !== undefined) faults.push({ path: ["options", key], message });
    else if (value !== undefined && value !== declared?.default) own.push([key, value]);
  }
  if (faults.length > 0) return err(faults);
  own.sort(([a], [b]) => (a < b ? -1 : 1));
  const id = own.length === 0 ? router : `${router}?${own.map(([key, value]) => `${key}=${typeof value === "string" ? value : JSON.stringify(value)}`).join("&")}`;
  return ok({ id, router, options: Object.fromEntries(own) });
}

/** This function reads the value of one option in a pair id: a number, `true`, `false` or a text. */
function optionValue(text: string): unknown {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "number" || typeof value === "boolean" ? value : text;
  } catch {
    return text;
  }
}

/** This function gives the router entry of the router part of a pair id, for example `springs?iterations=10&spring=0.5`. A fault stops the run with the path of each bad value. */
function routerEntryOfText(id: string, text: string): RouterEntry {
  const [router = "", ...rest] = text.split("?");
  const parts = rest.join("?").split("&").map((part): [string, unknown] => {
    const at = part.indexOf("=");
    return at < 0 ? [part, ""] : [part.slice(0, at), optionValue(part.slice(at + 1))];
  });
  const options = Object.fromEntries(parts);
  if (Object.keys(options).length !== parts.length) throw new RangeError(`The pair "${id}" has an option two times.`);
  const read = catalogRouterEntry(router, options);
  if (isErr(read)) throw new RangeError(`The pair "${id}" has faults. ${read.error.map((f) => `${formatPointer(f.path)}: ${f.message}`).join(" ")}`);
  return read.value;
}

/**
 * This function gives the options of `pairRuns` for chosen pairs, as `chosenOptions` does. A pair can also give options to its router: `rows+springs?iterations=10`.
 * The pair with the defaults of that router also runs, and the analysis compares the two (`defaultsPairOf`). The id of a pair in the records is the canonical id of `catalogRouterEntry`.
 * A lane pair, a skeleton pair and an optimizer pair name their router two times, so they take no options.
 */
export function chosenCatalogOptions(ids: readonly string[]): ReturnType<typeof chosenOptions> {
  const custom = ids.filter((id) => id.includes("?")).map((id) => {
    const { pack, router } = partsOfPair(id);
    return { pack, entry: routerEntryOfText(id, router) };
  });
  const base = chosenOptions([...ids.filter((id) => !id.includes("?")), ...custom.map(({ pack, entry }) => pairId(pack, entry.router))]);
  if (custom.length === 0) return base;
  const packs = new Set((base.packs ?? []).map((pack) => pack.id));
  const joint = custom.filter(({ pack }) => !packs.has(pack)).map(({ pack, entry }) => pairId(pack, entry.id));
  if (joint.length > 0) throw new RangeError(`Only a pair of a pack entry and a router takes router options, and these pairs are not: ${joint.join(", ")}.`);
  const entries = new Map(custom.filter(({ entry }) => entry.id !== entry.router).map(({ entry }) => [entry.id, entry]));
  return { ...base, routers: [...(base.routers ?? []), ...entries.values()], pairs: [...new Set([...(base.pairs ?? []), ...custom.map(({ pack, entry }) => pairId(pack, entry.id))])] };
}

/** This function gives the pair with the default options of the router, or `undefined` for a pair that has no router options in its id. */
export function defaultsPairOf(pair: string): string | undefined {
  const { pack, router } = partsOfPair(pair);
  const at = router.indexOf("?");
  return at < 0 ? undefined : pairId(pack, router.slice(0, at));
}

/** What the runner does for a pair of the catalog with its options. */
export interface CatalogPairRun {
  /** The id of the pack entry of `PACK_ENTRIES`. */
  readonly pack: string;
  readonly router: string;
  readonly lane?: LaneEntry;
  readonly iter?: IterEntry;
  readonly optimize?: OptimizeEntry;
}

/** This function gives the id of a strategy option of a pair: the key without its step. */
function memberId(entry: CatalogEntry, options: Readonly<Record<string, unknown>>, key: string, step: string): string {
  const value = options[key] ?? entry.options[key]?.default;
  const found = jointCatalog.strategies.find((s) => s.step === step && s.key === value);
  if (found === undefined) throw new RangeError(`The option "${key}" of ${entry.key} has no strategy ${JSON.stringify(value)}.`);
  return found.id;
}

/** This function gives what the runner does for a pair of the catalog. An option that the caller leaves out has the default of the catalog. */
export function catalogPairRun(id: string, options: Readonly<Record<string, unknown>> = {}): CatalogPairRun {
  const entry = jointCatalog.strategies.find((s) => s.step === CATALOG_PAIR_STEP && s.id === id);
  if (entry === undefined) throw new RangeError(`The joint catalog has no pair "${id}".`);
  const unknown = Object.keys(options).filter((key) => !(key in entry.options));
  if (unknown.length > 0) throw new RangeError(`The pair "${id}" has no option ${unknown.join(", ")}.`);
  const pack = memberId(entry, options, "pack", CATALOG_PACK_STEP);
  const router = memberId(entry, options, "router", CATALOG_ROUTE_STEP);
  const number = (key: string): number => Number(options[key] ?? entry.options[key]?.default);
  if (id === LANES_PAIR) {
    const mode = String(options["mode"] ?? entry.options["mode"]?.default) as LaneMode;
    if (!LANE_MODES.includes(mode)) throw new RangeError(`The pair "${id}" has no mode "${mode}".`);
    const values = { clearance: number("clearance"), space: number("space"), cap: number("cap") };
    const plain = values.clearance === LANE_CLEARANCE && values.space === LANE_SPACE && values.cap === LANE_CAP;
    const passes = number("passes");
    const name = laneVariantName(mode, passes) + (plain ? "" : `-c${values.clearance}s${values.space}k${values.cap}`);
    return { pack, router, lane: { id: [name, pack, router].join(LANE_SEPARATOR), variant: { name, mode, passes }, pack, router, ...(plain ? {} : { options: values }) } };
  }
  if (id === ITER_OPTION) {
    const rounds = number("rounds");
    const variant = ITER_VARIANTS[rounds - 1];
    if (variant === undefined) throw new RangeError(`The pair "${id}" takes 1 to ${ITER_ROUNDS} rounds, and not ${rounds}.`);
    return { pack, router, iter: { id: [variant.name, pack, router].join(LANE_SEPARATOR), variant, pack, router } };
  }
  if (id === OPTIMIZE_PAIR) return { pack, router, optimize: optimizeEntries([pack], [router])[0]! };
  return { pack, router };
}
