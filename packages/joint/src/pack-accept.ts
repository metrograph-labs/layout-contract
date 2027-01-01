// The share of the inputs of a night that a config packs (`docs/SWEEP.md`, "The draw reads what a config packs").
// A packer refuses an input by its cell: the size and the shape of the container, the shapes of the items and the obstacles.
// So a pack of the first boxes of an input tells if the config takes the input. A probe can miss a refusal, for example of a packer with a limit on the items. The functions read no file and no clock.
import { enumerateSpace, type LayoutInput, type StrategyConfig, type StrategySpace } from "@mark1russell7/layout-contract";
import { type PackInput, UnsupportedCell } from "@mark1russell7/packing";
import { mean } from "@mark1russell7/rigor-statistics";
import type { OptionCount } from "./option-floor.ts";
import { PACK_ENTRIES, packEntry, packInputOf } from "./runner.ts";
import { configRun } from "./space.ts";
import { drawOf } from "./sweep.ts";

/** The count of the boxes of a probe. Two boxes keep a search short, and one box gives an order nothing to change. */
export const PROBE_BOXES = 2;

/** One probe: a small pack input with the cell of an input of the night. */
export interface PackProbe {
  readonly pack: PackInput;
  readonly seed: number;
}

/** This function gives the probe of each input: its container, its obstacles and its first `PROBE_BOXES` boxes, with no edges. */
export function packProbes(inputs: readonly LayoutInput[]): PackProbe[] {
  return inputs.map((input) => ({ pack: packInputOf({ ...input, boxes: input.boxes.slice(0, PROBE_BOXES), edges: [] }), seed: input.seed ?? 0 }));
}

/**
 * This function gives a function for `accepts` of `sampleConfigs`: the share of the probes that the packer of a config packs, from 0 to 1.
 * Only `UnsupportedCell` is a refusal, as in the runner. Another error counts as a pack, because the night then records the error.
 *
 * @param probes - The probes of the inputs of the night, from `packProbes`.
 * @param space - The space of the configs.
 */
export function acceptedShare(probes: readonly PackProbe[], space: StrategySpace): (config: StrategyConfig) => number {
  if (probes.length === 0) throw new RangeError("The share of the inputs that a config packs needs one probe or more.");
  // Many configs share an entry of the bench, and the router and the lanes do not change the pack.
  const shares = new Map<string, number>();
  return (config) => {
    const run = configRun(config, space);
    const entry = run.packEntry ?? PACK_ENTRIES.find((e) => e.id === run.pack);
    if (entry === undefined) throw new RangeError(`There is no pack entry "${run.pack}".`);
    const known = shares.get(entry.id);
    if (known !== undefined) return known;
    const packs = probes.filter(({ pack, seed }) => {
      try {
        packEntry(entry, pack, seed);
        return true;
      } catch (error) {
        return !(error instanceof UnsupportedCell);
      }
    });
    const share = packs.length / probes.length;
    shares.set(entry.id, share);
    return share;
  };
}

/** The counts of the configs that `refusedOptions` draws for an option. The second draw comes only when the first has no config that packs. When 2% of the configs of an option pack an input, 200 draws miss all of them with a chance below 2%. */
export const REFUSED_DRAWS: readonly number[] = [10, 200];

/**
 * This function gives the options that the draw refuses, as `stage=option`: an option whose drawn configs all have the share 0.
 * A night with an earlier draw can hold configs of a refused option, so the count of an option tells nothing. A config that packs an input tells that its options are not refused.
 * For example, a packer for circles refuses each input of a screen that has only rectangles. An option that the sample cannot fix is not in the result.
 *
 * @param rows - The counts of the options, from `optionCounts`.
 * @param space - The space of the configs.
 * @param accepts - The share of the inputs that a config packs, from `acceptedShare`.
 * @param configs - The configs of the epoch. The default is no config.
 */
export function refusedOptions(rows: readonly OptionCount[], space: StrategySpace, accepts: (config: StrategyConfig) => number, configs: readonly StrategyConfig[] = []): Set<string> {
  const draw = drawOf(space);
  /** This function tells if a sample of `n` configs of an option has configs, and no config that packs an input. */
  const packsNothing = ({ stage, option }: OptionCount, n: number): boolean => {
    let drawn: StrategyConfig[] = [];
    try {
      drawn = enumerateSpace(space, { mode: "sample", n, seed: 1, fixed: { [stage]: option }, draw });
    } catch (error) {
      // The sample refuses a meta option with no meta draw, and a fixed option that the constraints forbid, with a RangeError.
      if (!(error instanceof RangeError)) throw error;
    }
    return drawn.length > 0 && drawn.every((config) => accepts(config) === 0);
  };
  const hasPack = ({ stage, option }: OptionCount): boolean => configs.some((config) => config.stages[stage]?.option === option && accepts(config) > 0);
  return new Set(rows.filter((row) => REFUSED_DRAWS.every((n) => packsNothing(row, n)) && !hasPack(row)).map((r) => `${r.stage}=${r.option}`));
}

/** This function gives the log line of a plan: the count of its new configs, and the mean share of the screen that they pack. */
export function acceptLine(shares: readonly number[]): string {
  if (shares.length === 0) return "The round has no new config.";
  const full = shares.filter((share) => share === 1).length;
  return `The ${shares.length} new configs of the round pack ${Math.round(100 * mean(shares))}% of the inputs of the screen on average, by the probe. ${full} of them pack each input.`;
}
