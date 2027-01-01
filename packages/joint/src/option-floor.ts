// The floor per option of a walk sample (roadmap item L122, part 3). A stage compares its options, so each option needs a count of configs.
// The functions are pure. `sampleConfigs` of `sweep.ts` uses `stratumTarget` for the stratum of a sample.
import { canonicalConfig, type OptionRef, type StrategyConfig, type StrategySpace } from "@mark1russell7/layout-contract";
import { optionFloor } from "@mark1russell7/rigor-statistics";
import { JOINT_SPACE } from "./space.ts";

/**
 * `FLOOR_SIGMA` is the standard deviation of one config value about the additive fit of its options.
 * The read of 2026-12-25 gave it, on the 1,159 configs of the 21 nights of the epoch `packing-0.20.0_highways-0.20.0`.
 * The read of 2026-11-05 gave 0.0243, on 216 configs. `spreadRead` of `option-spread.ts` gives both.
 */
export const FLOOR_SIGMA = 0.026;

/** `FLOOR_DELTA` is the smallest difference between the means of two options that the floor finds. The same read gave it. The read of 2026-11-05 gave 0.0389. */
export const FLOOR_DELTA = 0.0339;

/** `STRATUM_SHARE` is the share of the picks of a sample that go to the stratum, from the answer of the strategist of 2026-11-05. */
export const STRATUM_SHARE = 0.25;

/** The options of `stageFloors`. Each default is the value of the read of 2026-12-25. */
export interface FloorOptions {
  /** The spread of one config value. The default is `FLOOR_SIGMA`. */
  readonly sigma?: number;
  /** The smallest difference that the floor finds. The default is `FLOOR_DELTA`. */
  readonly delta?: number;
  /** The two-sided level of the family of a stage. The default is 0.05. */
  readonly alpha?: number;
  /** The share of comparisons that find a difference of `delta`. The default is 0.8. */
  readonly power?: number;
}

/**
 * This function gives the floor of each stage: the smallest count of configs for each option of the stage.
 * The family of a stage is its options, so a stage with `k` options has `k` tests in its Bonferroni family.
 * The count comes from `optionFloor` of `rigor-statistics`, by the Student t law.
 *
 * @param space - The strategy space. The default is `JOINT_SPACE`.
 * @param options - The spread, the difference and the targets.
 * @returns The floor of each stage, by the name of the stage.
 */
export function stageFloors(space: StrategySpace = JOINT_SPACE, options: FloorOptions = {}): Record<string, number> {
  const { sigma = FLOOR_SIGMA, delta = FLOOR_DELTA, alpha, power } = options;
  const out: Record<string, number> = {};
  for (const stage of space.stages) {
    out[stage.name] = optionFloor({ sigma, delta, tests: Math.max(1, stage.options.length), ...(alpha === undefined ? {} : { alpha }), ...(power === undefined ? {} : { power }) });
  }
  return out;
}

/** The condition of a row: the options of another stage that a config with the row can have. The value `null` is an optional stage with no option. */
export interface RowCondition {
  readonly stage: string;
  readonly options: readonly (string | null)[];
}

/**
 * This function gives the conditions of one option of a stage, from the constraints of the space.
 * A row compares the options only on the configs that can have them. For example, `levels=depths` of `routeSpace` occurs only behind some routers.
 * Thus a reader sees which configs a row reads. The function reads each pair of stages alone, so it does not find a condition of three stages.
 *
 * @param space - The strategy space.
 * @param stage - The stage of the row.
 * @param option - The option of the row.
 * @returns One condition for each other stage that loses an option, in the order of the space.
 */
export function rowConditions(space: StrategySpace, stage: string, option: string): RowCondition[] {
  const out: RowCondition[] = [];
  /** This function tells if a constraint of `from` removes the pair of `from` and `to`. */
  const removes = (from: OptionRef, to: OptionRef): boolean =>
    (space.constraints ?? []).some((c) => {
      if (c.if.stage !== from.stage || c.if.option !== from.option) return false;
      if ("not" in c.then) return c.then.not.stage === to.stage && c.then.not.option === to.option;
      return c.then.stage === to.stage && c.then.option !== to.option;
    });
  const row: OptionRef = { stage, option };
  for (const other of space.stages) {
    if (other.name === stage) continue;
    const all: (string | null)[] = [...other.options.map((o) => o.id), ...(other.optional === true ? [null] : [])];
    const options = all.filter((id) => !removes(row, { stage: other.name, option: id }) && !removes({ stage: other.name, option: id }, row));
    if (options.length < all.length) out.push({ stage: other.name, options });
  }
  return out;
}

