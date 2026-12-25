// The cost of the sampled wrappers of `packSpace` (`docs/WRAPPERS.md`). A wrapper is an option of the stage `combine`: it takes one packer or more as its members.
import { canonicalConfig, configId, enumerateSpace, type LayoutInput, type StrategyConfig, type StrategySpace } from "@mark1russell7/layout-contract";
import { packConfig, packSpace } from "@mark1russell7/packing";
import { mean, median, quantile } from "@mark1russell7/rigor-statistics";
import { routedFacts } from "./co-arms.ts";
import { PACK_ENTRIES, packEntry, packInputOf } from "./runner.ts";
import { PACK_LOOPS, WALK_LOOPS, WRAPPER_PACKS, WRAPPER_STAGE, WRAPPER_STEPS } from "./wrapper-factor.ts";

/** The schema of a read of the wrappers. */
export const WRAPPER_SCHEMA = "wrapper-cost/1";

const PACK_SPACE = packSpace as unknown as StrategySpace;

/** This function gives the ids of the wrappers of a space, in the order of the space. */
export function wrapperIds(space: StrategySpace = PACK_SPACE): readonly string[] {
  return (space.stages.find((s) => s.name === WRAPPER_STAGE)?.options ?? []).filter((o) => o.members !== undefined).map((o) => o.id);
}

/** This function gives the wrapper of a config, or `undefined` for a config with no wrapper. */
export function wrapperOf(config: StrategyConfig): string | undefined {
  return config.stages[WRAPPER_STAGE]?.option;
}

/** This function gives `n` different configs of one wrapper. The same seed gives the same configs. A wrapper with fewer configs gives fewer. */
export function sampleWrapper(wrapper: string, n: number, seed: number, space: StrategySpace = PACK_SPACE): StrategyConfig[] {
  if (!wrapperIds(space).includes(wrapper)) throw new RangeError(`The space ${space.engine} has no wrapper "${wrapper}".`);
  const one: StrategySpace = { ...space, named: {}, stages: space.stages.map((s) => (s.name === WRAPPER_STAGE ? { ...s, options: s.options.filter((o) => o.id === wrapper) } : s)) };
  const found = new Map<string, StrategyConfig>();
  // The stage is optional, so a point of the sample can have no wrapper. The draw grows until it has enough points.
  for (let draw = 4 * n; draw <= 64 * n && found.size < n; draw *= 4) {
    found.clear();
    for (const config of enumerateSpace(one, { mode: "sample", n: draw, seed, meta: "sample", draw: "walk" })) {
      if (wrapperOf(config) !== undefined && found.size < n) found.set(configId(space, config), config);
    }
  }
  return [...found.values()];
}

