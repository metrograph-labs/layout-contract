// The catalog of the joint pages: the strategy spaces of the two engines, the controls of each option and the inputs.
// This file does not import the engines. `src/engines.ts` makes the catalog at build time, and the pages read it as data.
import type { IterEntry, LaneEntry, OptimizeEntry } from "@layout-contract/joint/browser";
import { canonicalConfig, configId, type MeasureSurvey, type ParamValue, type SpaceParam, type StageChoice, type StageOption, type StrategyConfig, type StrategySpace } from "@mark1russell7/layout-contract";
import { esc } from "./ui.ts";

/** The value of an `enum` param that tells "do not set this option": the engine uses its own default. */
export const OMIT = "(default)";

/** The suffix of a mode param. The mode param `<key>.mode` tells if the option `<key>` gets the number of the param `<key>`, or a special value. */
export const MODE = ".mode";

/** The value of a mode param that gives the number of the param `<key>` to the option. */
export const VALUE = "value";

/** The member of a meta option when the options name no member. Each meta strategy of `packing` with a default member has this one. */
export const DEFAULT_MEMBER = Object.freeze({ strategy: "maxrects", options: Object.freeze({ rule: "bl" }) });

/** The name of the stage of the pack space and of the route space. */
export const PACK_STAGE = "strategy";
export const ROUTE_STAGE = "router";

/** The name of the stage of the space of the joint options (`laneSpace` of the joint package). The joint space names it `lanes.mode`. */
export const LANE_STAGE = "mode";

/**
 * One pair of the bench after the pairs of the product: a lane pair of L13, an iteration pair of L11 or an optimizer pair.
 * The joint space names the lane pairs and the iteration pairs. An optimizer pair has no config, so the playground does not have it.
 */
export interface JointPair {
  /** The pair id, for example `lanes-sides.rows.corners+corners`. */
  readonly pair: string;
  readonly kind: "lanes" | "iter" | "optimize";
  readonly lane?: LaneEntry;
  readonly iter?: IterEntry;
  readonly optimize?: OptimizeEntry;
}

/** One pack entry: an id, a strategy of `packing` and its options. It is the `PackEntry` of the joint runner. */
export interface PackChoice {
  readonly id: string;
  readonly strategy: string;
  readonly options: Readonly<Record<string, unknown>>;
  /** The mode of the pack, for a strategy that needs another mode than the mode of the input. */
  readonly mode?: string;
  /** A config of `packSpace` of `packing`, for an entry of the stage form. The strategy is then `config`, and the worker makes the entry with `configEntry`. */
  readonly config?: StrategyConfig;
}

/** One router entry: an id, a router of `highways` and its options. It is the `RouterEntry` of the joint runner. */
export interface RouterChoice {
  readonly id: string;
  readonly router: string;
  readonly options: Readonly<Record<string, unknown>>;
  /** A config of `routeSpace` of `highways`, for an entry of the stage form. The router is then `config`, and the worker makes the entry with `routeConfigEntry`. */
  readonly config?: StrategyConfig;
}

/**
 * The control of one declared option of one strategy.
 * - `param`: the space has a param for it. A number with a special value also has the mode param `<key>.mode`.
 * - `member`: the option holds the strategy that a meta option wraps. The member form sets it.
 * - `fixed`: the option holds a function, a strategy, a list or an object. The page shows it, and the engine uses its default.
 */
export interface Control {
  readonly engine: "packing" | "highways";
  readonly option: string;
  readonly key: string;
  readonly kind: "param" | "member" | "fixed";
  /** The names of the params of the control in the space. */
  readonly params: readonly string[];
  /** The type of the value of a `fixed` control, for example `function`. */
  readonly type?: string;
  /** One line that tells the option. */
  readonly describe: string;
  /** The values of the names of an `enum` param, when a name is not the value itself. For example, the table `pack` of `select` is an object. */
  readonly values?: Readonly<Record<string, unknown>>;
}

