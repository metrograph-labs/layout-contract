// This file makes the catalog of the joint pages from the registries of the two engines. The build imports it, so the pages get the catalog as data.
// Each strategy is one option of the space of its engine, because a record names a strategy and its options.
// `packSpace` of `packing` gives the ranges, the values and the members of the options of each packer.
import { COVER_EXCEPTIONS, coverEntries, HIGHWAY_ROUTERS, highwayRouterOf, iterEntries, jointSpace, laneEntries, laneSpace, OPEN_ROUTERS, openRouterOf, PACK_ENTRIES, pairId, PORTFOLIO_ROUTER, ROUTERS } from "@layout-contract/joint/browser";
import {
  checkSpace,
  STRATEGY_SPACE_SCHEMA,
  type SpaceParam,
  type StageOption,
  type StrategyConfig,
  type StrategySpace,
} from "@mark1russell7/layout-contract";
import * as highways from "@mark1russell7/highways";
import * as packing from "@mark1russell7/packing";
import { MODE, OMIT, PACK_STAGE, packConfig, ROUTE_STAGE, routeConfig, VALUE, type Control, type JointCatalog, type JointPair, type PackChoice } from "./catalog.ts";

/** The facts of one option of a strategy, before it becomes params. */
interface OptionSpec {
  readonly key: string;
  /** The schema of the option: the `OptionSchema` of `highways`, or one that the site made from a default. */
  readonly schema: Readonly<Record<string, unknown>>;
  /** The value that the strategy uses when the caller does not set the option. `undefined` tells that the option has no default. */
  readonly value: unknown;
  readonly derived: boolean;
  /** The condition of the option on another option of the strategy. */
  readonly when?: SpaceParam["when"];
  /** The values of the names of an enum option, when a name is not the value itself. */
  readonly values?: Readonly<Record<string, unknown>>;
}

/** A strategy as the catalog sees it: its id, its options and one line about it. */
interface StrategyFacts {
  readonly id: string;
  readonly about: string;
  readonly options: readonly OptionSpec[];
  /** The value `true` tells that the strategy wraps one other strategy: a meta option with one member. */
  readonly wraps?: { readonly keys: readonly string[]; readonly describe: string };
}

/** The types of an option value that no control can set. */
const FIXED_TYPES = new Set(["function", "strategy", "list", "object"]);

/** This function gives each exported list of strings of a module. A string option takes its values from the list that holds its default. */
function stringLists(mod: Readonly<Record<string, unknown>>): (readonly [string, readonly string[]])[] {
  return Object.entries(mod).filter((e): e is [string, string[]] => Array.isArray(e[1]) && e[1].length > 1 && e[1].every((x) => typeof x === "string"));
}

/**
 * This function gives the string lists for the options of one strategy. The lists with a name that starts with the id of the strategy come first.
 * For example, `maxrects` gets `MAXRECTS_RULES` before `GUILLOTINE_CHOICES`. Both lists hold `bssf`, but only the first list holds `bl`.
 */
function listsOf(lists: readonly (readonly [string, readonly string[]])[], strategy: string): (readonly string[])[] {
  const prefix = strategy.toUpperCase().replace(/-/g, "_").replace(/S$/, "");
  const own = lists.filter(([name]) => name.startsWith(prefix));
  return [...own, ...lists.filter((l) => !own.includes(l))].map(([, list]) => list);
}

/**
 * This function gives a schema for an option that has a default and no schema. The site makes it, so the field `derived` is `true`.
 * A whole number gets the range 0 or 1 to 4 times the value. A string gets the exported list that holds it. Another value is fixed.
 */
