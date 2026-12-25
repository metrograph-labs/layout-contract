// The name of the epoch of the sweep: the corpus, the versions of the two engines that this package has, and the version of the space.
import { readFileSync } from "node:fs";
import { epochNameOf, SWEEP_SPACE, type SweepSpaceName } from "../src/index.ts";

/** This function gives the version of an engine in the dependencies of this package. */
export function versionOf(name: string): string {
  return (JSON.parse(readFileSync(new URL(`../node_modules/@mark1russell7/${name}/package.json`, import.meta.url), "utf8")) as { readonly version: string }).version;
}

/** This function gives the name of the epoch that the engines of this package make on a corpus, in a space of the sweep. */
export function epochName(corpus: string, space: SweepSpaceName = SWEEP_SPACE): string {
  return epochNameOf(corpus, { packing: versionOf("packing"), highways: versionOf("highways") }, space);
}