/** This function gives the reason why a config refuses an input, or `undefined` when it packs the input. */
export function wrapperMiss(config: StrategyConfig, input: LayoutInput): string | undefined {
  try {
    packConfig(packInputOf(input), config as never, input.seed ?? 0);
    return undefined;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** This function gives a config with a cap on the packs of its loop. A config with no loop, or with fewer packs, comes back in its canonical form. */
export function capWrapper(config: StrategyConfig, packs: number = WRAPPER_PACKS, space: StrategySpace = PACK_SPACE): StrategyConfig {
  const choice = config.stages[WRAPPER_STAGE];
  const iterations = choice?.params?.["iterations"];
  if (choice == null || !PACK_LOOPS.includes(choice.option) || typeof iterations !== "number" || iterations <= packs) return canonicalConfig(space, config);
  return canonicalConfig(space, { ...config, stages: { ...config.stages, [WRAPPER_STAGE]: { ...choice, params: { ...choice.params, iterations: packs } } } });
}

/**
 * This function gives a config with the limits of the sweep: `capWrapper`, 1024 steps or fewer of `overlap-min`, and no limit of the time.
 * With a limit of the time, the output depends on the computer, so the check "same twice" can fail.
 */
export function limitWrapper(config: StrategyConfig, space: StrategySpace = PACK_SPACE): StrategyConfig {
  const capped = capWrapper(config, WRAPPER_PACKS, space);
  const choice = capped.stages[WRAPPER_STAGE];
  if (choice == null) return capped;
  const { limitTime, budgetMs, iterations, ...params } = choice.params ?? {};
  const steps = choice.option === "overlap-min" && typeof iterations === "number" ? Math.min(iterations, WRAPPER_STEPS) : iterations;
  const kept = { ...params, ...(steps === undefined ? {} : { iterations: steps }), ...(limitTime === undefined ? {} : { limitTime: false }) };
  return canonicalConfig(space, { ...capped, stages: { ...capped.stages, [WRAPPER_STAGE]: { ...choice, params: kept } } });
}

/** The options of `enteringWrappers`. */
export interface EnteringOptions {
  /** The count of the configs of each wrapper. */
  readonly perWrapper: number;
  readonly seed: number;
  /** A small input. A config that refuses it does not enter. */
  readonly probe: LayoutInput;
}

/** This function gives the wrappers that enter a night. They are a sample of each wrapper with the limits of `limitWrapper`. A config that refuses the probe is not in the result. */
export function enteringWrappers(options: EnteringOptions): StrategyConfig[] {
  const out = new Map<string, StrategyConfig>();
  for (const wrapper of wrapperIds()) {
    let left = options.perWrapper;
    for (const drawn of sampleWrapper(wrapper, options.perWrapper * 8, options.seed)) {
      if (left === 0) break;
      const config = limitWrapper(drawn);
      const id = configId(PACK_SPACE, config);
      if (out.has(id) || wrapperMiss(config, options.probe) !== undefined) continue;
      out.set(id, config);
      left -= 1;
    }
  }
  return [...out.values()];
}

/** The cost of one config on one input. */
export interface WrapperRow {
  readonly wrapper: string;
  readonly config: string;
  readonly input: string;
  /** The reason why the config, or its first member alone, refuses the input. Then the row has no packs and no times. */
  readonly refused?: string;
  /** The count of the packs of the member, for a wrapper with a pack loop. */
  readonly packs?: number;
  /** The time of the wrapper, of its first member alone and of one route, in milliseconds. */
  readonly ms?: readonly [number, number, number];
}

/** The options of a read of the wrappers. */
export interface WrapperOptions {
  /** The count of the configs of each wrapper. */
  readonly perWrapper: number;
  readonly seed: number;
  /** A change of each config before its runs, for example `limitWrapper`. Without it, the configs are as the sample gives them. */
  readonly limit?: (config: StrategyConfig) => StrategyConfig;
  /** The count of the runs of each time. The read keeps the smallest time. The default is 3. */
  readonly repeats?: number;
  /** The clock in milliseconds. The default is `performance.now`. */
  readonly now?: () => number;
}

/** This function gives the first good input of each family, and 6 inputs or fewer. A good input has 100 boxes or fewer, an edge and no obstacle. */
export function wrapperInputs(inputs: readonly LayoutInput[]): LayoutInput[] {
  const good = inputs.filter((i) => i.boxes.length <= 100 && (i.edges?.length ?? 0) > 0 && (i.obstacles?.length ?? 0) === 0);
  return [...Map.groupBy(good, (i) => i.id.split(/[/.]/)[1] ?? i.id).values()].map((group) => group[0]!).slice(0, 6);
}

/** This function runs the sample of each wrapper on each input. */
export function wrapperRows(inputs: readonly LayoutInput[], options: WrapperOptions): WrapperRow[] {
  const now = options.now ?? ((): number => performance.now());
  const time = <T>(run: () => T): { readonly ms: number; readonly value: T } => {
    let ms = Infinity;
    let value!: T;
    for (let i = 0; i < (options.repeats ?? 3); i++) {
      const t0 = now();
      value = run();
      ms = Math.min(ms, now() - t0);
    }
    return { ms, value };
  };
  const rows = PACK_ENTRIES.find((e) => e.id === "rows")!;
  const boards = inputs.map((input) => {
    const pack = packInputOf(input);
    const start = packEntry(rows, pack, input.seed ?? 0);
    return { input, pack, route: time(() => routedFacts(input, start, "corners", "rows")).ms };
  });
  return wrapperIds().flatMap((wrapper) =>
    sampleWrapper(wrapper, options.perWrapper, options.seed).flatMap((drawn) => {
      const config = options.limit?.(drawn) ?? drawn;
      const id = configId(PACK_SPACE, config);
      const member = config.stages[WRAPPER_STAGE]!.members![0]!;
      return boards.map(({ input, pack, route }): WrapperRow => {
        // A wrapper can take an input that its member refuses, for example a container of free size. Then there is no time of the member to compare with.
        const refused = wrapperMiss(config, input) ?? wrapperMiss(member, input);
        if (refused !== undefined) return { wrapper, config: id, input: input.id, refused };
        const seed = input.seed ?? 0;
        const whole = time(() => packConfig(pack, config as never, seed));
        const alone = time(() => packConfig(pack, member as never, seed));
        const packs = packsOf(wrapper, whole.value.trace ?? []);
        return { wrapper, config: id, input: input.id, ...(packs === undefined ? {} : { packs }), ms: [whole.ms, alone.ms, route] };
      });
    }),
  );
}

/** This function gives the count of the packs of a wrapper with a pack loop, from the trace of its output. */
function packsOf(wrapper: string, trace: readonly { readonly measures?: Readonly<Record<string, number>> }[]): number | undefined {
  if (!PACK_LOOPS.includes(wrapper)) return undefined;
  const stem = WALK_LOOPS.includes(wrapper) ? "walk" : wrapper;
  for (const name of ["packs", "runs", "iterations"])
    for (const stage of trace) if (stage.measures?.[`${stem}.${name}`] !== undefined) return stage.measures[`${stem}.${name}`];
  return undefined;
}

/** The median, the mean and the largest value of a factor. */
export interface FactorSpread {
  readonly median: number;
  readonly mean: number;
  readonly max: number;
}

/** The cost of one wrapper over its sample. The value of a config is its median over the inputs that it takes. */
export interface WrapperCost {
  readonly wrapper: string;
  readonly configs: number;
  /** The count of the configs that take one input or more. */
  readonly run: number;
  readonly packs?: { readonly median: number; readonly max: number };
  readonly packFactor?: FactorSpread;
  readonly pairFactor?: FactorSpread;
}

/** The read of the wrappers. */
export interface WrapperRead {
  readonly schema: typeof WRAPPER_SCHEMA;
  readonly inputs: number;
  readonly configs: number;
  /** The count of the configs that take no input. */
  readonly refused: number;
  /** The share of the most expensive tenth of the configs in the sum of the pair factors. */
  readonly topTenth: number;
  /** The wrappers with a pack loop: the median count of the packs, and the mean factors. */
  readonly loops: { readonly packs: number; readonly packFactor: number; readonly pairFactor: number };
  /** The pair factor over all configs that take an input. */
  readonly pairFactor: FactorSpread & { readonly q90: number };
  readonly wrappers: readonly WrapperCost[];
}

/** One config of the read, with its medians over the inputs. */
interface ConfigRow {
  readonly wrapper: string;
  readonly packs: number | undefined;
  readonly pack: number;
  readonly pair: number;
}

const round = (x: number): number => Number(x.toPrecision(4));
const spread = (xs: readonly number[]): FactorSpread => ({ median: round(median(xs)), mean: round(mean(xs)), max: round(Math.max(...xs)) });

/** This function gives the read of the rows of the wrappers. */
export function wrapperRead(rows: readonly WrapperRow[]): WrapperRead {
  const groups = [...Map.groupBy(rows, (r) => `${r.wrapper} ${r.config}`).values()];
  const ran = groups.flatMap((group): ConfigRow[] => {
    const times = group.flatMap((r) => (r.ms === undefined ? [] : [r.ms]));
    const packs = group.flatMap((r) => r.packs ?? []);
    if (times.length === 0) return [];
    const factor = (of: (ms: readonly [number, number, number]) => number): number => median(times.map(of));
    return [{ wrapper: group[0]!.wrapper, packs: packs.length === 0 ? undefined : median(packs), pack: factor(([whole, alone]) => whole / alone), pair: factor(([whole, alone, route]) => (whole + route) / (alone + route)) }];
  });
  const loops = ran.filter((c) => PACK_LOOPS.includes(c.wrapper));
  if (loops.length === 0) throw new RangeError("wrapperRead: no wrapper with a pack loop takes an input.");
  const pairs = ran.map((c) => c.pair).sort((a, b) => b - a);
  const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);
  return {
    schema: WRAPPER_SCHEMA,
    inputs: new Set(rows.map((r) => r.input)).size,
    configs: groups.length,
    refused: groups.length - ran.length,
    topTenth: round(sum(pairs.slice(0, Math.ceil(pairs.length / 10))) / sum(pairs)),
    loops: { packs: median(loops.flatMap((c) => c.packs ?? [])), packFactor: round(mean(loops.map((c) => c.pack))), pairFactor: round(mean(loops.map((c) => c.pair))) },
    pairFactor: { ...spread(pairs), q90: round(quantile(pairs, 0.9)) },
    wrappers: [...new Set(rows.map((r) => r.wrapper))].map((wrapper) => {
      const run = ran.filter((c) => c.wrapper === wrapper);
      const packs = run.flatMap((c) => c.packs ?? []);
      return {
        wrapper,
        configs: groups.filter((g) => g[0]!.wrapper === wrapper).length,
        run: run.length,
        ...(packs.length === 0 ? {} : { packs: { median: median(packs), max: Math.max(...packs) } }),
        ...(run.length === 0 ? {} : { packFactor: spread(run.map((c) => c.pack)), pairFactor: spread(run.map((c) => c.pair)) }),
      };
    }),
  };
}