/** This function gives the conditions that each option of a stage has: the stages where no option of the stage permits each other option. */
export function stageConditions(space: StrategySpace, stage: string): RowCondition[] {
  const rows = (space.stages.find((s) => s.name === stage)?.options ?? []).map((o) => new Map(rowConditions(space, stage, o.id).map((c) => [c.stage, c.options] as const)));
  return space.stages.flatMap((other) => {
    if (rows.length === 0 || !rows.every((r) => r.has(other.name))) return [];
    const open = new Set(rows.flatMap((r) => [...r.get(other.name)!]));
    const all = [...other.options.map((o) => o.id), ...(other.optional === true ? [null] : [])];
    return open.size === all.length ? [] : [{ stage: other.name, options: all.filter((id) => open.has(id)) }];
  });
}

/** The largest count of options that the text of a condition names. A longer list gives its count. */
const NAMED_MAX = 4;

/** This function gives the conditions of a stage as text for a table. A stage with no condition gives "none". */
export function conditionText(space: StrategySpace, conditions: readonly RowCondition[]): string {
  const name = (id: string | null): string => (id === null ? "no option" : `\`${id}\``);
  const texts = conditions.map(({ stage, options }) => {
    const own = space.stages.find((s) => s.name === stage)!;
    const count = `${options.length} of its ${own.options.length + (own.optional === true ? 1 : 0)} choices`;
    return `${stage} has ${options.length <= NAMED_MAX ? options.map(name).join(" or ") : count}`;
  });
  return texts.length === 0 ? "none" : texts.join(", ");
}

/** The count of one option of a stage in a set of configs. */
export interface OptionCount {
  readonly stage: string;
  readonly option: string;
  /** The count of the configs with this option. */
  readonly count: number;
  /** The count of each option if the configs that set the stage have each option of the stage equally often. */
  readonly uniform: number;
  /** The floor of the stage. */
  readonly floor: number;
}

/**
 * This function gives the count of each option of each stage, beside the uniform count and the floor of the stage.
 * An option that no config has gets a count of 0. A config with no option for an optional stage does not count for that stage.
 *
 * @param configs - The configs.
 * @param space - The strategy space. The default is `JOINT_SPACE`.
 * @param floors - The floor of each stage. The default is `stageFloors(space)`.
 * @returns One row for each option of each stage, in the order of the space.
 */
export function optionCounts(configs: Iterable<StrategyConfig>, space: StrategySpace = JOINT_SPACE, floors: Readonly<Record<string, number>> = stageFloors(space)): OptionCount[] {
  const counts = new Map<string, number>();
  for (const config of configs) {
    const c = canonicalConfig(space, config);
    for (const stage of space.stages) {
      const option = c.stages[stage.name]?.option;
      if (option !== undefined) counts.set(`${stage.name}=${option}`, (counts.get(`${stage.name}=${option}`) ?? 0) + 1);
    }
  }
  const out: OptionCount[] = [];
  for (const stage of space.stages) {
    const rows = stage.options.map((o) => ({ option: o.id, count: counts.get(`${stage.name}=${o.id}`) ?? 0 }));
    const set = rows.reduce((s, r) => s + r.count, 0);
    for (const r of rows) out.push({ stage: stage.name, option: r.option, count: r.count, uniform: set / stage.options.length, floor: floors[stage.name] ?? 0 });
  }
  return out;
}

/** The next target of the stratum: one option of one stage under its floor. */
export interface StratumTarget {
  readonly stage: string;
  readonly option: string;
}

/**
 * This function gives the next target of the stratum, or `undefined` when no option is under the floor of its stage.
 * The stage nearest to full goes first: the stage with the smallest positive sum of `floor - count` over its options.
 * In that stage, the option with the smallest count is the target. Equal values keep the order of the space.
 *
 * @param space - The strategy space.
 * @param counts - The count of each stratum, with the key `<stage>=<option>` (the keys of `strataCounts`).
 * @param floors - The floor of each stage.
 * @param skip - The keys `<stage>=<option>` that the function does not give, for example options with no config in the pool.
 */
export function stratumTarget(
  space: StrategySpace,
  counts: ReadonlyMap<string, number>,
  floors: Readonly<Record<string, number>>,
  skip: ReadonlySet<string> = new Set(),
): StratumTarget | undefined {
  let best: StratumTarget | undefined;
  let bestGap = Infinity;
  for (const stage of space.stages) {
    const floor = floors[stage.name] ?? 0;
    let gap = 0;
    let low: { option: string; count: number } | undefined;
    for (const o of stage.options) {
      const count = counts.get(`${stage.name}=${o.id}`) ?? 0;
      gap += Math.max(0, floor - count);
      if (count < floor && !skip.has(`${stage.name}=${o.id}`) && (low === undefined || count < low.count)) low = { option: o.id, count };
    }
    if (low !== undefined && gap < bestGap) [best, bestGap] = [{ stage: stage.name, option: low.option }, gap];
  }
  return best;
}

