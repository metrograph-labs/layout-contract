// The spaces that a sweep can search, by name (roadmap item L34, `docs/SWEEP.md`, "The switch to the engine spaces").
// The name of an epoch ends with the version of its space. Thus the state of an epoch gives its space, and no command needs a second option.
import type { StrategySpace } from "@mark1russell7/layout-contract";
import { engineJointSpace } from "./engine-space.ts";
import { BENCH_SPACE_VERSION, JOINT_SPACE } from "./space.ts";
import { BASELINE_ARM } from "./sweep.ts";

/** The names of the spaces of a sweep: `bench` is `JOINT_SPACE`, and `engines` is `engineJointSpace()`. */
export const SWEEP_SPACES = ["bench", "engines"] as const;

/** The name of a space of a sweep. */
export type SweepSpaceName = (typeof SWEEP_SPACES)[number];

/** The space of a sweep with no option `--space`. The switch of the nights changes this one value. */
export const SWEEP_SPACE: SweepSpaceName = "engines";

/** The start of each version of the engine space. An epoch with another version has the bench space. */
const ENGINE_VERSION_PREFIX = "engines-";

/**
 * The version of the space of the engines in the name of an epoch. The name also has the versions of the two engines.
 * Thus only a change of the lane options, of the named configs or of the join gives a new version here.
 */
export const ENGINE_SPACE_VERSION: string = `${ENGINE_VERSION_PREFIX}1`;

/** The part of the name of an epoch before the version of its space. */
const VERSION_MARK = "_space-";

let engines: StrategySpace | undefined;

/** This function gives the version of a space of a sweep. */
export function sweepSpaceVersion(name: SweepSpaceName = SWEEP_SPACE): string {
  return name === "engines" ? ENGINE_SPACE_VERSION : BENCH_SPACE_VERSION;
}

/** This function gives a space of a sweep. The space of the engines is made one time, at its first use. */
export function sweepSpace(name: SweepSpaceName = SWEEP_SPACE): StrategySpace {
  return name === "engines" ? (engines ??= engineJointSpace()) : JOINT_SPACE;
}

/** This function reads the name of a space, for example of the option `--space`, or throws a `RangeError`. No name gives `SWEEP_SPACE`. */
export function readSweepSpace(name: string | undefined): SweepSpaceName {
  if (name === undefined) return SWEEP_SPACE;
  const found = SWEEP_SPACES.find((s) => s === name);
  if (found === undefined) throw new RangeError(`The space of a sweep is one of ${SWEEP_SPACES.join(", ")}, not "${name}".`);
  return found;
}

/** This function gives the name of an epoch: the corpus, the versions of the two engines and the version of the space. */
export function epochNameOf(corpus: string, versions: { readonly packing: string; readonly highways: string }, space: SweepSpaceName = SWEEP_SPACE): string {
  return `${corpus}_packing-${versions.packing}_highways-${versions.highways}${VERSION_MARK}${sweepSpaceVersion(space)}`;
}

/** This function gives the name of the space of a state, from the name of its epoch. An epoch with no version of the engine space has the bench space. */
export function spaceNameOf(state: { readonly epoch: string }): SweepSpaceName {
  const at = state.epoch.lastIndexOf(VERSION_MARK);
  return at !== -1 && state.epoch.startsWith(ENGINE_VERSION_PREFIX, at + VERSION_MARK.length) ? "engines" : "bench";
}

/** This function gives the space of a state, from the name of its epoch. */
export function spaceOfState(state: { readonly epoch: string }): StrategySpace {
  return sweepSpace(spaceNameOf(state));
}

/** This function gives the names of the baseline arm that have no config in a space. A space with such a name cannot run a night. */
export function armWithNoPoint(space: StrategySpace): readonly string[] {
  return BASELINE_ARM.filter((name) => space.named?.[name] === undefined);
}

/**
 * This function examines if a space can run a night, and throws a `RangeError` with the cause when it cannot.
 * The baseline arm has two configs of the router `portfolio`. That router has a point in `routeSpace` from `highways` 0.23.2.
 */
export function checkSweepSpace(name: SweepSpaceName): void {
  const none = armWithNoPoint(sweepSpace(name));
  if (none.length > 0) throw new RangeError(`The space "${name}" has no config for ${none.join(", ")} of the baseline arm, so it cannot run a night. The router portfolio has a point from highways 0.23.2.`);
}