function schemaOfDefault(value: unknown, lists: readonly (readonly string[])[]): Readonly<Record<string, unknown>> {
  if (typeof value === "boolean") return { type: "boolean", default: value };
  if (typeof value === "number" && Number.isInteger(value)) {
    const max = Math.max(4, 4 * value);
    return value >= 1 && max >= 32 ? { type: "integer", min: 1, max, step: 1, scale: "log", default: value } : { type: "integer", min: 0, max, step: 1, default: value };
  }
  if (typeof value === "number" && Number.isFinite(value)) return { type: "number", min: 0, max: Math.max(1, 4 * value), default: value };
  if (typeof value === "string") return { type: "enum", values: lists.find((l) => l.includes(value)) ?? [value], default: value };
  return { type: typeof value === "function" ? "function" : Array.isArray(value) ? "list" : "object" };
}

/** The places of the options of each strategy in `packSpace`, by strategy and option. The place `null` tells that the space does not hold the option. */
const PACK_PLACES: Readonly<Record<string, Readonly<Record<string, string | null>>>> = packing.PACK_SPACE_OPTIONS;

/** The measures of each name of the option `key` of `portfolio` and `restarts`. The name `levels` is the default. */
const PORTFOLIO_KEYS = { levels: undefined, area: ["pack.area", "pack.overflow.excessArea", "pack.fill"], fill: ["pack.fill"] };

/**
 * The names that `packSpace` gives to a value that is not the name itself, by `<strategy>.<option>`.
 * The value `undefined` tells that the name is the default: the option is then not set. A test compares each name with `configOfStrategy` of `packing`.
 */
const PACK_VALUE_NAMES: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  "shelf.fit": { none: undefined },
  "portfolio.k": { cell: undefined },
  "portfolio.key": PORTFOLIO_KEYS,
  "restarts.key": PORTFOLIO_KEYS,
  "select.table": { k66: undefined, pack: packing.PACK_DEFAULT_TABLE },
  "side-anchors.first": { none: undefined, ...Object.fromEntries(["left", "right", "top", "bottom"].map((side) => [side, { side, at: 0.5 }])) },
};

/** One line about each option of `packing` that has no default. `packing` gives no text for an option. */
const PACK_HELP: Readonly<Record<string, string>> = {
  "shelf.fit": "The fit rule of a shelf. The default is the rule of version 0.2.3.",
  "maxrects.bandHeight": "The largest height of a band in a space that is not plain.",
  "portfolio.k": "The size of the set of the cell. The default uses the set of 3.",
  "portfolio.members": "The members of each input. The default is the set of the cell.",
  "aspect-fit.targetAspect": "The target aspect: the width divided by the height. The default is the aspect of the container.",
  "select.members": "The members that the table picks from: `rows` and `maxrects-bl`.",
  "select.table": "The table of the picks. The table `pack` gives the choice of `pack` without a strategy.",
  "relax.pull": "The share of the move of a box to its linked boxes. The default is no pull.",
  "side-anchors.first": "The side of the container that holds the first item, at its middle. The default holds no item.",
  maxMembers: "The largest count of the members that run.",
  budgetMs: "The time limit in milliseconds. A cut member makes the result not deterministic.",
  budgetWork: "The limit in work units. The result stays deterministic.",
  key: "The measures that rank the outputs after the hard breaks.",
  member: "The strategy that packs each trial.",
};

/** This function gives the param of `packSpace` at a place `<stage>.<option>.<param>`, or `undefined`. */
function paramAt(place: string): SpaceParam | undefined {
  const [stage, option, name] = place.split(".");
  const found = packing.packSpace.stages.find((s) => s.name === stage)?.options.find((o) => o.id === option);
  return (found?.params as readonly SpaceParam[] | undefined)?.find((p) => p.name === name);
}

/** This function gives the largest count of the members of the option of `packSpace` at a place `<stage>.<option>.members`. The value is 0 for each other place. */
function membersAt(place: string | null): number {
  const [stage, option, name] = (place ?? "").split(".");
  if (name !== "members") return 0;
  return packing.packSpace.stages.find((s) => s.name === stage)?.options.find((o) => o.id === option)?.members?.max ?? 0;
}

