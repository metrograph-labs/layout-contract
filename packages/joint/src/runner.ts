// The joint runner of roadmap item L9 (`docs/JOINT-BENCH.md`). It packs each input, then routes the packed input, for each pair of a pack entry and a router.
// It does not use Node, so the site operates it in a Web Worker. `runEnv` is in `src/env.ts`.
import {
  applyPack,
  canonicalConfig,
  checkConfig,
  configId,
  outputHash,
  RECORD_EPS,
  toLayoutRecord,
  toPackInput,
  type LayoutBox,
  type LayoutEdge,
  type LayoutInput,
  type LayoutRecord,
  type PackInput,
  type PackInputOptions,
  type PackOutput,
  type RunEnv,
  type StrategyConfig,
  type StrategySpace,
} from "@mark1russell7/layout-contract";
import {
  checkHard,
  GRAPH_ORDERS,
  measure,
  outputHash as packHash,
  packConfig,
  packSpace,
  packWith,
  SELECT_MEMBERS,
  SELECT_TABLE,
  selectFeatures,
  selectLeaf,
  strategy as packStrategy,
  UnsupportedCell,
  unsupportedOf,
  type SelectNode,
} from "@mark1russell7/packing";
import {
  asRouter,
  benchRun,
  checkProperties,
  exactStretches,
  getStrategy,
  highwayRouterStrategy,
  inputGraph,
  KEYED_STRATEGIES,
  listStrategies,
  measureName,
  MEMBER_FORMS,
  mixedSegments,
  portfolioMember,
  portfolioRouter,
  portfolioStrategy,
  routeConfig,
  routeMeasures,
  routerStrategies,
  routeSpace,
  STRATEGIES,
  type Graph,
  type PortfolioFacts,
  type Result,
  type Router,
  type Strategy,
} from "@mark1russell7/highways";
import { jointMeasures, placementFacts, type PlacementFacts } from "./joint-measures.ts";
import {
  ITER_FLOOR_SPACE,
  iterMargins,
  LANE_CAP,
  LANE_CLEARANCE,
  LANE_SEPARATOR,
  LANE_SPACE,
  laneMargins,
  marginGrowth,
  maxLanes,
  shortSides,
  sideLanes,
  type BoxLanes,
  type IterEntry,
  type LaneEntry,
  type LaneOptions,
} from "./lanes.ts";
import { checkPackId, pairId } from "./pair-id.ts";
import { compareRecords } from "./pick.ts";
import { corridorObstacles, corridorUse, growOf, leastMargin, skeletonOf, type SkeletonEntry } from "./skeleton.ts";
import type { OptimizeEntry } from "./optimize-pairs.ts";
import { DEFAULT_ENERGY, LOCAL_MOVES, optimizePack, optimizerMiss, type Optimized } from "./optimizer.ts";

export { checkPackId, PAIR_SEPARATOR, pairId, partsOfPair, type PairIdParts } from "./pair-id.ts";

/** One pack entry: a strategy of `packing` with options over its defaults. The id names the entry in the records. */
export interface PackEntry {
  readonly id: string;
  readonly strategy: string;
  readonly options: Readonly<Record<string, unknown>>;
  /** The mode of the pack, for a strategy that needs another mode than the mode of the input. The default is the mode of the input. */
  readonly mode?: string;
  /**
   * A canonical config of `packSpace` of `packing`. An entry with a config has the strategy `CONFIG_PACK` and no options, and packs with `packConfig`.
   * Make it with `configEntry`.
   */
  readonly config?: StrategyConfig;
}

/** The strategy of a pack entry with a config of `packSpace`. It is not the id of a strategy of the registry of `packing`. */
export const CONFIG_PACK = "config";

/** The start of the id of a pack entry with a config and no name, before the `configId` of the config. */
export const CONFIG_ID_PREFIX = "cfg-";

/** The strategy space of `packing`, with the type of `layout-contract`. */
const PACK_SPACE = packSpace as unknown as StrategySpace;

/**
 * This function gives the pack entry of a config of `packSpace`. The entry holds the canonical config.
 * The default id is `cfg-` and the `configId` of the config. A config with a break of `checkConfig` causes a `RangeError`.
 */
export function configEntry(config: StrategyConfig, id?: string): PackEntry {
  const breaks = checkConfig(PACK_SPACE, config);
  if (breaks.length > 0) throw new RangeError(`The config is not a config of packSpace: ${breaks.map((b) => `${b.claim}: ${b.detail}`).join("; ")}.`);
  const canonical = canonicalConfig(PACK_SPACE, config);
  const name = id ?? `${CONFIG_ID_PREFIX}${configId(PACK_SPACE, canonical)}`;
  checkPackId(name);
  return { id: name, strategy: CONFIG_PACK, options: {}, config: canonical };
}

/** This function packs an input with a pack entry. An entry with a config uses `packConfig`. Each other entry uses `packWith` with its strategy and options. */
export function packEntry(entry: PackEntry, input: PackInput, seed: number): PackOutput {
  return entry.config === undefined ? packWith(entry.strategy, input, entry.options, seed) : packConfig(input, entry.config, seed);
}

/**
 * This function gives the value of the cell that the strategy of a pack entry does not support, or `undefined`.
 * `packSpace` holds no cells, so an entry with a config has no miss here. `packConfig` throws `UnsupportedCell` for an input that its run does not support.
 */
export function cellMiss(entry: PackEntry, cell: Readonly<Record<string, unknown>> | undefined): { readonly dimension: string; readonly value: string } | undefined {
  if (cell === undefined || entry.config !== undefined) return undefined;
  return unsupportedOf(packStrategy(entry.strategy).supports, { ...(cell as Record<string, string>), groups: "none", ...(entry.mode === undefined ? {} : { mode: entry.mode }) });
}

/** This function tells if a config of `packSpace` or one of its members has an order of `GRAPH_ORDERS`. */
function configReadsLinks(config: StrategyConfig): boolean {
  return Object.values(config.stages).some(
    (choice) => choice !== null && ((GRAPH_ORDERS as readonly string[]).includes(choice.option) || (choice.members ?? []).some(configReadsLinks)),
  );
}

/**
 * The decision table of the pack entry `pack`: the choice of `pack()` of `packing` 0.3.0 without a strategy (`defaultLayoutOf`).
 * A container of fixed size gets the branch of `SELECT_TABLE` for a fixed size. Each other container gets `rows`.
 * The registry of `packing` has no strategy for this choice. The strategy `select` with this table makes it.
 */
export const PACK_DEFAULT_TABLE: SelectNode = Object.freeze({
  feature: "fixed",
  yes: (SELECT_TABLE as { readonly yes: SelectNode }).yes,
  no: { leaf: 7, pick: 0 },
} satisfies SelectNode) as SelectNode;

/** The sort order `graph-bfs` of `packing` 0.5.0 (roadmap item L47): a breadth-first walk of the links of the items, from the hub of each component. */
export const GRAPH_BFS = "graph-bfs";

/** The member of the entry `maxrects-bl`, for the order searches of `packing` 0.3.0 (roadmap item k26 of `packing`). */
const MAXRECTS_BL = { id: "maxrects-bl", strategy: "maxrects", options: { rule: "bl" } };

/**
 * The pack entries of the joint runner. These are the entries of bench-3, the 4 order searches of bench-4, and `pack`.
 * - The entries of the benchmark of `packing` 0.2.10 (`bench/entries.ts`) without `push`. The strategy `push` supports only the mode `incremental`, and each input of the joint corpora has the mode `offline`.
 * - The composite strategy `select` of `packing` 0.2.15 (roadmap item L32) packs each input with `rows` or `maxrects-bl`. Its output is the output of that member.
 * - The entries of roadmap item k26 of `packing` 0.3.0 (`bench/entries.ts`): `anneal`, `genetic` and `tabu` search over the orders, with 16 packs of their member.
 * - The entry `pack` gives the choice of `pack()` without a strategy (`PACK_DEFAULT_TABLE`). The prediction `packing-k58-step-a` scores it.
 * - The entries `rows-graph-bfs` and `maxrects-bl-graph-bfs` of roadmap item L47 pack in the order `graph-bfs` of `packing` 0.5.0. Their pack input has the links of the edges (`readsLinks`).
 * The entries of bench-4 come after `select`. Thus the pairs of bench-3 keep their order. The entries of L47 come last, so each earlier pair keeps its order.
 */