/** One input of the corpus `joint-v2`, or one preset. The worker makes the input again from its spec and its seed. */
export interface InputRow {
  readonly id: string;
  /** The place of the spec in `jointSpecs("joint-v2")`. */
  readonly spec: number;
  readonly seed: number;
  readonly boxes: number;
  readonly edges: number;
  readonly hash: string;
  readonly stress: boolean;
  /** The kind of the input: `grid`, `ui` or `fixed`. */
  readonly array: string;
}

/** One line for each variant of the joint pairs. */
export const VARIANT_TEXT: Readonly<Record<string, string>> = {
  "lanes-max": "one gap for all boxes: the largest lane need of the board",
  "lanes-sides": "a margin for each side of each box, from the lanes of a first route",
  "lanes-sides2": "the same as lanes-sides, with a second pass",
  "lanes-iter1": "pack, route, widen the crowded sides and narrow the empty sides: at most 1 round",
  "lanes-iter2": "the same, at most 2 rounds",
  "lanes-iter3": "the same, at most 3 rounds",
  "lanes-optimize": "the optimizer moves the boxes of the pack for shorter edges with fewer crossings, then the router draws them",
};

/** The option of the form of the joint option that tells "no lane pass". The stage `lanes.mode` is optional, and this option gives no choice. */
export const LANE_NONE = "none";

/** One line for each option of the stage `mode` of the joint options, and for `LANE_NONE`. */
export const LANE_TEXT: Readonly<Record<string, string>> = {
  [LANE_NONE]: "No lane pass: pack once, then route once.",
  max: "Pack again with one gap for all boxes: the largest lane need of the board.",
  sides: "Pack again with a margin for each side of each box, from the lanes of the first route.",
  iter: "Pack, route, then widen the crowded sides and narrow the empty sides, for at most `rounds` rounds.",
};

/** This function gives the space of the form of the joint options: the space of `laneSpace` with the option `LANE_NONE` first. */
export function laneFormSpace(lanes: StrategySpace): StrategySpace {
  return { ...lanes, stages: lanes.stages.map((s) => (s.name === LANE_STAGE ? { ...s, options: [{ id: LANE_NONE, params: [] }, ...s.options] } : s)) };
}

/** The newest published run with a result of a packer. */
export interface PackResult {
  readonly run: string;
  readonly date: string;
  readonly corpus: string;
  readonly versions: Readonly<Record<string, string>>;
  /** The value `true` tells that the run has the engine versions of the newest full run. */
  readonly current: boolean;
}

/** A pack entry that the newest full run skipped on each input. */
export interface PackSkip {
  readonly id: string;
  /** The newest run that has a result of the entry. The field is absent when no published run has one. */
  readonly last?: PackResult;
}

/**
 * The inputs that each special packer needs. The corpus `joint-v2` of the weekly run has no such input, and the array `shapes` of `joint-v3` has them.
 * The shape run takes its packers from this list. A test packs each input with each packer of the pinned engine, and it fails when the list is not the same.
 */
export const PACK_NEEDS: Readonly<Record<string, string>> = {
  "hole-degree": "It packs only circles in a rectangle.",
  "circle-quasi-physical": "It packs only circles in a circle.",
  "circle-threshold": "It packs only circles in a circle.",
  "front-chain": "It packs only circles in a circle.",
  "exact-strip": "It packs only a small strip of boxes with whole sizes and no gap.",
};

