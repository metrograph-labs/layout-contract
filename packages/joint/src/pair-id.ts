// The id of a pair of the joint bench, and the one cut of it into the pack entry and the router (`docs/JOINT-BENCH.md`).
// This module has no import, so the pages of the site read it without the engines.

/** The separator of the pack entry and the router in the id of a pair. The id of a router can hold it, and the id of a pack entry cannot. */
export const PAIR_SEPARATOR = "+";

/** The two parts of the id of a pair. */
export interface PairIdParts {
  readonly pack: string;
  readonly router: string;
}

/** This function gives the id of a pair, for example `skyline+corners`. */
export function pairId(pack: string, router: string): string {
  return `${pack}${PAIR_SEPARATOR}${router}`;
}

/**
 * This function gives the two parts of the id of a pair. The cut is at the first separator, because the id of a router can hold one.
 * For example, `rows+corridors+stretch` is the pack entry `rows` and the router `corridors+stretch`. An id with no separator is each of its parts.
 */
export function partsOfPair(pair: string): PairIdParts {
  const at = pair.indexOf(PAIR_SEPARATOR);
  return at < 0 ? { pack: pair, router: pair } : { pack: pair.slice(0, at), router: pair.slice(at + PAIR_SEPARATOR.length) };
}

/** This function throws a `RangeError` when the id of a pack entry has the separator, because `partsOfPair` then gives other parts. */
export function checkPackId(id: string): void {
  if (id.includes(PAIR_SEPARATOR)) throw new RangeError(`The id "${id}" of a pack entry has the pair separator "${PAIR_SEPARATOR}".`);
}