export const PACK_ENTRIES: readonly PackEntry[] = Object.freeze([
  { id: "rows", strategy: "rows", options: {} },
  { id: "skyline", strategy: "skyline", options: {} },
  { id: "shelf", strategy: "shelf", options: {} },
  { id: "shelf-next", strategy: "shelf", options: { fit: "next", sortOrder: "height-desc" } },
  { id: "shelf-first", strategy: "shelf", options: { fit: "first", sortOrder: "height-desc" } },
  { id: "shelf-best", strategy: "shelf", options: { fit: "best", sortOrder: "height-desc" } },
  { id: "shelf-first-input", strategy: "shelf", options: { fit: "first", sortOrder: "input" } },
  { id: "maxrects-bssf", strategy: "maxrects", options: { rule: "bssf" } },
  { id: "maxrects-blsf", strategy: "maxrects", options: { rule: "blsf" } },
  { id: "maxrects-baf", strategy: "maxrects", options: { rule: "baf" } },
  { id: "maxrects-bl", strategy: "maxrects", options: { rule: "bl" } },
  { id: "maxrects-cp", strategy: "maxrects", options: { rule: "cp" } },
  { id: "select", strategy: "select", options: {} },
  { id: "anneal-maxrects-bl-k16", strategy: "anneal", options: { member: MAXRECTS_BL, iterations: 16 } },
  { id: "anneal-skyline-k16", strategy: "anneal", options: { member: "skyline", iterations: 16 } },
  { id: "genetic-maxrects-bl-k16", strategy: "genetic", options: { member: MAXRECTS_BL, iterations: 16, population: 4 } },
  { id: "tabu-maxrects-bl-k16", strategy: "tabu", options: { member: MAXRECTS_BL, iterations: 16, neighbors: 4 } },
  { id: "pack", strategy: "select", options: { table: PACK_DEFAULT_TABLE } },
  { id: "rows-graph-bfs", strategy: "rows", options: { sortOrder: GRAPH_BFS } },
  { id: "maxrects-bl-graph-bfs", strategy: "maxrects", options: { rule: "bl", sortOrder: GRAPH_BFS } },
]);

/**
 * This function tells if a pack entry reads the links of the items: its sort order is a graph order of `packing`.
 * Only these entries get a pack input with `links`. Thus the pack input of each other entry does not change.
 */
export function readsLinks(entry: PackEntry): boolean {
  if (entry.config !== undefined) return configReadsLinks(entry.config);
  const order = fullOptions(entry)["sortOrder"];
  return (GRAPH_ORDERS as readonly unknown[]).includes(order);
}

/** The id of the composite pack entry `select` in the pair ids. */
export const SELECT_PACK = "select";

/**
 * This function gives the member that the table of `select` picks for an input: `rows` or `maxrects-bl`.
 * The pick comes from the features of the pack input alone. The member ids are also the ids of their pack entries.
 */
export function selectMemberOf(input: LayoutInput): string {
  return SELECT_MEMBERS[selectLeaf(selectFeatures(packInputOf(input))).pick]!.id;
}

/** The name of the portfolio router of `highways` 0.6.0 in the pair ids. The runner uses `portfolioRouter()` with its defaults. */
export const PORTFOLIO_ROUTER = "portfolio";

/**
 * The highway strategies of `highways` 0.9.1 that the joint runner races as routers: the 5 strategies of wave 3.
 * Each strategy makes a plan of highways, and `follow` routes the plan (`highwayRouterStrategy`).
 */
export const HIGHWAY_ROUTERS: readonly string[] = Object.freeze(["steiner", "gaps", "streets", "search", "interchanges"]);

/** This function gives the router strategy of a name of `HIGHWAY_ROUTERS`: the highway strategy of the registry, then `follow`. */
export function highwayRouterOf(name: string): Strategy<"router", object> {
  if (!HIGHWAY_ROUTERS.includes(name)) throw new RangeError(`The joint runner races no highway strategy "${name}". The highway routers are ${HIGHWAY_ROUTERS.join(", ")}.`);
  return highwayRouterStrategy(getStrategy(STRATEGIES, "highway", name) as Strategy<"highway", object>);
}

/**
 * The routers of the joint runner: the 9 router strategies of `highways`, in the order of its benchmark, then `HIGHWAY_ROUTERS`, then the portfolio router.
 * Version `bench-3` of the space adds `HIGHWAY_ROUTERS`.
 */
export const ROUTERS: readonly string[] = Object.freeze([...Object.keys(routerStrategies), ...HIGHWAY_ROUTERS, PORTFOLIO_ROUTER]);

/**
 * The open routers of the playground and of the cover. The list has each router and highway strategy of `KEYED_STRATEGIES` outside `ROUTERS`, then each form of `MEMBER_FORMS`.
 * The headline pairs do not race them. Only the pairs of the cover run them, and a router entry can name each of them.
 * Since `highways` 0.15.0, `KEYED_STRATEGIES` holds each keyed entry of the registry, and `STRATEGIES` holds only a part of them (L129).
 */
export const OPEN_ROUTERS: readonly string[] = Object.freeze(openRouterNames());

/** This function gives the names of `OPEN_ROUTERS`, each only once, in the order of the registry. */
function openRouterNames(): string[] {
  const names = new Set<string>();
  for (const s of listStrategies(KEYED_STRATEGIES, "router")) if (!ROUTERS.includes(s.name)) names.add(s.name);
  for (const s of listStrategies(KEYED_STRATEGIES, "highway")) if (!ROUTERS.includes(s.name)) names.add(s.name);
  for (const name of Object.keys(MEMBER_FORMS)) if (!ROUTERS.includes(name)) names.add(name);
  return [...names];
}

/**
 * This function gives the router strategy of a name of `OPEN_ROUTERS`.
 * A router strategy of `KEYED_STRATEGIES` is the strategy itself. A highway strategy gets `follow` (`highwayRouterStrategy`). A member form is the member of the portfolio.
 */
export function openRouterOf(name: string): Strategy<"router", object> {
  if (!OPEN_ROUTERS.includes(name)) throw new RangeError(`There is no open router "${name}".`);
  const router = listStrategies(KEYED_STRATEGIES, "router").find((s) => s.name === name);
  if (router !== undefined) return router as Strategy<"router", object>;
  const highway = listStrategies(KEYED_STRATEGIES, "highway").find((s) => s.name === name);
  if (highway !== undefined) return highwayRouterStrategy(highway as Strategy<"highway", object>);
  return portfolioMember(name)!;
}

/**
 * One router entry: a router strategy of `highways`, or `portfolio`, with options over its defaults, or a config of `routeSpace`. The id names the entry in the pair ids.
 * A router name of `RunOptions.routers` is the entry with that id and no options.
 */
export interface RouterEntry {
  readonly id: string;
  /** The name of a router strategy of `highways`, or `portfolio` for `portfolioRouter`. */
  readonly router: string;
  readonly options: Readonly<Record<string, unknown>>;
  /**
   * A canonical config of `routeSpace` of `highways`. An entry with a config has the router `CONFIG_ROUTER` and no options, and routes with `routeConfig`.
   * Make it with `routeConfigEntry`.
   */
  readonly config?: StrategyConfig;
}

/** The router of a router entry with a config of `routeSpace`. It is not the name of a strategy of `highways`. */
export const CONFIG_ROUTER = "config";

/** The strategy space of `highways`, with the type of `layout-contract`. */
const ROUTE_SPACE = routeSpace as unknown as StrategySpace;

/**
 * This function gives the router entry of a config of `routeSpace`. The entry holds the canonical config.
 * The default id is `cfg-` and the `configId` of the config. A config with a break of `checkConfig` causes a `RangeError`.
 */
export function routeConfigEntry(config: StrategyConfig, id?: string): RouterEntry {
  const breaks = checkConfig(ROUTE_SPACE, config);
  if (breaks.length > 0) throw new RangeError(`The config is not a config of routeSpace: ${breaks.map((b) => `${b.claim}: ${b.detail}`).join("; ")}.`);
  const canonical = canonicalConfig(ROUTE_SPACE, config);
  return { id: id ?? `${CONFIG_ID_PREFIX}${configId(ROUTE_SPACE, canonical)}`, router: CONFIG_ROUTER, options: {}, config: canonical };
}

/** The node limit of each router and highway strategy of `KEYED_STRATEGIES`, by its name. The options of the stage `routing` have the same names. */
const NODE_LIMITS: ReadonlyMap<string, number | undefined> = /* @__PURE__ */ new Map(
  (["router", "highway"] as const).flatMap((step) => listStrategies(KEYED_STRATEGIES, step).map((s): [string, number | undefined] => [s.name, s.maxNodes])),
);

/**
 * This function gives the router of a config of `routeSpace`. Its node limit is the limit of the strategy of the stage `routing`, because `routeConfig` does not examine it.
 * A config with the option `portfolio` of the stage `combine` has no stage `routing`. It keeps the limit of the router `portfolio`.
 * A gate and the `follow` step keep the limit of their strategy.
 */
function routerOfConfig(id: string, config: StrategyConfig): Router {
  const routing = config.stages["routing"]?.option;
  const maxNodes = config.stages["combine"]?.option === PORTFOLIO_ROUTER ? portfolioStrategy.maxNodes : routing === undefined ? undefined : NODE_LIMITS.get(routing);
  return { name: id, ...(maxNodes === undefined ? {} : { maxNodes }), route: (graph) => routeConfig(graph, config) };
}

