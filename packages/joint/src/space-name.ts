// The name of the space in the name of an epoch. A page reads it with no import of the two engines.

/** The names of the spaces of a sweep: `bench` is `JOINT_SPACE`, and `engines` is `engineJointSpace()`. */
export const SWEEP_SPACES = ["bench", "engines"] as const;

/** The name of a space of a sweep. */
export type SweepSpaceName = (typeof SWEEP_SPACES)[number];

/** The start of each version of the engine space. An epoch with another version has the bench space. */
export const ENGINE_VERSION_PREFIX = "engines-";

/** The part of the name of an epoch before the version of its space. */
export const VERSION_MARK = "_space-";

/** This function gives the name of the space of a state, from the name of its epoch. An epoch with no version of the engine space has the bench space. */
export function spaceNameOf(state: { readonly epoch: string }): SweepSpaceName {
  const at = state.epoch.lastIndexOf(VERSION_MARK);
  return at !== -1 && state.epoch.startsWith(ENGINE_VERSION_PREFIX, at + VERSION_MARK.length) ? "engines" : "bench";
}