/** This function gives the options of a strategy of `packing` that hold the one strategy that it wraps, in the order of `PACK_SPACE_OPTIONS`. */
function wrapKeys(strategy: string): string[] {
  return Object.entries(PACK_PLACES[strategy] ?? {}).flatMap(([key, place]) => (membersAt(place) === 1 ? [key] : []));
}

/**
 * This function gives the facts of one option of a strategy from its place in `packSpace`: its range, its values and its condition.
 * An option without a default can also be not set. The result is `undefined` when the space has no param for the option.
 */
function placedOption(strategy: string, key: string, place: string, value: unknown): OptionSpec | undefined {
  const p = paramAt(place);
  if (p === undefined) return undefined;
  const id = `${strategy}.${key}`;
  const describe = PACK_HELP[id] ?? PACK_HELP[key] ?? "";
  // The space has a switch param for some options, for example `limitTime`. A switch that is not an option of the strategy becomes the choice "not set".
  const when = p.when !== undefined && Object.hasOwn(PACK_PLACES[strategy] ?? {}, p.when.param) ? { when: p.when } : {};
  if (p.kind === "bool") return { key, schema: { type: "boolean", default: p.default, describe }, value, derived: false, ...when };
  if (p.kind === "enum") {
    const names = PACK_VALUE_NAMES[id] ?? {};
    const given = (p.values ?? []).filter((v) => !(Object.hasOwn(names, String(v)) && names[String(v)] === undefined));
    const objects = Object.fromEntries(Object.entries(names).filter(([, v]) => v !== undefined));
    const values = value === undefined ? [OMIT, ...given] : given;
    return { key, schema: { type: "enum", values, default: value ?? OMIT, describe }, value, derived: false, ...when, ...(Object.keys(objects).length === 0 ? {} : { values: objects }) };
  }
  const range = { min: p.min, max: p.max, ...(p.step === undefined ? {} : { step: p.step }), ...(p.scale === undefined ? {} : { scale: p.scale }) };
  return { key, schema: { type: p.kind === "int" ? "integer" : "number", ...range, default: p.default, describe }, value, derived: false, ...when };
}

/** This function gives the options of a strategy of `packing`: the options with a default, then the other options of `PACK_SPACE_OPTIONS`. */
function packOptions(strategy: string, defaults: Readonly<Record<string, unknown>>, lists: readonly (readonly string[])[]): OptionSpec[] {
  const places = PACK_PLACES[strategy] ?? {};
  const out: OptionSpec[] = [];
  for (const key of new Set([...Object.keys(defaults), ...Object.keys(places)])) {
    const value = defaults[key];
    const place = places[key];
    if (membersAt(place ?? null) === 1) continue;
    const placed = typeof place === "string" ? placedOption(strategy, key, place, value) : undefined;
    if (placed !== undefined) out.push(placed);
    else if (value !== undefined) out.push({ key, schema: schemaOfDefault(value, lists), value, derived: true });
    else if (membersAt(place ?? null) > 1) out.push({ key, schema: { type: "list", describe: PACK_HELP[`${strategy}.${key}`] ?? "" }, value, derived: false });
    // An option that only another strategy reads has no control here.
    else if (!Object.values(PACK_PLACES).some((o) => typeof o[key] === "string")) out.push({ key, schema: { type: "object", describe: packing.PACK_SPACE_LEFT_OUT[`${strategy}.${key}`] ?? "" }, value, derived: false });
  }
  return out;
}

/**
 * The strategies of `packing` 0.5.0 with the option type `ItemOrder` for `sortOrder`: a sort order or a graph order (roadmap item L47).
 * The strategy `push` takes only a sort order. `packing` exports no list of each item order, so the site joins `SORT_ORDERS` and `GRAPH_ORDERS`.
 */
const ITEM_ORDER_STRATEGIES: ReadonlySet<string> = new Set(["rows", "skyline", "shelf", "maxrects", "guillotine"]);
const ITEM_ORDERS: readonly string[] = [...packing.SORT_ORDERS, ...packing.GRAPH_ORDERS];