/** This function gives the router entry of a router name or of an entry. A name gives the entry with no options. */
export function routerEntryOf(router: string | RouterEntry): RouterEntry {
  return typeof router === "string" ? { id: router, router, options: {} } : router;
}

/** The stretch caps of the cells of `highways`. */
export const CAPS: readonly number[] = Object.freeze([1.1, 1.25, 1.5]);

/** A stage of a pair. The stage `pack` of a pack entry starts on its first pair. */
export type PairPhase = "pack" | "route";

/** The record of a pair that did not finish: the reason of its skip, and the facts that the option `budget` of the record holds. */
export interface PairTag {
  readonly reason: string;
  readonly facts: Readonly<Record<string, unknown>>;
}

/** The options of `runInput`. */
export interface RunOptions {
  /** The pack entries. The default is `PACK_ENTRIES`. */
  readonly packs?: readonly PackEntry[];
  /** The router names or router entries. The default is `ROUTERS`. */
  readonly routers?: readonly (string | RouterEntry)[];
  /**
   * The ids of the pairs to run, for example `rows+corners`. The default is each pair of `packs` and `routers`.
   * With this list, the runner runs only the pairs of the list, and packs only the entries of these pairs and of the lane pairs.
   */
  readonly pairs?: readonly string[];
  /** The count of the timed routes of each router. The default is 2, the least count of `benchRun`. */
  readonly repeat?: number;
  /** The id of the corpus. The default is `joint-v1`. The CLI gives the corpus of its argument. */
  readonly corpus?: string;
  readonly env?: RunEnv;
  readonly commit?: string;
  /** The clock in milliseconds. The default is `performance.now`. */
  readonly now?: () => number;
  /**
   * This function is called before each stage of a pair. A time budget starts its clock here.
   * A lane pair, a skeleton pair and an optimizer pair also have the two stages, each one time. Their stage `route` is the last route, and their stage `pack` holds each step before it.
   */
  readonly onStart?: (pair: string, phase: PairPhase) => void;
  /** The plain pairs, the lane pairs, the skeleton pairs and the optimizer pairs that did not finish in an earlier process. Each gives its tagged record, with no pack and no route. */
  readonly tags?: ReadonlyMap<string, PairTag>;
  /**
   * The lane pairs of the joint strategy of L13 (`laneEntries`). The default is none, so the default plan does not change.
   * Each lane pair gives one more record after the records of the pack entries and the routers.
   */
  readonly lanes?: readonly LaneEntry[];
  /** The options of the lane count and of the lane margins. The options of a lane entry replace them for that entry. */
  readonly laneOptions?: LaneOptions;
  /**
   * The iteration pairs of L11 (`iterEntries`). The default is none, so the default plan does not change.
   * Each iteration pair gives one more record after the records of the lane pairs.
   */
  readonly iterate?: readonly IterEntry[];
  /** The least space between two facing sides of an iteration pair. The default is `ITER_FLOOR_SPACE`. */
  readonly iterFloor?: number;
  /**
   * The skeleton pairs (`skeletonEntries`). The default is none, so the default plan does not change.
   * Each skeleton pair gives one more record after the records of the iteration pairs.
   */
  readonly skeletons?: readonly SkeletonEntry[];
  /**
   * The optimizer pairs (`optimizeEntries`). The default is none, so the default plan does not change.
   * Each optimizer pair gives one more record after the records of the skeleton pairs.
   */
  readonly optimized?: readonly OptimizeEntry[];
  /**
   * With `true`, the runner frees the routes of each router that no lane pair, iteration pair, skeleton pair or optimizer pair reads. It frees them after the first pair that yields them.
   * The runner keeps their measures and joint values, so the records do not change. A later pair with the same pack output then has no `result`.
   * The default is `false`. The bench sets it, because the routes of all routers of a large input do not fit in the heap (L63).
   */
  readonly freeRoutes?: boolean;
  /**
   * The rule of the second timed run. The default is none, so each pack and each route runs two times.
   * With a rule, a pack or a route over `limitMs` has no second run. Its record then has `oneRun: true` and `deterministic: null`.
   */
  readonly secondRun?: SecondRunRule;
}

/** The rule of the second timed run of the slow stages of one input (`docs/JOINT-BENCH.md`, "One timed run for a slow stage"). */
export interface SecondRunRule {
  /** The limit of the first run of a pack or of a route, in milliseconds. A time equal to the limit is not over it. */
  readonly limitMs: number;
  /** The ids of the sentinel pairs of the input. A sentinel keeps its second run over the limit, and its record has the times of the two runs. */
  readonly sentinels?: ReadonlySet<string>;
}

/** The time measure of the first runs of a sentinel record: the sum of the pack and of the route. */
export const FIRST_RUN_MS = "time.first.ms";
/** The measure of the second runs, see `FIRST_RUN_MS`. */
export const SECOND_RUN_MS = "time.second.ms";

/** The times of the runs of one stage, in the order of the runs. A stage with one run has no second time. */
interface StageTimes {
  readonly first: number;
  readonly second?: number;
}

/** This function joins the claims "same twice" of two stages. A difference stays a difference, and a stage with no claim gives no claim. */
export function joinClaims(a: boolean | null, b: boolean | null): boolean | null {
  if (a === false || b === false) return false;
  return a === null || b === null ? null : true;
}

/**
 * This function gives the input of the packer: the boxes without `group` and `parent`. No strategy of `packing` 0.2.10 supports groups.
 * With the option `links`, the input also has the links of the edges (`packLinks` of `layout-contract`). A graph order reads them.
 */
export function packInputOf(input: LayoutInput, options: PackInputOptions = {}): PackInput {
  const boxes = input.boxes.map((box) => {
    const { group: _group, parent: _parent, ...rest } = box;
    return rest;
  });
  return toPackInput({ ...input, boxes }, options);
}

/** The routed input of one pack: the placed boxes, and the edges between them. */
export interface PackedInput {
  readonly input: LayoutInput;
  /** The count of the edges with an end in the overflow. The router does not get them. */
  readonly dropped: number;
}

/**
 * This function applies a pack to an input. An overflow box has no position, so the function drops it and each edge with an end on it.
 * The result has `base` set to the id of the input and `change` set to `packed`.
 */
export function packedInput(input: LayoutInput, output: PackOutput, packId: string): PackedInput {
  const placed = new Set(output.placements.map((p) => p.id));
  const applied = applyPack(input, output);
  const boxes = applied.boxes.filter((b) => placed.has(b.id));
  const edges = (applied.edges ?? []).filter((e) => placed.has(e.source) && placed.has(e.target));
  const dropped = (applied.edges?.length ?? 0) - edges.length;
  const { hash: _hash, ...rest } = applied;
  return { input: { ...rest, id: `${input.id}#${packId}`, base: input.id, change: "packed", boxes, edges }, dropped };
}

/** This function gives the hash form of a route result, as the router stage of `docs/PROMOTION.md` gives it. The routes go in the order of the edge ids. */
export function routeHash(result: Result): string {
  const routes = [...result.routes].sort((a, b) => (a.edge < b.edge ? -1 : a.edge > b.edge ? 1 : 0));
  return outputHash({ routes, levels: result.levels, bundles: result.bundles, runs: result.runs }, { grid: RECORD_EPS });
}

/** This function gives the hash of a joint output: `outputHash` of the list of the pack hash and the route hash. */
export function jointHash(pack: string, route: string): string {
  return outputHash([pack, route]);
}

/** The tolerance of a stretch above a cap. `portfolioFacts` of `highways` 0.6.0 uses the same value. */
export const CAP_EPS = 1e-9;

/**
 * This function gives the function of the route facts of the outputs on the graph `graph`. The values are the values of `portfolioFacts` of `highways` 0.6.0.
 * - `over(cap)` counts the edges whose stretch of `exactStretches` is above the cap. That stretch is the route length without its two plug ends, divided by the shortest way of the exact network.
 * - An edge without a route or without a way in the network has no stretch. An edge with a shortest way of 1 unit or less also has none.
 * - `hard` counts the breaks of each rule of `checkProperties`, and `mixed` is `mixedSegments`.
 * The function builds the exact network one time for the graph, at the first call.
 */
export function routeFacts(graph: Graph): (result: Result) => PortfolioFacts {
  let stretches: ReturnType<typeof exactStretches> | undefined;
  return (result) => {
    stretches ??= exactStretches(graph);
    const values = [...stretches(result.routes).values()];
    const hard: Record<string, number> = {};
    for (const b of checkProperties(graph, result, 1_000_000)) hard[b.rule] = (hard[b.rule] ?? 0) + 1;
    return { hard, over: (cap) => values.filter((v) => v > cap + CAP_EPS).length, mixed: mixedSegments(graph, result) };
  };
}

