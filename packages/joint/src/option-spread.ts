// The spread of a config value and the difference that a floor finds, from the configs of one epoch (roadmap item L122).
// `optionFloor` needs both values, and an engine release can change them. Thus each night reads them again. The functions are pure.
import { canonicalConfig, type StrategyConfig, type StrategySpace } from "@mark1russell7/layout-contract";
import { leastSquares, quantile } from "@mark1russell7/rigor-statistics";
import { FLOOR_DELTA, FLOOR_SIGMA, stageFloors } from "./option-floor.ts";
import { JOINT_SPACE, ROUTE_ENGINE, ROUTE_STAGE } from "./space.ts";

/** The stage whose options give the difference of the floors: the stage of the routers in the joint space. */
export const SPREAD_STAGE: string = `${ROUTE_ENGINE}.${ROUTE_STAGE}`;

/** One config with its value: the mean score of the race against the reference. */
export interface ConfigValue {
  readonly config: StrategyConfig;
  readonly value: number;
}

/** The spread and the difference of a set of configs. */
export interface SpreadRead {
  /** The count of the configs. */
  readonly configs: number;
  /** The standard deviation of one config value about the additive fit of its options. */
  readonly sigma: number;
  /** The range between the quarters of the effects of the options, for each stage. */
  readonly ranges: Readonly<Record<string, number>>;
  /** The smallest difference that a floor finds: half of the range of `SPREAD_STAGE`. */
  readonly delta: number;
}

/**
 * This function fits the value of each config as a mean and one effect for each option, with `leastSquares` of `rigor-statistics`.
 * `sigma` is the residual standard deviation of the fit. An optional stage with no option has an effect as an option has it.
 * The read of 2026-11-05 used the same rule, and its 216 configs gave `FLOOR_SIGMA` and `FLOOR_DELTA` of that time.
 *
 * @param values - The configs and their values. A config of the baseline arm is not in the sample, so the caller leaves it out.
 * @param space - The strategy space. The default is `JOINT_SPACE`.
 * @param stage - The stage whose range gives `delta`. The default is `SPREAD_STAGE`.
 * @returns The read, or `undefined` when the configs do not identify each effect, for example on the first night of an epoch.
 */
export function spreadRead(values: Iterable<ConfigValue>, space: StrategySpace = JOINT_SPACE, stage: string = SPREAD_STAGE): SpreadRead | undefined {
  const rows = [...values].map(({ config, value }) => {
    const { stages } = canonicalConfig(space, config);
    return { value, options: space.stages.map((s) => stages[s.name]?.option ?? null) };
  });
  if (rows.length === 0) return undefined;
  // The first option of each stage is the reference of its stage, with the effect 0.
  const options = space.stages.map((_, k) => [...new Set(rows.map((r) => r.options[k]!))]);
  const columns = options.flatMap((ids, k) => ids.slice(1).map((id) => [k, id] as const));
  if (columns.length === 0 || rows.length <= columns.length + 1) return undefined;
  const fit = leastSquares(rows.map((r) => columns.map(([k, id]) => (r.options[k] === id ? 1 : 0))), rows.map((r) => r.value));
  if (!Number.isFinite(fit.residualSd)) return undefined;
  const effects = new Map(columns.map(([k, id], j) => [`${k}=${id}`, fit.coefficients[j + 1]!] as const));
  const ranges = Object.fromEntries(space.stages.map((s, k) => {
    const own = options[k]!.map((id) => effects.get(`${k}=${id}`) ?? 0);
    return [s.name, quantile(own, 0.75) - quantile(own, 0.25)];
  }));
  return { configs: rows.length, sigma: fit.residualSd, ranges, delta: (ranges[stage] ?? 0) / 2 };
}

/** This function gives the read of an epoch as text for the page of a night. The text has the values in use, the new values and the floors of each. */
export function spreadLine(read: SpreadRead | undefined, space: StrategySpace = JOINT_SPACE): string {
  const used = `The floors use the spread ${FLOOR_SIGMA} and the difference ${FLOOR_DELTA}`;
  if (read === undefined || !(read.delta > 0)) return `${used}. The configs of this epoch are too few for a new read.`;
  const floors = (of: Readonly<Record<string, number>>): string => space.stages.map((s) => `${s.name} ${of[s.name]}`).join(", ");
  return `${used}: ${floors(stageFloors(space))}. The ${read.configs} configs of this epoch have the spread ${read.sigma.toFixed(4)} and the difference ${read.delta.toFixed(4)}, which give ${floors(stageFloors(space, read))}.`;
}