/** The catalog of the joint pages. */
export interface JointCatalog {
  /** The measures that the objectives of the compare page read, from the survey of the engines. */
  readonly measures: MeasureSurvey;
  readonly versions: Readonly<Record<string, string>>;
  readonly pack: StrategySpace;
  readonly route: StrategySpace;
  /** `jointSpace(pack, route)` of the joint package: the product of the two spaces and the part `lanes` of the joint options. */
  readonly joint: StrategySpace;
  /** The space of the joint options: the stage `mode` with no lane pass, `max`, `sides` or `iter`. */
  readonly lanes: StrategySpace;
  /** The lane pairs and the iteration pairs of the joint space, then the optimizer pairs, in the order of the benchmark. */
  readonly jointPairs: readonly JointPair[];
  readonly controls: readonly Control[];
  /** One line for each strategy of each engine. */
  readonly about: { readonly packing: Readonly<Record<string, string>>; readonly highways: Readonly<Record<string, string>> };
  /** The pack entries of the joint benchmark (`PACK_ENTRIES`). */
  readonly benchPacks: readonly PackChoice[];
  /** The entries of the cover run, and one entry for each strategy that no joint input can run. */
  readonly extraPacks: readonly PackChoice[];
  /** The closed list of the strategies that no joint input can run, with the reason of each. */
  readonly packExceptions: Readonly<Record<string, { readonly reason: string; readonly removedBy: string }>>;
  /** The strategies that have no bench result until the first cover run ends. This list is empty when `data/joint/` holds a cover run. */
  readonly packWaiting: readonly string[];
  /** The ids of the pack chips of the compare page with no result in the newest run of `data/joint/`. A new run moves this list. */
  readonly packNoResult: readonly string[];
  /** The recorded sizes with no run of `joint-v4` in `data/joint/`. The list is empty when such a run lands. */
  readonly sizesNoResult: readonly string[];
  /** The pack entries that the newest full run skipped on each input, with the last result of each. */
  readonly packSkips: readonly PackSkip[];
  /** The routers of the joint benchmark (`ROUTERS`). */
  readonly routers: readonly string[];
  /** The open routers of the playground (`OPEN_ROUTERS`): the other highway strategies and the member forms of the portfolio. */
  readonly openRouters: readonly string[];
  readonly inputs: readonly InputRow[];
  /** The dimensions of the array `grid` of `joint-v2` without `count`, with the recorded sizes as more values of `sizes`. The page builds an input from one value of each. */
  readonly grid: Readonly<Record<string, readonly string[]>>;
  /** The largest count of boxes of an input of the full compare. */
  readonly compareMaxBoxes: number;
}

/** The option of a stage of a space. */
export function optionOf(space: StrategySpace, stage: string, option: string): StageOption | undefined {
  return space.stages.find((s) => s.name === stage)?.options.find((o) => o.id === option);
}

/**
 * This function gives the options of an engine from the params of one choice. A mode param gives `Infinity` or no option.
 * The value `OMIT` gives no option. The params must be the params of a canonical config, so each param is active.
 */
export function optionsOfParams(params: Readonly<Record<string, ParamValue>>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, v] of Object.entries(params)) {
    if (name.endsWith(MODE)) {
      const key = name.slice(0, -MODE.length);
      if (v === "Infinity") out[key] = Number.POSITIVE_INFINITY;
      else if (v === "-Infinity") out[key] = Number.NEGATIVE_INFINITY;
      continue;
    }
    if (v === OMIT) continue;
    out[name] = v;
  }
  return out;
}

/** This function gives the params of a choice from the options of an engine. It throws a `RangeError` for an option that has no param. */
export function paramsOfOptions(option: StageOption, options: Readonly<Record<string, unknown>>): Record<string, ParamValue> {
  const names = new Set(option.params.map((p) => p.name));
  const out: Record<string, ParamValue> = {};
  for (const [key, v] of Object.entries(options)) {
    if (names.has(key + MODE)) {
      if (typeof v === "number" && !Number.isFinite(v)) out[key + MODE] = v > 0 ? "Infinity" : "-Infinity";
      else {
        out[key + MODE] = VALUE;
        out[key] = v as ParamValue;
      }
      continue;
    }
    if (!names.has(key)) throw new RangeError(`The option ${option.id} has no param for the option "${key}".`);
    out[key] = v as ParamValue;
  }
  return out;
}

/** This function gives the controls of one strategy of `packing` with a name for a value: the names of each option. */
function valueNames(controls: readonly Control[], strategy: string): Map<string, Readonly<Record<string, unknown>>> {
  return new Map(controls.flatMap((c) => (c.engine === "packing" && c.option === strategy && c.values !== undefined ? [[c.key, c.values] as const] : [])));
}