/**
 * This function gives the measures and the hard counts of the route facts (`routeFacts`). The guard of the portfolio router of `highways` uses the same facts.
 * `route.cap.<cap>` is the count of the edges with a stretch of `exactStretches` above the cap. `route.mixed` is the count of the mixed shared segments.
 * `route.<rule>` is the count of the breaks of each hard rule of `checkProperties`, for the rules with a break.
 */
export function factMeasures(facts: PortfolioFacts, caps: readonly number[] = CAPS): { readonly measures: Record<string, number>; readonly hard: Record<string, number> } {
  const measures: Record<string, number> = Object.fromEntries(caps.map((c) => [`route.cap.${c}`, facts.over(c)]));
  measures["route.mixed"] = facts.mixed;
  const hard = Object.fromEntries(Object.entries(facts.hard).filter(([, v]) => v > 0).map(([rule, v]) => [`route.${rule}`, v]));
  return { measures, hard };
}

/** The result of one router on one packed input. Pack entries with the same output share it. */
interface RouteRun {
  readonly ok: true;
  readonly result: Result;
  readonly hash: string;
  readonly ms: number;
  /** The time of each run. */
  readonly runs: StageTimes;
  /** The value is `null` when the route had one run. */
  readonly deterministic: boolean | null;
  readonly measures: Record<string, number>;
  readonly hard: Record<string, number>;
  /** The time of each step of the route, in milliseconds, by the name of its measure. */
  readonly times: Record<string, number>;
}

/** The joint values of a route, and the time to compute them. */
interface JointValues {
  readonly values: ReturnType<typeof jointMeasures>;
  readonly ms: number;
}

/** A route that the runner freed (`freeRoutes`): the facts of `RouteRun` without the result, with the count of the routes and the joint values. */
interface FreedRoute extends Omit<RouteRun, "result"> {
  readonly count: number;
  readonly joint: JointValues;
}

/** A router that did not run on an input, with the reason. */
interface RouteMiss {
  readonly ok: false;
  readonly reason: string;
}

/** This function gives the message of an error. */
function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** This function keeps the finite values of a record of measures. */
function finite(values: Readonly<Record<string, number>>): Record<string, number> {
  return Object.fromEntries(Object.entries(values).filter(([, v]) => typeof v === "number" && Number.isFinite(v)));
}

/**
 * This function gives the router of an entry: a router strategy of `highways`, or `portfolio` for `portfolioRouter()`, with the options of the entry.
 * An entry with a config of `routeSpace` routes with `routeConfig`.
 */
export function routerOf(entry: RouterEntry): Router {
  if (entry.config !== undefined) return routerOfConfig(entry.id, entry.config);
  const custom = Object.keys(entry.options).length > 0;
  if (entry.router === PORTFOLIO_ROUTER) return custom ? portfolioRouter(entry.options) : portfolioRouter();
  const s = HIGHWAY_ROUTERS.includes(entry.router)
    ? highwayRouterOf(entry.router)
    : OPEN_ROUTERS.includes(entry.router)
      ? openRouterOf(entry.router)
      : Object.hasOwn(routerStrategies, entry.router)
        ? (routerStrategies as unknown as Readonly<Record<string, Strategy<"router", object>>>)[entry.router]
        : undefined;
  if (s === undefined) throw new RangeError(`There is no router "${entry.router}". The routers are ${ROUTERS.join(", ")}, and the names of OPEN_ROUTERS.`);
  return custom ? asRouter(s, entry.options) : asRouter(s);
}

/**
 * This function routes one graph with one router and measures the result. `facts` is the function of `routeFacts` of the graph.
 * The result holds the time of each step in `times` (`time.bench.ms`, `time.facts.ms`, `time.measures.ms` and `time.hash.ms`).
 * After the routes pass `limitMs`, no more routes start. A route with one run gives no claim "same twice".
 */
function routeOnce(name: RouterEntry, graph: Graph, facts: (result: Result) => PortfolioFacts, fixture: string, repeat: number, now: () => number, limitMs: number): RouteRun | RouteMiss {
  const router = routerOf(name);
  if (graph.nodes.length > (router.maxNodes ?? Infinity)) return { ok: false, reason: `The graph has ${graph.nodes.length} nodes, above the limit ${router.maxNodes} of the router.` };
  try {
    // `benchRun` gives one time for all its routes, so this wrapper keeps the time of each route in order.
    const runs: number[] = [];
    const timed: Router = Object.create(router, {
      route: {
        value: (g: Graph): Result => {
          const start = now();
          const routed = router.route(g);
          runs.push(now() - start);
          return routed;
        },
      },
    }) as Router;
    const t0 = now();
    const { row, result } = benchRun(timed, fixture, graph, repeat, limitMs);
    const t1 = now();
    const fact = factMeasures(facts(result));
    const t2 = now();
    const hard: Record<string, number> = { "route.violations": row.violations, ...fact.hard };
    const keyed = routeMeasures(graph, result, row);
    const t3 = now();
    const measures: Record<string, number> = { "route.ms": row.ms };
    for (const [key, value] of Object.entries(keyed)) measures[measureName(key)] = value;
    Object.assign(measures, fact.measures);
    const hash = routeHash(result);
    const t4 = now();
    const times = { "time.bench.ms": t1 - t0, "time.facts.ms": t2 - t1, "time.measures.ms": t3 - t2, "time.hash.ms": t4 - t3 };
    const stage: StageTimes = { first: runs[0]!, ...(runs[1] === undefined ? {} : { second: runs[1] }) };
    return { ok: true, result, hash, ms: row.ms, runs: stage, deterministic: runs.length < 2 ? null : row.deterministic, measures: finite(measures), hard, times };
  } catch (e) {
    return { ok: false, reason: `error: ${messageOf(e)}` };
  }
}

/** The facts of one pack of one input. */
type PackRun =
  | {
      readonly ok: true;
      readonly output: PackOutput;
      readonly hash: string;
      readonly ms: number;
      readonly runs: StageTimes;
      readonly deterministic: boolean | null;
      readonly measures: Record<string, number>;
      readonly hard: Record<string, number>;
    }
  | { readonly ok: false; readonly reason: string };

/** This function operates a step that gives a pack output two times, for the time and for the rule "same twice". A first run over `limitMs` has no second run. */
function timedPack(step: () => PackOutput, score: PackInput, now: () => number, limitMs: number): Extract<PackRun, { ok: true }> {
  const t0 = now();
  const output = step();
  const t1 = now();
  const first = t1 - t0;
  const hash = packHash(output);
  let runs: StageTimes = { first };
  let deterministic: boolean | null = null;
  if (first <= limitMs) {
    const t2 = now();
    const again = step();
    runs = { first, second: now() - t2 };
    deterministic = packHash(again) === hash;
  }
  const hard = Object.fromEntries(Object.entries(checkHard(score, output, undefined, { exactContainer: true })).map(([k, v]) => [`pack.${k}`, v]));
  const measures = finite(measure(score, output) as unknown as Record<string, number>);
  return { ok: true, output, hash, ms: runs.second === undefined ? first : (first + runs.second) / 2, runs, deterministic, measures, hard };
}

/**
 * This function packs one input with one entry two times, for the time and for the rule "same twice".
 * A first pack over `limitMs` has no second pack, so it gives its own time and no claim.
 * The hard breaks and the measures use `score`, the default is the packed input. A lane pass packs an input with larger margins, and scores the pack on the input of the corpus.
 */
function packOnce(entry: PackEntry, input: PackInput, cell: Readonly<Record<string, unknown>> | undefined, seed: number, now: () => number, limitMs: number, score: PackInput = input): PackRun {
  const miss = cellMiss(entry, cell);
  if (miss !== undefined) return { ok: false, reason: unsupportedReason(miss) };
  try {
    return timedPack(() => packEntry(entry, input, seed), score, now, limitMs);
  } catch (e) {
    // A config entry has no cell check before the pack, so its refusal is a skip, not an error. A registry entry keeps the reason of earlier records.
    if (entry.config !== undefined && e instanceof UnsupportedCell) return { ok: false, reason: unsupportedReason(e) };
    return { ok: false, reason: `error: ${messageOf(e)}` };
  }
}

/** This function gives the skip reason of a cell that a pack entry does not support. */
function unsupportedReason(miss: { readonly dimension: string; readonly value: string }): string {
  return `The strategy does not support ${miss.dimension} ${miss.value}.`;
}

/**
 * This function gives the full options of a pack entry: the defaults of its strategy and the options of the entry.
 * For an entry with a config, the full options are `{ config }` with the canonical config. The records hold them in `packOptions`.
 */