/** One line about each strategy of `packing`. A new strategy gets its family. */
const PACK_ABOUT: Readonly<Record<string, string>> = {
  rows: "Puts the boxes in rows, from the top.",
  skyline: "Puts each box on the lowest part of the top line.",
  shelf: "Puts the boxes on shelves of the height of the first box.",
  push: "Pushes boxes away to make room. Only for the mode incremental.",
  maxrects: "Keeps a list of the free rectangles, and fills the best one.",
  portfolio: "Packs with a set of strategies and keeps the best output.",
  "aspect-fit": "Packs at some widths near the target aspect, and keeps the best output.",
  select: "Picks rows or maxrects-bl from the features of the input.",
  "hole-degree": "Packs circles by the maximum hole degree. Only for circle items.",
};

/** This function gives the facts of each strategy of `packing`: the base strategies, then the composites. */
function packFacts(): StrategyFacts[] {
  const all = stringLists(packing as unknown as Record<string, unknown>);
  return packing.allStrategies.map((listing) => packing.strategy(listing.id)).map((s) => {
    const defaults = (s.defaults ?? {}) as Readonly<Record<string, unknown>>;
    const lists = ITEM_ORDER_STRATEGIES.has(s.id) ? [ITEM_ORDERS, ...listsOf(all, s.id)] : listsOf(all, s.id);
    const options = packOptions(s.id, defaults, lists);
    const keys = wrapKeys(s.id);
    const wraps = keys.length === 0 ? {} : { wraps: { keys, describe: PACK_HELP["member"]! } };
    return { id: s.id, about: PACK_ABOUT[s.id] ?? `A strategy of the family ${s.family}.`, options, ...wraps };
  });
}

/** One router strategy of `highways`, as the registry gives it. */
interface RouterStrategy {
  readonly name: string;
  readonly describe?: string;
  readonly defaults?: Readonly<Record<string, unknown>>;
  readonly schema?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
}

/**
 * This function gives the router strategies of the joint benchmark in the order of `ROUTERS`. Each strategy gives its own `schema`.
 * The list has the router strategies of `highways`, the highway strategies of `HIGHWAY_ROUTERS` as routers, and `portfolioStrategy`.
 * Then the list has the open routers of `OPEN_ROUTERS`. Only the playground uses them.
 */
function jointRouterStrategies(): RouterStrategy[] {
  const list = highways.listStrategies(highways.STRATEGIES, "router") as unknown as readonly RouterStrategy[];
  const wave = HIGHWAY_ROUTERS.map((name) => highwayRouterOf(name) as unknown as RouterStrategy);
  const open = OPEN_ROUTERS.map((name) => ({ ...(openRouterOf(name) as unknown as RouterStrategy), name }));
  return [...list, ...wave, { ...(highways.portfolioStrategy as unknown as RouterStrategy), name: PORTFOLIO_ROUTER }, ...open];
}

/** This function gives the keys of the options of a router strategy: the keys of `schema`, then the keys of `defaults` without a declaration. */
function routerKeys(s: RouterStrategy): string[] {
  return [...new Set([...Object.keys(s.schema ?? {}), ...Object.keys(s.defaults ?? {})])];
}

/**
 * This function gives the facts of each router of the joint benchmark, from the declarations of `highways` (SCHEMA-GAPS).
 * The site makes a schema only for an option without a declaration. The portfolio router declares each option except the clock `now`.
 */
function routeFacts(): StrategyFacts[] {
  return jointRouterStrategies().map((s) => {
    const defaults = highways.optionDefaults(s as never) as Readonly<Record<string, unknown>>;
    const schema = s.schema ?? {};
    const options = routerKeys(s).map((key): OptionSpec => {
      const given = schema[key];
      const value = Object.hasOwn(defaults, key) ? defaults[key] : given?.["default"];
      return given === undefined ? { key, schema: schemaOfDefault(value, []), value, derived: true } : { key, schema: given, value, derived: false };
    });
    return { id: s.name, about: s.describe ?? "", options };
  });
}

