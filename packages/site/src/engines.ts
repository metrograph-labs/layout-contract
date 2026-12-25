// This file makes the catalog of the joint pages from the registries of the two engines. The build imports it, so the pages get the catalog as data.
// Each strategy is one option of the space of its engine, because a record names a strategy and its options.
// The strategy catalogs of `packing` and `highways` give the ranges, the defaults and the text of the options of each packer and each keyed router. `packSpace` gives the members, the conditions and the names of the tables.
import { COVER_EXCEPTIONS, coverEntries, HIGHWAY_ROUTERS, highwayRouterOf, iterEntries, jointSpace, laneEntries, laneSpace, OPEN_ROUTERS, openRouterOf, optimizeEntries, PACK_ENTRIES, pairId, PORTFOLIO_ROUTER, ROUTERS } from "@layout-contract/joint/browser";
import {
  STRATEGY_SPACE_SCHEMA,
  type SpaceParam,
  type StageOption,
  type StrategyConfig,
  type StrategySpace,
} from "@mark1russell7/layout-contract";
import * as highways from "@mark1russell7/highways";
import routeCatalog from "@mark1russell7/highways/strategy-catalog.json" with { type: "json" };
import * as packing from "@mark1russell7/packing";
import { strategyCatalog as packCatalog } from "@mark1russell7/packing/strategy-catalog";
import { MODE, OMIT, PACK_STAGE, packConfig, ROUTE_STAGE, routeConfig, VALUE, type Control, type JointCatalog, type JointPair, type PackChoice } from "./catalog.ts";

/** The declaration of one option in the strategy catalog of `packing`. */
type OptionDeclaration = (typeof packCatalog.strategies)[number]["options"][string];

/** The facts of one option of a strategy, before it becomes params. */
interface OptionSpec {
  readonly key: string;
  /** The declaration of the option, from the engine. */
  readonly schema: Readonly<Record<string, unknown>>;
  /** The value that the strategy uses when the caller does not set the option. `undefined` tells that the option has no default. */
  readonly value: unknown;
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

/** The places of the options of each strategy in `packSpace`, by strategy and option. The place `null` tells that the space does not hold the option. */
const PACK_PLACES: Readonly<Record<string, Readonly<Record<string, string | null>>>> = packing.PACK_SPACE_OPTIONS;

/** The measures of each name of the option `key` of `portfolio` and `restarts`. The name `levels` is the default. */
const PORTFOLIO_KEYS = { levels: undefined, area: ["pack.area", "pack.overflow.excessArea", "pack.fill"], fill: ["pack.fill"] };

/**
 * The names that `packSpace` gives to a value that is not the name itself, by `<strategy>.<option>`.
 * The value `undefined` tells that the name is the default: the option is then not set. A test compares each name with `configOfStrategy` of `packing`.
 */
const PACK_VALUE_NAMES: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  "portfolio.key": PORTFOLIO_KEYS,
  "restarts.key": PORTFOLIO_KEYS,
  "select.table": { k66: undefined, pack: packing.PACK_DEFAULT_TABLE },
  "side-anchors.first": { none: undefined, ...Object.fromEntries(["left", "right", "top", "bottom"].map((side) => [side, { side, at: 0.5 }])) },
};

/** This function gives the param of `packSpace` at a place `<stage>.<option>.<param>`, or `undefined`. */
function paramAt(place: string): SpaceParam | undefined {
  const [stage, option, name] = place.split(".");
  const found = packing.packSpace.stages.find((s) => s.name === stage)?.options.find((o) => o.id === option);
  return (found?.params as readonly SpaceParam[] | undefined)?.find((p) => p.name === name);
}

/**
 * This function gives the options of a strategy of `packing` that hold the one strategy that it wraps, from the declarations of the strategy catalog.
 * An option of the type `strategy` holds an entry, or the id of a strategy with a second option for its options.
 * The declaration covers `compact` too: `packSpace` gives its member a stage of its own, and no `members`.
 */
function wrapKeys(options: Readonly<Record<string, OptionDeclaration>>): string[] {
  return Object.entries(options).flatMap(([key, o]) => (o.type !== "strategy" ? [] : typeof o.optionsKey === "string" ? [key, o.optionsKey] : [key]));
}

/**
 * This function gives the condition of an option of `packing` on another option of the same strategy, from `packSpace`.
 * The space has a switch param for some options, for example `limitTime`. A switch that is not an option of the strategy gives no condition.
 */
function whenOf(strategy: string, param: SpaceParam | undefined): Pick<OptionSpec, "when"> {
  return param?.when !== undefined && Object.hasOwn(PACK_PLACES[strategy] ?? {}, param.when.param) ? { when: param.when } : {};
}

/**
 * This function gives the facts of one option of a strategy of `packing` from its declaration in the strategy catalog. The declaration has its range, its default and its text.
 * An option with a table or a list as its value gets the names that `packSpace` gives to its values. The condition of an option also comes from `packSpace`.
 */