export function fullOptions(entry: PackEntry): Record<string, unknown> {
  if (entry.config !== undefined) return { config: entry.config };
  return { ...(packStrategy(entry.strategy).defaults as Record<string, unknown>), ...entry.options };
}

/** The result of one pair: its record, and the pack and the routes of a pair that did not skip. The site draws them. */
export interface PairRun {
  readonly record: LayoutRecord;
  /** The packed input that the router got: the placed boxes and their edges. A pair with a skipped pack has none. */
  readonly packed?: PackedInput;
  /** The output of the pack. A pair with a skipped pack has none. */
  readonly pack?: PackOutput;
  /** The output of the router. A skipped pair has none. With `freeRoutes`, a later pair with the same pack output and router has none. */
  readonly result?: Result;
}

/**
 * This function packs and routes one input with each pair of a pack entry and a router, one pair at each step. It gives the result of each pair.
 * The records are the records of `runInput`, in the same order. A caller can stop after each pair, for example to show progress.
 */
export function* pairRuns(input: LayoutInput, cell: Readonly<Record<string, unknown>> | undefined, options: RunOptions = {}): Generator<PairRun, void, undefined> {
  const packs = options.packs ?? PACK_ENTRIES;
  // Each reader of a record cuts its pair id at the first separator, so no pack part can hold one.
  for (const entry of [packs, options.lanes ?? [], options.iterate ?? [], options.skeletons ?? [], options.optimized ?? []].flat()) checkPackId(entry.id);
  const routerEntries = (options.routers ?? ROUTERS).map(routerEntryOf);
  const routers = routerEntries.map((r) => r.id);
  const byId = new Map(routerEntries.map((r) => [r.id, r]));
  const entryOf = (id: string): RouterEntry => byId.get(id) ?? routerEntryOf(id);
  const only = options.pairs === undefined ? undefined : new Set(options.pairs);
  const repeat = options.repeat ?? 2;
  const now = options.now ?? ((): number => performance.now());
  const limitMs = options.secondRun?.limitMs ?? Infinity;
  if (!(limitMs > 0)) throw new RangeError(`The limit of the first run is a number above 0, not ${limitMs}.`);
  /** This function tells if a pair of the input is a sentinel. */
  const isSentinel = (pair: string): boolean => options.secondRun?.sentinels?.has(pair) ?? false;
  /** This function runs one step and gives its value with its time in milliseconds. The lane step uses it for the counts of the lanes and for the margins. */
  const timed = <T>(step: () => T): { readonly value: T; readonly ms: number } => {
    const t0 = now();
    const value = step();
    return { value, ms: now() - t0 };
  };
  const seed = input.seed ?? 0;
  const packInput = packInputOf(input);
  // Only the entries of `readsLinks` get the links. Their pack input is made once, and the measures and the hard rules read `packInput`.
  let linked: PackInput | undefined;
  const inputFor = (entry: PackEntry): PackInput => (readsLinks(entry) ? (linked ??= packInputOf(input, { links: true })) : packInput);
  const target = input.container?.aspect ?? 1;
  const edgeCount = input.edges?.length ?? 0;
  const shared = new Map<string, PackGroup>();
  const packRuns = new Map<string, PackRun>();
  const iterating = (options.iterate?.length ?? 0) > 0;
  const free = options.freeRoutes ?? false;
  // The lane pairs and the iteration pairs read the routes of their routers, so the runner keeps them.
  const keep = new Set([...(options.lanes ?? []).map((l) => l.router), ...(options.iterate ?? []).map((i) => i.router), ...[...(options.skeletons ?? []), ...(options.optimized ?? [])].map((s) => s.router)]);
  const jointOf = new WeakMap<RouteRun, JointValues>();

  const factsOf = (entry: PackEntry, router: string, id: string = entry.id, extra: Readonly<Record<string, unknown>> = {}) => ({
    stage: "joint" as const,
    step: "joint",
    strategy: pairId(id, router),
    options: { pack: id, packStrategy: entry.strategy, packOptions: fullOptions(entry), router, ...routerFacts(entryOf(router)), ...extra },
    corpus: options.corpus ?? "joint-v1",
    seed,
    ...(options.env === undefined ? {} : { env: options.env }),
    ...(options.commit === undefined ? {} : { commit: options.commit }),
  });
  const skippedRecord = (entry: PackEntry, router: string, reason: string, id?: string, extra?: Readonly<Record<string, unknown>>): LayoutRecord =>
    toLayoutRecord(input, { ...factsOf(entry, router, id, extra), measures: {}, hard: {}, deterministic: null, ms: 0, skipped: reason });

  /** This function gives the shared group of a pack output: the packed input, its graph and its routes. Pack outputs with the same hash share one group. */
  const groupOf = (run: Extract<PackRun, { ok: true }>, packId: string): PackGroup => {
    const key = `${run.hash}:${JSON.stringify(run.output.moved)}`;
    let group = shared.get(key);
    if (group === undefined) {
      const t0 = now();
      const packed = packedInput(input, run.output, packId);
      const boxes: readonly LayoutBox[] = packed.input.boxes;
      const edges: readonly LayoutEdge[] = packed.input.edges ?? [];
      const graph = inputGraph(packed.input as unknown as Parameters<typeof inputGraph>[0]);
      const facts = placementFacts(boxes, edges);
      group = { packed, facts, graph, check: routeFacts(graph), routes: new Map(), plain: new Map(), freed: new Map(), placementMs: now() - t0 };
      shared.set(key, group);
    }
    return group;
  };
  /** This function gives the route of a group. A sentinel needs two runs, so it routes again when the route of an earlier pair had one run. */
  const routeOf = (g: PackGroup, name: string, sentinel = false): RouteRun | RouteMiss => {
    let r = g.routes.get(name);
    if (r === undefined || (sentinel && r.ok && r.deterministic === null)) {
      r = routeOnce(entryOf(name), g.graph, g.check, g.packed.input.id, repeat, now, sentinel ? Infinity : limitMs);
      g.routes.set(name, r);
    }
    return r;
  };
  /** This function gives the routes of one router on a group without the measures: the routes of `routeOf` when they exist, else one plain route. */
  const plainOf = (g: PackGroup, name: string): PlainRoute | RouteMiss => {
    const full = g.routes.get(name);
    if (full !== undefined) return full.ok ? { ok: true, routes: full.result.routes, ms: full.ms } : full;
    let r = g.plain.get(name);
    if (r === undefined) {
      r = plainRoute(entryOf(name), g.graph, now);
      g.plain.set(name, r);
    }
    return r;
  };
  /**
   * This function gives the joint values of a route. The joint measures depend only on the group and its routes.
   * With iteration pairs or with `freeRoutes`, the runner keeps them, so a round and its record, or two pack entries with one output, share them. A run without the two options does not change.
   */
  const jointFor = (g: PackGroup, route: RouteRun): JointValues => {
    const caching = iterating || free;
    let cached = caching ? jointOf.get(route) : undefined;
    if (cached === undefined) {
      const t0 = now();
      const values = jointMeasures(g.facts, route.result.routes, edgeCount - g.packed.dropped, target);
      cached = { values, ms: now() - t0 };
      if (caching) jointOf.set(route, cached);
    }
    return cached;
  };
  const recordOf = (
    entry: PackEntry,
    router: string,
    run: Extract<PackRun, { ok: true }>,
    g: PackGroup,
    route: RouteRun | FreedRoute,
    packMs: number,
    totalMs: number,
    deterministic: boolean | null,
    id?: string,
    extra?: Readonly<Record<string, unknown>>,
    more: Readonly<Record<string, number>> = {},
  ): LayoutRecord => {
    const { values: joint, ms: jointMs } = "joint" in route ? route.joint : jointFor(g, route);
    const measures = finite({
      ...run.measures,
      "pack.ms": packMs,
      ...route.measures,
      ...joint,
      "joint.overflow.edges": g.packed.dropped,
      "joint.routes": "count" in route ? route.count : route.result.routes.length,
      "joint.ms": totalMs,
      ...route.times,
      "time.placement.ms": g.placementMs,
      "time.joint.ms": jointMs,
      ...more,
    });
    return toLayoutRecord(input, {
      ...factsOf(entry, router, id, extra),
      measures,
      hard: { ...run.hard, ...route.hard },
      deterministic,
      ...(deterministic === null ? { oneRun: true } : {}),
      ms: totalMs,
      outputHash: jointHash(run.hash, route.hash),
    });
  };

  /** This function gives the times of the two runs of a sentinel pair with a stage over the limit. Each other pair gives none. */
  const sentinelTimes = (pair: string, pack: StageTimes, route: StageTimes): Readonly<Record<string, number>> => {
    if (!isSentinel(pair) || pack.second === undefined || route.second === undefined) return {};
    if (pack.first <= limitMs && route.first <= limitMs) return {};
    return { [FIRST_RUN_MS]: pack.first + route.first, [SECOND_RUN_MS]: pack.second + route.second };
  };

  for (const entry of packs) {
    const chosen = only === undefined ? routers : routers.filter((router) => only.has(pairId(entry.id, router)));
    for (const router of chosen) {
      const tag = options.tags?.get(pairId(entry.id, router));
      if (tag !== undefined) yield { record: skippedRecord(entry, router, tag.reason, undefined, { budget: tag.facts }) };
    }
    const mine = chosen.filter((router) => !options.tags?.has(pairId(entry.id, router)));
    if (mine.length === 0) continue;
    options.onStart?.(pairId(entry.id, mine[0]!), "pack");
    const kept = mine.some((router) => isSentinel(pairId(entry.id, router)));
    const run = packOnce(entry, inputFor(entry), cell, seed, now, kept ? Infinity : limitMs, packInput);
    packRuns.set(entry.id, run);
    if (!run.ok) {
      for (const router of mine) yield { record: skippedRecord(entry, router, run.reason) };
      continue;
    }
    const g = groupOf(run, entry.id);
    for (const router of mine) {
      options.onStart?.(pairId(entry.id, router), "route");
      const pair = pairId(entry.id, router);
      const freed = g.freed.get(router);
      if (freed !== undefined && !(isSentinel(pair) && freed.deterministic === null)) {
        yield { record: recordOf(entry, router, run, g, freed, run.ms, run.ms + freed.ms, joinClaims(run.deterministic, freed.deterministic), undefined, undefined, sentinelTimes(pair, run.runs, freed.runs)), packed: g.packed, pack: run.output };
        continue;
      }
      const route = routeOf(g, router, isSentinel(pair));
      if (!route.ok) {
        yield { record: skippedRecord(entry, router, route.reason), packed: g.packed, pack: run.output };
        continue;
      }
      yield { record: recordOf(entry, router, run, g, route, run.ms, run.ms + route.ms, joinClaims(run.deterministic, route.deterministic), undefined, undefined, sentinelTimes(pair, run.runs, route.runs)), packed: g.packed, pack: run.output, result: route.result };
      if (free && !keep.has(router)) {
        const { result, ...facts } = route;
        g.freed.set(router, { ...facts, count: result.routes.length, joint: jointFor(g, route) });
        g.routes.delete(router);
      }
    }
  }

  const runLane: Required<LaneOptions> = {
    clearance: options.laneOptions?.clearance ?? LANE_CLEARANCE,
    space: options.laneOptions?.space ?? LANE_SPACE,
    cap: options.laneOptions?.cap ?? LANE_CAP,
  };
  const gap = input.gap ?? 0;
  for (const lane of options.lanes ?? []) {
    const laneOpts: Required<LaneOptions> = { ...runLane, ...lane.options };
    const entry = packs.find((p) => p.id === lane.pack) ?? PACK_ENTRIES.find((p) => p.id === lane.pack);
    if (entry === undefined) throw new RangeError(`There is no pack entry "${lane.pack}" for the lane pair "${lane.id}".`);
    const extra = { lanes: { variant: lane.variant.name, mode: lane.variant.mode, passes: lane.variant.passes, base: pairId(lane.pack, lane.router), ...laneOpts } };
    // A generator cannot yield in a closure, so each skip of a lane pair yields its record here.
    const skip = (reason: string): PairRun => ({ record: skippedRecord(entry, lane.router, reason, lane.id, extra) });
    const lanePair = pairId(lane.id, lane.router);
    const laneTag = options.tags?.get(lanePair);
    if (laneTag !== undefined) {
      yield { record: skippedRecord(entry, lane.router, laneTag.reason, lane.id, { ...extra, budget: laneTag.facts }) };
      continue;
    }
    options.onStart?.(lanePair, "pack");
    let run = packRuns.get(lane.pack) ?? packOnce(entry, inputFor(entry), cell, seed, now, limitMs, packInput);
    packRuns.set(lane.pack, run);
    if (!run.ok) {
      yield skip(run.reason);
      continue;
    }
    let g = groupOf(run, entry.id);
    let routes = plainOf(g, lane.router);
    if (!routes.ok) {
      yield skip(routes.reason);
      continue;
    }
    // The first pass is the base pair: its pack time and its route time count in the time of the lane pair.
    let packMs = run.ms;
    let totalMs = run.ms + routes.ms;
    let deterministic = run.deterministic;
    let laneMs = 0;
    let boxes: readonly LayoutBox[] = input.boxes;
    const ids = new Set(input.boxes.map((b) => b.id));
    // The time of the lane step: each count of the lanes and each turn of the margins adds to `time.lanes.ms`.
    const counted = (routeList: Parameters<typeof sideLanes>[1]): Map<string, BoxLanes> => {
      const step = timed(() => sideLanes(g.graph, routeList, ids, laneOpts));
      laneMs += step.ms;
      return step.value;
    };
    const first = counted(routes.routes);
    let lanes = first;
    let failed: string | undefined;
    let final: RouteRun | undefined;
    for (let pass = 1; pass <= lane.variant.passes; pass++) {
      if (pass > 1) lanes = counted(routes.routes);
      const placements = run.output.placements;
      const turned = timed(() => laneMargins(boxes, placements, lanes, gap, lane.variant.mode, laneOpts));
      laneMs += turned.ms;
      boxes = turned.value;
      const next = packInputOf({ ...input, boxes }, { links: readsLinks(entry) });
      run = packOnce(entry, next, cell, seed, now, limitMs, packInput);
      if (!run.ok) {
        failed = run.reason;
        break;
      }
      packMs += run.ms;
      deterministic = joinClaims(deterministic, run.deterministic);
      g = groupOf(run, lane.id);
      if (pass < lane.variant.passes) {
        routes = plainOf(g, lane.router);
        if (!routes.ok) {
          failed = routes.reason;
          break;
        }
        totalMs += run.ms + routes.ms;
      } else {
        options.onStart?.(lanePair, "route");
        const route = routeOf(g, lane.router);
        if (!route.ok) {
          failed = route.reason;
          break;
        }
        totalMs += run.ms + route.ms;
        deterministic = joinClaims(deterministic, route.deterministic);
        final = route;
      }
    }
    if (failed !== undefined || final === undefined || !run.ok) {
      yield skip(failed ?? "error: the lane pair has no final route");
      continue;
    }
    const last = counted(final.result.routes);
    const more = {
      "lanes.short.base": shortSides(first, laneOpts),
      "lanes.short": shortSides(last, laneOpts),
      "lanes.max.base": maxLanes(first),
      "lanes.max": maxLanes(last),
      "lanes.margin": marginGrowth(input.boxes, boxes),
      "time.lanes.ms": laneMs,
    };
    yield { record: recordOf(entry, lane.router, run, g, final, packMs, totalMs, deterministic, lane.id, extra, more), packed: g.packed, pack: run.output, result: final.result };
  }

  // The iteration pairs of L11. Each pack entry and router has one chain of rounds. The round caps of its iteration pairs read prefixes of the chain.
  // The iteration pairs use the lane options of the run. An iteration entry has no options of its own.
  const laneOpts = runLane;
  const floor = options.iterFloor ?? ITER_FLOOR_SPACE;
  const inputIds = new Set(input.boxes.map((b) => b.id));
  const chains = new Map<string, IterChain | { readonly ok: false; readonly reason: string }>();
  /** This function counts the lanes of the routes of a round one time, and adds the time to `ms`. */
  const lanesOf = (round: IterRound): { readonly lanes: Map<string, BoxLanes>; readonly ms: number } => {
    if (round.lanes === undefined) {
      const step = timed(() => sideLanes(round.g.graph, round.route.result.routes, inputIds, laneOpts));
      round.lanes = { lanes: step.value, ms: step.ms };
    }
    return round.lanes;
  };
  /** This function packs and routes one round with the boxes of `boxes`, after the round `prev`. It gives the round, or the reason of a failure. */
  const roundOf = (entry: PackEntry, router: string, boxes: readonly LayoutBox[], prev: Totals, laneMs: number, best: (r: LayoutRecord) => number): IterRound | string => {
    const run = packOnce(entry, packInputOf({ ...input, boxes }, { links: readsLinks(entry) }), cell, seed, now, limitMs, packInput);
    if (!run.ok) return run.reason;
    const g = groupOf(run, `${ITER_PREFIX_ID}${LANE_SEPARATOR}${entry.id}`);
    const route = routeOf(g, router);
    if (!route.ok) return route.reason;
    const totals: Totals = {
      packMs: prev.packMs + run.ms,
      totalMs: prev.totalMs + run.ms + route.ms,
      laneMs: prev.laneMs + laneMs,
      deterministic: joinClaims(joinClaims(prev.deterministic, run.deterministic), route.deterministic),
    };
    const score = recordOf(entry, router, run, g, route, totals.packMs, totals.totalMs, totals.deterministic);
    return { run, g, route, boxes, score, best: best(score), totals };
  };
  /** This function starts the chain of a pack entry and a router: the base pair, then round 1 with the margins of `lanes-sides`. */
  const startChain = (entry: PackEntry, router: string): IterChain | { readonly ok: false; readonly reason: string } => {
    const run = packRuns.get(entry.id) ?? packOnce(entry, inputFor(entry), cell, seed, now, limitMs, packInput);
    packRuns.set(entry.id, run);
    if (!run.ok) return { ok: false, reason: run.reason };
    const g = groupOf(run, entry.id);
    const routes = plainOf(g, router);
    if (!routes.ok) return { ok: false, reason: routes.reason };
    const counts = timed(() => sideLanes(g.graph, routes.routes, inputIds, laneOpts));
    const first = counts.value;
    const turned = timed(() => laneMargins(input.boxes, run.output.placements, first, gap, "sides", laneOpts));
    const boxes = turned.value;
    const round = roundOf(entry, router, boxes, { packMs: run.ms, totalMs: run.ms + routes.ms, laneMs: 0, deterministic: run.deterministic }, counts.ms + turned.ms, () => 1);
    if (typeof round === "string") return { ok: false, reason: round };
    return { ok: true, entry, router, first, rounds: [round], widened: [0], narrowed: [0] };
  };
  /** This function adds rounds to a chain up to `cap` rounds. It stops at a round without gain, at a round with the same margins, and at a failure. */
  const growChain = (chain: IterChain, cap: number): void => {
    while (chain.rounds.length < cap && chain.stop === undefined) {
      const prev = chain.rounds[chain.rounds.length - 1]!;
      const index = chain.rounds.length + 1;
      // The count of the lanes of the last round is in `lanesOf`, so its time is not in the time of the margins.
      const { lanes, ms } = lanesOf(prev);
      const turned = timed(() => iterMargins(prev.boxes, input.boxes, prev.run.output.placements, lanes, gap, { ...laneOpts, floor }));
      const space = turned.value;
      const laneMs = ms + turned.ms;
      if (space.widened + space.narrowed === 0) {
        chain.stop = { reason: "fixed", at: index };
        break;
      }
      const top = chain.rounds[prev.best - 1]!;
      const round = roundOf(chain.entry, chain.router, space.boxes, prev.totals, laneMs, (score) => (compareRecords(score, top.score) === "better" ? index : prev.best));
      if (typeof round === "string") {
        chain.stop = { reason: "failed", at: index, detail: round };
        break;
      }
      chain.rounds.push(round);
      chain.widened.push(space.widened);
      chain.narrowed.push(space.narrowed);
      if (round.best !== index) chain.stop = { reason: "no-gain", at: index };
    }
  };
  for (const it of options.iterate ?? []) {
    const entry = packs.find((p) => p.id === it.pack) ?? PACK_ENTRIES.find((p) => p.id === it.pack);
    if (entry === undefined) throw new RangeError(`There is no pack entry "${it.pack}" for the iteration pair "${it.id}".`);
    const extra = { iterate: { variant: it.variant.name, rounds: it.variant.rounds, base: pairId(it.pack, it.router), start: "lanes-sides", floor, ...laneOpts } };
    const key = [it.pack, it.router].join(LANE_SEPARATOR);
    let chain = chains.get(key);
    if (chain === undefined) {
      chain = startChain(entry, it.router);
      chains.set(key, chain);
    }
    if (!chain.ok) {
      yield { record: skippedRecord(entry, it.router, chain.reason, it.id, extra) };
      continue;
    }
    growChain(chain, it.variant.rounds);
    const used = chain.rounds.slice(0, it.variant.rounds);
    const last = used[used.length - 1]!;
    const best = used[last.best - 1]!;
    const own = lanesOf(best);
    const stop = chain.stop !== undefined && chain.stop.at <= it.variant.rounds ? chain.stop.reason : "cap";
    const sum = (list: readonly number[]): number => list.slice(0, used.length).reduce((s, n) => s + n, 0);
    const more = {
      "iter.rounds": used.length,
      "iter.best": last.best,
      "iter.stop": ITER_STOPS.indexOf(stop),
      "iter.widened": sum(chain.widened),
      "iter.narrowed": sum(chain.narrowed),
      "lanes.short.base": shortSides(chain.first, laneOpts),
      "lanes.short": shortSides(own.lanes, laneOpts),
      "lanes.max.base": maxLanes(chain.first),
      "lanes.max": maxLanes(own.lanes),
      "lanes.margin": marginGrowth(input.boxes, best.boxes),
      "time.lanes.ms": last.totals.laneMs + (best === last ? own.ms : 0),
    };
    yield {
      record: recordOf(entry, it.router, best.run, best.g, best.route, last.totals.packMs, last.totals.totalMs, last.totals.deterministic, it.id, extra, more),
      packed: best.g.packed,
      pack: best.run.output,
      result: best.route.result,
    };
  }

  // The skeleton pairs. The sketch reads the base pack and no route, so a skeleton pair has 2 packs and 1 route.
  for (const pair of options.skeletons ?? []) {
    const entry = packs.find((p) => p.id === pair.pack) ?? PACK_ENTRIES.find((p) => p.id === pair.pack);
    if (entry === undefined) throw new RangeError(`There is no pack entry "${pair.pack}" for the skeleton pair "${pair.id}".`);
    const extra = { skeleton: { base: pairId(pair.pack, pair.router), ...runLane } };
    const skeletonPair = pairId(pair.id, pair.router);
    const tag = options.tags?.get(skeletonPair);
    if (tag !== undefined) {
      yield { record: skippedRecord(entry, pair.router, tag.reason, pair.id, { ...extra, budget: tag.facts }) };
      continue;
    }
    options.onStart?.(skeletonPair, "pack");
    const base = packRuns.get(pair.pack) ?? packOnce(entry, inputFor(entry), cell, seed, now, limitMs, packInput);
    packRuns.set(pair.pack, base);
    if (!base.ok) {
      yield { record: skippedRecord(entry, pair.router, base.reason, pair.id, extra) };
      continue;
    }
    const start = groupOf(base, entry.id);
    let t0 = now();
    const placed = start.graph.nodes.filter((n) => inputIds.has(n.id));
    const side = gap + leastMargin(input.boxes);
    const skeleton = skeletonOf(placed, start.packed.input.edges ?? [], { ...runLane, side, grow: growOf(input.container) });
    let sketchMs = now() - t0;
    const own = inputFor(entry);
    // The score reads `packInput`, so the corridors are not a part of the measures and of the hard rules.
    const around = skeleton.rects.length === 0 ? own : { ...own, obstacles: [...(own.obstacles ?? []), ...corridorObstacles(skeleton)] };
    const run = packOnce(entry, around, cell, seed, now, limitMs, packInput);
    if (!run.ok) {
      yield { record: skippedRecord(entry, pair.router, run.reason, pair.id, extra) };
      continue;
    }
    const g = groupOf(run, pair.id);
    options.onStart?.(skeletonPair, "route");
    const route = routeOf(g, pair.router);
    if (!route.ok) {
      yield { record: skippedRecord(entry, pair.router, route.reason, pair.id, extra), packed: g.packed, pack: run.output };
      continue;
    }
    t0 = now();
    const use = corridorUse(skeleton, route.result.routes, side);
    const lanes = sideLanes(g.graph, route.result.routes, inputIds, runLane);
    sketchMs += now() - t0;
    // The routes of the base pair are only for the measure of its layout. Their time does not count.
    const baseRoutes = plainOf(start, pair.router);
    const more = {
      "skeleton.columns": skeleton.columns,
      "skeleton.rows": skeleton.rows,
      "skeleton.corridors": skeleton.corridors,
      "skeleton.load.max": skeleton.pieces.reduce((n, p) => Math.max(n, p.load), 0),
      "skeleton.use": use,
      ...(baseRoutes.ok ? { "lanes.short.base": shortSides(sideLanes(start.graph, baseRoutes.routes, inputIds, runLane), runLane) } : {}),
      "lanes.short": shortSides(lanes, runLane),
      "lanes.max": maxLanes(lanes),
      "time.lanes.ms": sketchMs,
    };
    const deterministic = joinClaims(base.deterministic, joinClaims(run.deterministic, route.deterministic));
    yield { record: recordOf(entry, pair.router, run, g, route, base.ms + run.ms, base.ms + run.ms + route.ms, deterministic, pair.id, extra, more), packed: g.packed, pack: run.output, result: route.result };
  }

  // The optimizer pairs. The base pack is the start, so an optimizer pair has 1 pack, 1 run of the optimizer and 1 route.
  for (const pair of options.optimized ?? []) {
    const entry = packs.find((p) => p.id === pair.pack) ?? PACK_ENTRIES.find((p) => p.id === pair.pack);
    if (entry === undefined) throw new RangeError(`There is no pack entry "${pair.pack}" for the optimizer pair "${pair.id}".`);
    const extra = { optimize: { base: pairId(pair.pack, pair.router), terms: Object.fromEntries(DEFAULT_ENERGY.map((t) => [t.term.id, t.weight])), moves: LOCAL_MOVES.map((m) => m.id) } };
    const skip = (reason: string, more: Readonly<Record<string, unknown>> = {}): PairRun => ({ record: skippedRecord(entry, pair.router, reason, pair.id, { ...extra, ...more }) });
    const optimizerPair = pairId(pair.id, pair.router);
    const tag = options.tags?.get(optimizerPair);
    if (tag !== undefined) {
      yield skip(tag.reason, { budget: tag.facts });
      continue;
    }
    options.onStart?.(optimizerPair, "pack");
    const base = packRuns.get(pair.pack) ?? packOnce(entry, inputFor(entry), cell, seed, now, limitMs, packInput);
    packRuns.set(pair.pack, base);
    if (!base.ok) {
      yield skip(base.reason);
      continue;
    }
    // Without the optimizer, the record of the pair would be a copy of its base record.
    const missed = optimizerMiss(input);
    if (missed !== undefined) {
      yield skip(`The optimizer does not read this input. ${missed}`);
      continue;
    }
    let done: Optimized | undefined;
    let run: PackRun;
    try {
      run = timedPack(() => (done = optimizePack(input, base.output)).output, packInput, now, limitMs);
    } catch (e) {
      run = { ok: false, reason: `error: ${messageOf(e)}` };
    }
    if (!run.ok || done === undefined) {
      yield skip(run.ok ? "error: the optimizer gave no layout" : run.reason);
      continue;
    }
    const g = groupOf(run, pair.id);
    options.onStart?.(optimizerPair, "route");
    const route = routeOf(g, pair.router);
    if (!route.ok) {
      yield { ...skip(route.reason), packed: g.packed, pack: run.output };
      continue;
    }
    const counts = Object.values(done.moves);
    const more = {
      "optimize.start": done.start.total,
      "optimize.end": done.end.total,
      "optimize.tried": counts.reduce((s, c) => s + c.tried, 0),
      "optimize.taken": counts.reduce((s, c) => s + c.taken, 0),
      "time.optimize.ms": run.ms,
    };
    const deterministic = joinClaims(base.deterministic, joinClaims(run.deterministic, route.deterministic));
    yield { record: recordOf(entry, pair.router, run, g, route, base.ms + run.ms, base.ms + run.ms + route.ms, deterministic, pair.id, extra, more), packed: g.packed, pack: run.output, result: route.result };
  }
}