/** This function gives the step of a number on the grid of a schema: the value of `step`, or none. */
const stepOf = (schema: Readonly<Record<string, unknown>>): number | undefined => (typeof schema["step"] === "number" ? schema["step"] : undefined);

/** This function gives the params of one option, and the kind of its control. */
function paramsOf(o: OptionSpec): { readonly params: SpaceParam[]; readonly kind: Control["kind"]; readonly type?: string } {
  const s = o.schema;
  const type = String(s["type"]);
  if (FIXED_TYPES.has(type)) return { params: [], kind: "fixed", type };
  if (type === "boolean") return { params: [{ name: o.key, kind: "bool", default: typeof o.value === "boolean" ? o.value : Boolean(s["default"]) }], kind: "param" };
  if (type === "enum") {
    const values = (s["values"] as (string | number)[]).map((v) => v);
    const value = o.value ?? s["default"];
    return { params: [{ name: o.key, kind: "enum", values, default: (values.includes(value as string) ? value : values[0]) as string }], kind: "param" };
  }
  // A number with `values` takes only those values, so its control is a list. Without a default, the list also has `OMIT`.
  if (Array.isArray(s["values"])) {
    const value = o.value ?? s["default"];
    const listed = (s["values"] as number[]).filter((v) => typeof v === "number");
    const values: (string | number)[] = value === undefined ? [OMIT, ...listed] : listed;
    return { params: [{ name: o.key, kind: "enum", values, default: (values.includes(value as number) ? value : values[0]) as string }], kind: "param" };
  }
  const min = Number(s["min"]);
  const max = Number(s["max"]);
  const value = o.value ?? s["default"];
  // A default that is not on the grid of the step (`scale-space` has the default √2 and the step 0.1) removes the step. Thus the control keeps the default.
  const grid = stepOf(s);
  const offGrid = grid !== undefined && typeof value === "number" && Number.isFinite(value) && Math.abs((value - min) / grid - Math.round((value - min) / grid)) > 1e-9;
  const step = offGrid ? undefined : grid;
  const special = ((s["special"] as unknown[] | undefined) ?? []).filter((v): v is number => typeof v === "number" && !Number.isFinite(v));
  const fallback = typeof s["default"] === "number" && Number.isFinite(s["default"]) ? s["default"] : Math.min(max, Math.max(min, step === undefined ? min : min + step * Math.round((max - min) / 2 / step)));
  const number: SpaceParam = {
    name: o.key,
    kind: type === "integer" ? "int" : "real",
    min,
    max,
    ...(step === undefined ? {} : { step }),
    ...(s["scale"] === "log" ? { scale: "log" as const } : {}),
    default: typeof value === "number" && Number.isFinite(value) ? value : fallback,
  };
  // A number with a special value or without a default gets a mode param: the number, the special values, or no option.
  const alts = [...special.map((v) => (v > 0 ? "Infinity" : "-Infinity")), ...(o.value === undefined ? [OMIT] : [])];
  if (alts.length === 0) return { params: [number], kind: "param" };
  const mode = typeof value === "number" && !Number.isFinite(value) ? (value > 0 ? "Infinity" : "-Infinity") : o.value === undefined ? OMIT : VALUE;
  return {
    params: [
      { name: o.key + MODE, kind: "enum", values: [VALUE, ...alts], default: mode },
      { ...number, when: { param: o.key + MODE, in: [VALUE] } },
    ],
    kind: "param",
  };
}