/** The way of one stage to its floor in an epoch, from the configs of the nights so far. */
export interface StageReach {
  readonly stage: string;
  readonly options: number;
  readonly floor: number;
  /** The option with the fewest configs, and its count. */
  readonly low: { readonly option: string; readonly count: number };
  /** The count of the options under the floor. */
  readonly under: number;
  /** The nights until each option is at the floor, at the rate of each option so far. It is `Infinity` when an option has no config. */
  readonly nights: number;
  /**
   * What the stage reads.
   * - `options`: each option is at the floor, or gets there before the expected end of the epoch.
   * - A number `m`: the stage does not get there, so it reads families of `m` options. The configs of a family reach the floor in the epoch at the mean rate of the options.
   * - `none`: two such families do not fit in the stage, so the stage reads nothing in this epoch.
   */
  readonly reads: "options" | "none" | number;
  /** The options that the draw refuses. The other fields do not count them. With no such option, the field is absent. */
  readonly refused?: readonly string[];
}

/**
 * This function gives the way of each stage to its floor (roadmap item L122).
 * An epoch ends when an engine or the space changes, and its configs do not count in the next epoch. So a stage needs its floor inside one epoch.
 *
 * @param rows - The counts of the options, from `optionCounts`.
 * @param nights - The count of the nights of the epoch so far, 1 or more.
 * @param epochNights - The expected count of the nights of an epoch. With `undefined`, the length is not known, and only the count so far tells what a stage reads.
 * @param refused - The options that the draw refuses, as `stage=option` (`refusedOptions` of `pack-accept.ts`). A stage reads only its other options.
 */
export function floorReach(rows: readonly OptionCount[], nights: number, epochNights?: number, refused: ReadonlySet<string> = new Set()): StageReach[] {
  if (!(Number.isInteger(nights) && nights >= 1)) throw new RangeError(`The count of the nights is an integer above 0, not ${nights}.`);
  // An epoch that is longer than the expected length already has at least its nights so far.
  const end = Math.max(nights, epochNights ?? nights);
  const isRefused = (r: OptionCount): boolean => refused.has(`${r.stage}=${r.option}`);
  return [...new Set(rows.map((r) => r.stage))].map((stage) => {
    const own = rows.filter((r) => r.stage === stage && !isRefused(r));
    const out = rows.filter((r) => r.stage === stage && isRefused(r)).map((r) => r.option);
    // A stage with only refused options reads nothing. It keeps its row, so the page names its options.
    if (own.length === 0) return { stage, options: 0, floor: rows.find((r) => r.stage === stage)!.floor, low: { option: out[0]!, count: 0 }, under: 0, nights: Infinity, reads: "none", refused: out };
    const floor = own[0]!.floor;
    const low = own.reduce((a, b) => (b.count < a.count ? b : a));
    // The option with the smallest count needs the most nights, because each option has the same floor.
    const left = low.count >= floor ? 0 : low.count === 0 ? Infinity : Math.ceil(((floor - low.count) * nights) / low.count);
    const uniform = own.reduce((s, r) => s + r.count, 0) / own.length;
    const atEnd = (uniform * end) / nights;
    const family = atEnd === 0 ? Infinity : Math.max(2, Math.ceil(floor / atEnd));
    const reads = nights + left <= end ? "options" : 2 * family <= own.length ? family : "none";
    return { stage, options: own.length, floor, low: { option: low.option, count: low.count }, under: own.filter((r) => r.count < floor).length, nights: left, reads, ...(out.length === 0 ? {} : { refused: out }) };
  });
}

/** This function gives the way of each stage to its floor as Markdown lines, for the page of a night. Each row states the condition of its configs. */
export function floorLines(reach: readonly StageReach[], nights: number, epochNights?: number, space: StrategySpace = JOINT_SPACE): string[] {
  const reads = (r: StageReach): string => (r.reads === "options" ? (r.nights === 0 ? "each option" : "each option, when its count is at the floor") : r.reads === "none" ? "no comparison in this epoch" : `families of ${r.reads} options`);
  const length = epochNights === undefined ? "No earlier epoch gives a length, so the table counts only the nights so far." : `The expected length of an epoch is ${epochNights} nights, the median of the epochs before it.`;
  const refused = reach.flatMap((r) => (r.refused ?? []).map((option) => `\`${r.stage}=${option}\``));
  return [
    `Floor of each option, after ${nights} ${nights === 1 ? "night" : "nights"} of this epoch. ${length} An option under its floor gives no comparison.`,
    "",
    "| Stage | Floor | Options under the floor | Smallest count | Nights to the floor | The stage reads | Condition |",
    "|---|---|---|---|---|---|---|",
    ...reach.map((r) => `| ${r.stage} | ${r.floor} | ${r.under} of ${r.options} | ${r.low.count} (\`${r.low.option}\`) | ${Number.isFinite(r.nights) ? r.nights : "not known, an option has no config"} | ${reads(r)} | ${conditionText(space, stageConditions(space, r.stage))} |`),
    ...(refused.length === 0 ? [] : ["", `The table does not count these options, because no config in a sample of each packs an input of the screen: ${refused.join(", ")}.`]),
  ];
}