/** This function gives the options of a strategy of `packing` that hold its member. One option holds an entry. Two options hold the id of a strategy and its options. */
function memberKeys(controls: readonly Control[], strategy: string): string[] {
  return controls.filter((c) => c.engine === "packing" && c.option === strategy && c.kind === "member").map((c) => c.key);
}

/** This function gives the pack entry of the member in the options of a strategy, or `undefined` when the options name no member. */
function memberOf(options: Readonly<Record<string, unknown>>, keys: readonly string[]): Omit<PackChoice, "id"> | undefined {
  const [first, second] = keys;
  const value = first === undefined ? undefined : options[first];
  if (value === undefined) return undefined;
  if (typeof value === "string") return { strategy: value, options: (second === undefined ? undefined : (options[second] as Record<string, unknown> | undefined)) ?? {} };
  const entry = value as { readonly strategy: string; readonly options?: Readonly<Record<string, unknown>> };
  return { strategy: entry.strategy, options: entry.options ?? {} };
}

/**
 * This function gives the config of the pack space for a pack entry. A meta option gets the entry of its options as its member, else `DEFAULT_MEMBER`.
 * The controls give the options that hold a member, and the names of the values that are not plain.
 */
export function packConfig(space: StrategySpace, entry: Omit<PackChoice, "id">, controls: readonly Control[]): StrategyConfig {
  const option = optionOf(space, PACK_STAGE, entry.strategy);
  if (option === undefined) throw new RangeError(`The pack space has no strategy "${entry.strategy}".`);
  const keys = memberKeys(controls, entry.strategy);
  const names = valueNames(controls, entry.strategy);
  const plain: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entry.options)) {
    if (keys.includes(key)) continue;
    const name = Object.entries(names.get(key) ?? {}).find(([, v]) => JSON.stringify(v) === JSON.stringify(value))?.[0];
    plain[key] = name ?? value;
  }
  const choice = { option: entry.strategy, params: paramsOfOptions(option, plain) };
  if (option.members === undefined) return { space: space.engine, stages: { [PACK_STAGE]: choice } };
  const member = memberOf(entry.options, keys) ?? DEFAULT_MEMBER;
  return { space: space.engine, stages: { [PACK_STAGE]: { ...choice, members: [packConfig(space, member, controls)] } } };
}

/** This function gives the line that names each strategy with no joint input, with its reason in words and the roadmap item that ends it. */
export function exceptionNote(exceptions: JointCatalog["packExceptions"]): string {
  const rows = Object.entries(exceptions).map(([id, e]) => `<code>${esc(id)}</code>: ${esc(e.reason)} Roadmap item ${esc(e.removedBy)} ends this limit.`);
  return rows.length === 0 ? "" : `<p class="hint">No joint input can run these strategies, so they have no bench result. ${rows.join(" ")}</p>`;
}

/** This function gives the text of the tag of a packer that the newest run skipped. A current result of another corpus gives the name of the corpus. */
export function skipTag(skip: PackSkip): string {
  return skip.last?.current === true ? `result on ${skip.last.corpus}` : "no input in the newest run";
}

/** This function tells why a packer has no result in the newest run, and names the last result. */
export function skipText(skip: PackSkip): string {
  const need = PACK_NEEDS[skip.id] ?? "It does not support an input of this run.";
  if (skip.last === undefined) return `${need} No published run has a result of it.`;
  const engines = Object.entries(skip.last.versions).map(([name, version]) => `${name} ${version}`).join(", ");
  return `${need} Its last result is of ${skip.last.date}, on the corpus ${skip.last.corpus}, with ${engines}.`;
}

/** This function gives the line that tells why some packers have no result in the newest run. The line is text, because a phone does not show the title of a tag. */
export function skipNote(skips: readonly PackSkip[]): string {
  if (skips.length === 0) return "";
  const rows = skips.map((skip) => {
    const link = skip.last === undefined ? "" : ` <a href="https://github.com/metrograph-labs/layout-contract/actions/runs/${esc(skip.last.run)}">Open that run</a>.`;
    return `<li><code>${esc(skip.id)}</code>: ${esc(skipText(skip))}${link}</li>`;
  });
  return `<div class="hint"><p>The newest run has no input for these packers, so it gives them no result:</p><ul>${rows.join("")}</ul></div>`;
}