function packOption(strategy: string, key: string, declaration: OptionDeclaration): OptionSpec {
  const place = PACK_PLACES[strategy]?.[key];
  const param = typeof place === "string" ? paramAt(place) : undefined;
  const names = PACK_VALUE_NAMES[`${strategy}.${key}`];
  const when = whenOf(strategy, param);
  if (names === undefined || param === undefined) return { key, schema: declaration as unknown as OptionSpec["schema"], value: declaration.default, ...when };
  const values = (param.values ?? []).filter((v) => names[String(v)] !== undefined);
  const objects = Object.fromEntries(Object.entries(names).filter(([, v]) => v !== undefined));
  return { key, schema: { type: "enum", values, describe: declaration.describe }, value: undefined, ...when, values: objects };
}

/**
 * This function gives the facts of each strategy of `packing` from the strategy catalog of `packing`: its line, its options and their ranges.
 * The member form sets the options that hold the one strategy that a meta strategy wraps.
 */
function packFacts(): StrategyFacts[] {
  return packCatalog.strategies.map((s) => {
    const keys = wrapKeys(s.options);
    const options = Object.entries(s.options).filter(([key]) => !keys.includes(key)).map(([key, declaration]) => packOption(s.id, key, declaration));
    return { id: s.id, about: s.describe, options, ...(keys.length === 0 ? {} : { wraps: { keys, describe: s.options[keys[0]!]?.describe ?? "" } }) };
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

/** One router or highway of the strategy catalog of `highways`. */
interface RouteRecord {
  readonly id: string;
  readonly step: string;
  readonly describe: string;
  readonly options: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
}

/** The routers and the highways of the strategy catalog of `highways`, by name. The other steps of the catalog are parts of a router. */
const ROUTE_RECORDS: ReadonlyMap<string, RouteRecord> = new Map(
  (routeCatalog.strategies as unknown as readonly RouteRecord[]).filter((r) => r.step === "router" || r.step === "highway").map((r) => [r.id, r] as const),
);

/** This function gives a value of a number option. JSON has no infinite number, so the catalog writes it as a text. */
function infinityFromText(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(infinityFromText);
  return value === "Infinity" || value === "-Infinity" ? Number(value) : value;
}

/** This function gives the declaration of an option of the strategy catalog of `highways`, with each infinite number as a number. */
function recordOption(option: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  if (option["type"] !== "number" && option["type"] !== "integer") return option;
  return Object.fromEntries(Object.entries(option).map(([key, value]) => [key, key === "describe" ? value : infinityFromText(value)]));
}

/** This function gives the default of an option. An option whose default is a function gets the first name of its list, because that name is the same rule. */
function recordDefault(option: Readonly<Record<string, unknown>>): unknown {
  const values = option["values"];
  return (option["noDefault"] as { readonly reason?: string } | undefined)?.reason === "function" && Array.isArray(values) ? values[0] : option["default"];
}

/** This function gives the facts of a router from its record in the strategy catalog of `highways`. */
export function recordFacts(record: RouteRecord): StrategyFacts {
  const options = Object.entries(record.options).map(([key, declaration]): OptionSpec => {
    const option = recordOption(declaration);
    return { key, schema: option, value: recordDefault(option) };
  });
  return { id: record.id, about: record.describe, options };
}

/** This function gives the keys of the options of a router strategy: the keys of `schema`, then the keys of `defaults` without a declaration. */
function routerKeys(s: RouterStrategy): string[] {
  return [...new Set([...Object.keys(s.schema ?? {}), ...Object.keys(s.defaults ?? {})])];
}

/**
 * This function gives the facts of each router of the joint benchmark. A keyed router has its facts in the strategy catalog of `highways`.
 * The catalog has no record of the member forms of the portfolio. Their facts come from the router object.
 */
function routeFacts(): StrategyFacts[] {
  const keyed = new Set(keyedRouterNames());
  return jointRouterStrategies().map((s) => {
    const record = keyed.has(s.name) ? ROUTE_RECORDS.get(s.name) : undefined;
    if (record === undefined && keyed.has(s.name)) throw new Error(`The strategy catalog of highways has no record of the router ${s.name}.`);
    return record === undefined ? objectFacts(s) : recordFacts(record);
  });
}

/**
 * This function gives the facts of a router from its object, with the declarations of `highways` (SCHEMA-GAPS).
 * The portfolio router declares each option except the clock `now`, which is a function. Another option without a declaration stops the build.
 */
export function objectFacts(s: RouterStrategy): StrategyFacts {
  const defaults = highways.optionDefaults(s as never) as Readonly<Record<string, unknown>>;
  const schema = s.schema ?? {};
  const options = routerKeys(s).map((key): OptionSpec => {
    const given = schema[key];
    const value = Object.hasOwn(defaults, key) ? defaults[key] : given?.["default"];
    if (given === undefined && typeof value !== "function") throw new Error(`The option ${s.name}.${key} of highways has no declaration.`);
    return { key, schema: given ?? { type: "function" }, value };
  });
  return { id: s.name, about: s.describe ?? "", options };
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
    const listed = s["values"] as (string | number)[];
    const value = o.value ?? s["default"];
    // Without a default, the list starts with `OMIT`, so the engine keeps its own rule.
    const values = value === undefined ? [OMIT, ...listed] : listed;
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
      controls.push({ engine, option: f.id, key: o.key, kind: p.kind, params: p.params.map((x) => x.name), ...(p.type === undefined ? {} : { type: p.type }), describe, ...(o.values === undefined ? {} : { values: o.values }) });
    }
    for (const key of f.wraps?.keys ?? []) controls.push({ engine, option: f.id, key, kind: "member", params: [], describe: f.wraps!.describe });
    return f.wraps === undefined ? { id: f.id, params } : { id: f.id, params, members: { min: 1, max: 1, ordered: true } };
  });
  return { space: { schema: STRATEGY_SPACE_SCHEMA, engine, version, stages: [{ name: stage, options }] }, controls };
}

