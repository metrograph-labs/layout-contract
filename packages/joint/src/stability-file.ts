// The stability read of an epoch (`docs/SWEEP.md`, "Efficacy maps"): the two joint stability measures of some configs on the change pairs of some inputs.

/** The schema of a stability read. */
export const STABILITY_SCHEMA = "joint-stability/1";

/** The values of one config, in the order of `StabilityRead.inputs`. `null` is a change pair with no value, because one of its two runs has no layout. */
export interface StabilityValues {
  /** The value of `joint.stability.mean`, in the unit `W`. */
  readonly mean: readonly (number | null)[];
  /** The value of `joint.stability.moved`. */
  readonly moved: readonly (number | null)[];
}

/** A stability read. It holds the versions of the engines in the name of its epoch, so a read of an old epoch gives no value. */
export interface StabilityRead {
  readonly schema: typeof STABILITY_SCHEMA;
  readonly epoch: string;
  /** The seed of the removed boxes. */
  readonly seed: number;
  /** The largest count of the boxes of an input of the read. */
  readonly maxBoxes: number;
  readonly inputs: readonly string[];
  readonly configs: Readonly<Record<string, StabilityValues>>;
}

/** This function gives the mean moves of a config of a read by input id. The result is `undefined` for a read of another epoch and for a config with no value. */
export function readsOfEpoch(read: StabilityRead | undefined, epoch: string): (config: string) => ReadonlyMap<string, number> | undefined {
  return (config) => {
    if (read === undefined || read.epoch !== epoch) return undefined;
    const values = new Map(read.configs[config]?.mean.flatMap((v, i) => (v === null ? [] : [[read.inputs[i]!, v] as const])) ?? []);
    return values.size === 0 ? undefined : values;
  };
}