/**
 * This function packs and routes one input with each pair of a pack entry and a router. It gives one `layout-record/1` for each pair.
 *
 * - The runner packs the input, drops the overflow boxes and their edges, and routes the placed boxes.
 * - Pack entries with the same output share the routes of each router.
 * - A strategy that does not support the cell, an error and a graph above the limit of a router give a record with `skipped`.
 * - The `hard` field holds the breaks of `checkHard` (`pack.*`) and of `checkProperties` (`route.*`).
 * - The measures hold `pack.*`, `route.*`, `joint.*`, the cap counts `route.cap.<cap>`, `route.mixed` and `joint.overflow.edges`.
 * - The measures `time.*` hold the time of the steps after the pack, in milliseconds. `docs/JOINT-BENCH.md` ("The runner") tells each step.
 * - With `lanes`, each lane pair gives one more record. Its pack part is the id of the lane entry, and `docs/JOINT-BENCH.md` ("The lane pairs") tells its passes.
 * - With `skeletons`, each skeleton pair gives one more record (`docs/JOINT-BENCH.md`, "The route-first skeleton").
 * - With `optimized`, each optimizer pair gives one more record (`docs/OPTIMIZER.md`, "The pairs in the bench").
 * - A router entry with options or with an id that is not its router name also writes `routerStrategy` and `routerOptions` in `options`.
 */