/** The facts of the catalog that come from the engines, without the inputs. */
export type EngineCatalog = Omit<JointCatalog, "measures" | "inputs" | "grid" | "compareMaxBoxes" | "packNoResult" | "packSkips" | "sizesNoResult">;

/** This function gives the lane pairs of L13 and the iteration pairs of L11, as the joint space names them, then the optimizer pairs. */
function jointPairs(): JointPair[] {
  return [...laneEntries().map((lane): JointPair => ({ pair: pairId(lane.id, lane.router), kind: "lanes", lane })), ...iterEntries().map((iter): JointPair => ({ pair: pairId(iter.id, iter.router), kind: "iter", iter })), ...optimizeEntries().map((optimize): JointPair => ({ pair: pairId(optimize.id, optimize.router), kind: "optimize", optimize }))];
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
  const benchPacks: PackChoice[] = [...PACK_ENTRIES];
  const extraPacks: PackChoice[] = [...coverEntries(), ...pf.filter((f) => COVER_EXCEPTIONS[f.id] !== undefined).map((f) => ({ id: f.id, strategy: f.id, options: {} }))];
  const named = (space: StrategySpace, entries: readonly PackChoice[]): Record<string, StrategyConfig> => Object.fromEntries(entries.map((e) => [e.id, packConfig(space, e, derivedPack.controls)]));
  const basePack = derivedPack.space;
  const pack: StrategySpace = { ...basePack, named: named(basePack, [...benchPacks, ...extraPacks]) };
  const baseRoute = derivedRoute.space;
  const route: StrategySpace = { ...baseRoute, named: Object.fromEntries(ROUTERS.map((r) => [r, routeConfig(baseRoute, { router: r, options: {} })])) };
  return {
    versions,
    pack,
    route,
    joint: jointSpace(pack, route),
    lanes: laneSpace(),
    jointPairs: jointPairs(),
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
 * This function gives the names of the router and highway entries of the registry of the pinned `highways`: the denominator of the measure `routers-on-compare`.
 * The other families of the registry (group, plugs, levels, curve, room, whole) are parts of a router, so they are not in the list.
 * Since `highways` 0.15.0, `KEYED_STRATEGIES` holds each keyed entry of the registry (L129). In `highways` 0.23.2, it has 107 router and highway names (L163).
 */
export function keyedRouterNames(): string[] {
  const routers = highways.listStrategies(highways.KEYED_STRATEGIES, "router") as unknown as readonly RouterStrategy[];
  const plans = highways.listStrategies(highways.KEYED_STRATEGIES, "highway") as unknown as readonly RouterStrategy[];
  return [...new Set([...routers, ...plans].map((s) => s.name))];
}

/**
 * This function gives the strategies of the registry of `highways` that the joint benchmark races.
 * The list has each router strategy, each highway strategy, `portfolioStrategy` with the name `portfolio`, and each member form of the portfolio.
 */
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

/** The options of each strategy: for `packing` the keys of `defaults` and of its catalog, and for `highways` the keys of `defaults` and of `schema`. */
export function declaredOptions(): { readonly packing: Record<string, string[]>; readonly highways: Record<string, string[]> } {
  return {
    packing: Object.fromEntries(packing.allStrategies.map((s) => [s.id, [...new Set([...Object.keys(packing.strategy(s.id).defaults ?? {}), ...Object.keys(packCatalog.strategies.find((c) => c.id === s.id)?.options ?? {})])]])),
    highways: Object.fromEntries(registryRouters().map((s) => [s.name, routerKeys(s)])),
  };
}