/** This function gives the config of the route space for a router entry. */
export function routeConfig(space: StrategySpace, entry: Omit<RouterChoice, "id">): StrategyConfig {
  const option = optionOf(space, ROUTE_STAGE, entry.router);
  if (option === undefined) throw new RangeError(`The route space has no router "${entry.router}".`);
  return { space: space.engine, stages: { [ROUTE_STAGE]: { option: entry.router, params: paramsOfOptions(option, entry.options) } } };
}

/** This function gives the strategy and the options of a pack config. It puts the member of a meta option in the options that hold a member. */
export function packOfConfig(space: StrategySpace, config: StrategyConfig, controls: readonly Control[]): Omit<PackChoice, "id"> {
  const c = canonicalConfig(space, config).stages[PACK_STAGE] as StageChoice;
  const options = optionsOfParams(c.params ?? {});
  for (const [key, names] of valueNames(controls, c.option)) if (Object.hasOwn(names, String(options[key]))) options[key] = names[String(options[key])];
  const member = c.members?.[0];
  const [first, second] = memberKeys(controls, c.option);
  if (member === undefined || first === undefined) return { strategy: c.option, options };
  const inner = packOfConfig(space, member, controls);
  const held = second === undefined ? { [first]: { id: namedOf(space, member) ?? inner.strategy, ...inner } } : { [first]: inner.strategy, [second]: inner.options };
  return { strategy: c.option, options: { ...options, ...held } };
}

/** This function gives the router and the options of a route config. */
export function routerOfConfig(space: StrategySpace, config: StrategyConfig): Omit<RouterChoice, "id"> {
  const c = canonicalConfig(space, config).stages[ROUTE_STAGE] as StageChoice;
  return { router: c.option, options: optionsOfParams(c.params ?? {}) };
}

/** This function gives the name of a named config with the same id as the config, or `undefined`. */
export function namedOf(space: StrategySpace, config: StrategyConfig): string | undefined {
  const id = configId(space, config);
  for (const [name, c] of Object.entries(space.named ?? {})) if (configId(space, c) === id) return name;
  return undefined;
}

/**
 * This function gives the pack entry of a config, with its config id.
 * A config that is a named point gets the name as its id. Another config gets `<option>~<first 6 characters of its config id>`.
 */
export function packPart(catalog: Pick<JointCatalog, "pack" | "controls">, config: StrategyConfig): { readonly pack: PackChoice; readonly packId: string } {
  const p = packOfConfig(catalog.pack, config, catalog.controls);
  const packId = configId(catalog.pack, config);
  return { pack: { id: namedOf(catalog.pack, config) ?? `${p.strategy}~${packId.slice(0, 6)}`, ...p }, packId };
}

/** This function gives the router entry of a config, with its config id. The id of the entry has the rule of `packPart`. */
export function routePart(catalog: Pick<JointCatalog, "route">, config: StrategyConfig): { readonly router: RouterChoice; readonly routeId: string } {
  const r = routerOfConfig(catalog.route, config);
  const routeId = configId(catalog.route, config);
  return { router: { id: namedOf(catalog.route, config) ?? `${r.router}~${routeId.slice(0, 6)}`, ...r }, routeId };
}

/** This function gives the pack entry and the router entry of a pair of configs, with their config ids. */
export function pairOfConfigs(
  catalog: Pick<JointCatalog, "pack" | "route" | "controls">,
  pack: StrategyConfig,
  route: StrategyConfig,
): { readonly pack: PackChoice; readonly router: RouterChoice; readonly packId: string; readonly routeId: string } {
  return { ...packPart(catalog, pack), ...routePart(catalog, route) };
}

/** This function tells if a param is a mode param, and gives the name of its option. */
export function modeKey(p: SpaceParam): string | undefined {
  return p.name.endsWith(MODE) ? p.name.slice(0, -MODE.length) : undefined;
}