export function runInput(input: LayoutInput, cell: Readonly<Record<string, unknown>> | undefined, options: RunOptions = {}): LayoutRecord[] {
  return Array.from(pairRuns(input, cell, options), (r) => r.record);
}

/** This function gives the facts of a router entry for the options of a record. A plain router name gives none, so the records of the benchmark do not change. */
function routerFacts(entry: RouterEntry): Readonly<Record<string, unknown>> {
  if (entry.config !== undefined) return { routerStrategy: entry.router, routerOptions: { config: entry.config } };
  return entry.id === entry.router && Object.keys(entry.options).length === 0 ? {} : { routerStrategy: entry.router, routerOptions: entry.options };
}

/** The part of the packed input id of a round of an iteration pair. */
const ITER_PREFIX_ID = "iter";

/**
 * The reasons of the end of the rounds of an iteration pair, in the order of the measure `iter.stop`.
 * `cap`: the pair used all its rounds. `no-gain`: the last round did not beat the best round. `fixed`: the next margins were the same. `failed`: a pack or a route failed.
 */
export const ITER_STOPS: readonly ("cap" | "no-gain" | "fixed" | "failed")[] = Object.freeze(["cap", "no-gain", "fixed", "failed"]);

/** The sums of the times of the rounds of an iteration pair, up to one round. */
interface Totals {
  readonly packMs: number;
  readonly totalMs: number;
  readonly laneMs: number;
  readonly deterministic: boolean | null;
}