/** This function gives a space of one stage from the facts of the strategies, and the control of each option. */
function spaceOf(engine: "packing" | "highways", version: string, stage: string, facts: readonly StrategyFacts[]): { readonly space: StrategySpace; readonly controls: Control[] } {
  const controls: Control[] = [];
  const options: StageOption[] = facts.map((f) => {
    const params: SpaceParam[] = [];
    for (const o of f.options) {
      const p = paramsOf(o);
      // The condition goes on the first param. The number of a mode param is active only when the mode param is active.
      params.push(...p.params.map((x, i) => (i === 0 && o.when !== undefined ? { ...x, when: o.when } : x)));
      const describe = typeof o.schema["describe"] === "string" ? o.schema["describe"] : "";
      controls.push({ engine, option: f.id, key: o.key, kind: p.kind, params: p.params.map((x) => x.name), ...(p.type === undefined ? {} : { type: p.type }), describe, derived: o.derived, ...(o.values === undefined ? {} : { values: o.values }) });
    }
    for (const key of f.wraps?.keys ?? []) controls.push({ engine, option: f.id, key, kind: "member", params: [], describe: f.wraps!.describe, derived: false });
    return f.wraps === undefined ? { id: f.id, params } : { id: f.id, params, members: { min: 1, max: 1, ordered: true } };
  });
  return { space: { schema: STRATEGY_SPACE_SCHEMA, engine, version, stages: [{ name: stage, options }] }, controls };
}

/** This function gives the space that an engine exports under a name, or `undefined`. The site starts a function export with no argument. */
function engineSpace(mod: Readonly<Record<string, unknown>>, name: string): StrategySpace | undefined {
  const v = mod[name];
  const space = typeof v === "function" ? (v as () => unknown)() : v;
  if (typeof space !== "object" || space === null) return undefined;
  return checkSpace(space as StrategySpace).length === 0 ? (space as StrategySpace) : undefined;
}

/**
 * The catalog replaces its pack space with `packSpace` of `packing` when this value is true.
 * The forms read the options of `packSpace`, but not its 5 stages. A record names a strategy and its options.
 */
const USE_PACK_SPACE = false;

/**
 * The catalog replaces its route space with `routeSpace` of `highways` when this value is true.
 * `routeSpace` of `highways` 0.20.0 has no point for 15 of the 164 routers of the page. So a switch removes these routers from the forms.
 */
const USE_ROUTE_SPACE = false;

/** The facts of the catalog that come from the engines, without the inputs. */
export type EngineCatalog = Omit<JointCatalog, "inputs" | "grid" | "compareMaxBoxes" | "packNoResult" | "packSkips">;

/** This function gives the lane pairs of L13 and the iteration pairs of L11, as the joint space names them. */
function jointPairs(): JointPair[] {
  return [...laneEntries().map((lane): JointPair => ({ pair: pairId(lane.id, lane.router), kind: "lanes", lane })), ...iterEntries().map((iter): JointPair => ({ pair: pairId(iter.id, iter.router), kind: "iter", iter }))];
}

/**
 * This function gives the catalog of the joint pages from the registries of `packing` and `highways`.
 * Each pack chip is an entry of the bench, with the id of its records. A strategy that no input can run gets a chip with its own id.
 * The named configs of the pack space are the chips. The named configs of the route space are the routers.
 */