/** One round of an iteration pair: the pack, the routes and the record of the scores. */
interface IterRound {
  readonly run: Extract<PackRun, { ok: true }>;
  readonly g: PackGroup;
  readonly route: RouteRun;
  readonly boxes: readonly LayoutBox[];
  /** The record of the round. Its pick values of the headline cell give the best round. */
  readonly score: LayoutRecord;
  /** The number of the best round of the rounds 1 to this round. */
  readonly best: number;
  /** The sums of the times of the base pair and of the rounds 1 to this round. */
  readonly totals: Totals;
  /** The lanes of the routes of this round, after the first count. */
  lanes?: { readonly lanes: Map<string, BoxLanes>; readonly ms: number };
}

/** The chain of rounds of one pack entry and one router. */
interface IterChain {
  readonly ok: true;
  readonly entry: PackEntry;
  readonly router: string;
  /** The lanes of the routes of the base pair. */
  readonly first: ReadonlyMap<string, BoxLanes>;
  readonly rounds: IterRound[];
  /** The count of the sides that each round widened and narrowed. Round 1 counts 0. */
  readonly widened: number[];
  readonly narrowed: number[];
  /** The end of the rounds, and the number of the round that ended them. */
  stop?: { readonly reason: (typeof ITER_STOPS)[number]; readonly at: number; readonly detail?: string };
}

/** The shared facts of one pack output: the packed input, its graph and the routes of each router. Pack entries with the same output share them. */
interface PackGroup {
  readonly packed: PackedInput;
  readonly facts: PlacementFacts;
  readonly graph: Graph;
  readonly check: (result: Result) => PortfolioFacts;
  /** The routes of `routeOnce`, with the measures, by router. */
  readonly routes: Map<string, RouteRun | RouteMiss>;
  /** The plain routes of the passes of a lane pair before its last pass, by router. */
  readonly plain: Map<string, PlainRoute | RouteMiss>;
  /** The routes that the runner freed (`freeRoutes`), by router. */
  readonly freed: Map<string, FreedRoute>;
  readonly placementMs: number;
}

/** The routes of one router without the measures, for a pass of a lane pair before its last pass. */
interface PlainRoute {
  readonly ok: true;
  readonly routes: readonly Result["routes"][number][];
  readonly ms: number;
}

/** This function routes one graph one time with one router, without the measures. */
function plainRoute(name: RouterEntry, graph: Graph, now: () => number): PlainRoute | RouteMiss {
  const router = routerOf(name);
  if (graph.nodes.length > (router.maxNodes ?? Infinity)) return { ok: false, reason: `The graph has ${graph.nodes.length} nodes, above the limit ${router.maxNodes} of the router.` };
  try {
    const t0 = now();
    const result = router.route(graph);
    return { ok: true, routes: result.routes, ms: now() - t0 };
  } catch (e) {
    return { ok: false, reason: `error: ${messageOf(e)}` };
  }
}

/** This function gives the inputs of one shard: each input whose place in the list, modulo `shards`, is `shard`. */
export function shardOf<T>(items: readonly T[], shard: number, shards: number): T[] {
  if (!(Number.isInteger(shards) && shards >= 1 && Number.isInteger(shard) && shard >= 0 && shard < shards)) throw new RangeError(`The shard is an integer from 0 to ${shards - 1}, not ${shard}.`);
  return items.filter((_, i) => i % shards === shard);
}