export function engineCatalog(versions: Readonly<Record<string, string>>, coverRun = false): EngineCatalog {
  const pf = packFacts();
  const rf = routeFacts();
  const derivedPack = spaceOf("packing", versions["packing"] ?? "", PACK_STAGE, pf);
  const derivedRoute = spaceOf("highways", versions["highways"] ?? "", ROUTE_STAGE, rf);
  const fromPack = USE_PACK_SPACE ? engineSpace(packing as unknown as Record<string, unknown>, "packSpace") : undefined;
  const fromRoute = USE_ROUTE_SPACE ? engineSpace(highways as unknown as Record<string, unknown>, "routeSpace") : undefined;
  const benchPacks: PackChoice[] = [...PACK_ENTRIES];
  const extraPacks: PackChoice[] = [...coverEntries(), ...pf.filter((f) => COVER_EXCEPTIONS[f.id] !== undefined).map((f) => ({ id: f.id, strategy: f.id, options: {} }))];
  const named = (space: StrategySpace, entries: readonly PackChoice[]): Record<string, StrategyConfig> => Object.fromEntries(entries.map((e) => [e.id, packConfig(space, e, derivedPack.controls)]));
  const basePack = fromPack ?? derivedPack.space;
  const pack: StrategySpace = fromPack ?? { ...basePack, named: named(basePack, [...benchPacks, ...extraPacks]) };
  const baseRoute = fromRoute ?? derivedRoute.space;
  const route: StrategySpace = fromRoute ?? { ...baseRoute, named: Object.fromEntries(ROUTERS.map((r) => [r, routeConfig(baseRoute, { router: r, options: {} })])) };
  return {
    versions,
    pack,
    route,
    joint: jointSpace(pack, route),
    lanes: laneSpace(),
    jointPairs: jointPairs(),
    source: { pack: fromPack === undefined ? "derived" : "engine", route: fromRoute === undefined ? "derived" : "engine" },
    controls: [...derivedPack.controls, ...derivedRoute.controls],
    about: { packing: Object.fromEntries(pf.map((f) => [f.id, f.about])), highways: Object.fromEntries(rf.map((f) => [f.id, f.about])) },
    benchPacks,
    extraPacks,
    packExceptions: COVER_EXCEPTIONS,
    packWaiting: coverRun ? [] : coverEntries().map((e) => e.strategy),
    routers: [...ROUTERS],
    openRouters: [...OPEN_ROUTERS],
  };
}

/**
 * This function gives the strategies of the registry of `highways` that the joint benchmark races.
 * The list has each router strategy, each highway strategy, `portfolioStrategy` with the name `portfolio`, and each member form of the portfolio.
 */
/**
 * This function gives the names of the router and highway entries of the registry of the pinned `highways`: the denominator of the measure `routers-on-compare`.
 * The other families of the registry (group, plugs, levels, curve, room, whole) are parts of a router, so they are not in the list.
 * Since `highways` 0.15.0, `KEYED_STRATEGIES` holds each keyed entry of the registry (L129). In `highways` 0.17.1, it has 90 router and highway names, and `STRATEGIES` holds 75 of them (L163).
 */
export function keyedRouterNames(): string[] {
  const routers = highways.listStrategies(highways.KEYED_STRATEGIES, "router") as unknown as readonly RouterStrategy[];
  const plans = highways.listStrategies(highways.KEYED_STRATEGIES, "highway") as unknown as readonly RouterStrategy[];
  return [...new Set([...routers, ...plans].map((s) => s.name))];
}

function registryRouters(): RouterStrategy[] {
  const routers = highways.listStrategies(highways.KEYED_STRATEGIES, "router") as unknown as readonly RouterStrategy[];
  const plans = highways.listStrategies(highways.KEYED_STRATEGIES, "highway") as unknown as readonly RouterStrategy[];
  const named = new Set([...routers, ...plans].map((s) => s.name));
  const members = Object.keys(highways.MEMBER_FORMS).filter((name) => !named.has(name) && name !== PORTFOLIO_ROUTER);
  const forms = members.map((name) => ({ ...(highways.portfolioMember(name) as unknown as RouterStrategy), name }));
  return [...routers.filter((s) => s.name !== PORTFOLIO_ROUTER), ...plans, { ...(highways.portfolioStrategy as unknown as RouterStrategy), name: PORTFOLIO_ROUTER }, ...forms];
}

/** The ids of the strategies in the registries of the two engines. The completeness test compares the catalog with them. */
export function registryIds(): { readonly packing: string[]; readonly highways: string[] } {
  return { packing: packing.allStrategies.map((s) => s.id), highways: registryRouters().map((s) => s.name) };
}

/** The declared options of each strategy in the registries: the keys of `defaults`, and for `highways` the keys of `schema`. */
export function declaredOptions(): { readonly packing: Record<string, string[]>; readonly highways: Record<string, string[]> } {
  return {
    packing: Object.fromEntries([...packing.strategies, ...packing.composites].map((s) => [s.id, Object.keys(s.defaults ?? {})])),
    highways: Object.fromEntries(registryRouters().map((s) => [s.name, routerKeys(s)])),
  };
}
