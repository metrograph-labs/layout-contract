// The cover of the bench: each strategy of `packing` and each router of `highways` gets pairs, with far fewer pairs than the full cross product (`docs/JOINT-BENCH.md`, "The cover of the catalogs").
import { KEYED_STRATEGIES, listStrategies } from "@mark1russell7/highways";
import { allStrategies } from "@mark1russell7/packing";
import { BASELINE } from "./analysis.ts";
import { laneEntries } from "./lanes.ts";
import { OPEN_ROUTERS, PACK_ENTRIES, pairId, partsOfPair, ROUTERS, type PackEntry, type RunOptions } from "./runner.ts";
import { optimizeEntries } from "./optimize-pairs.ts";
import { skeletonEntries } from "./skeleton.ts";

/** The routers that each new pack entry meets: the routers of the headline pairs. */
export const COVER_ROUTERS: readonly string[] = Object.freeze(["corners", "portfolio"]);

/** The pack entries that each router outside `ROUTERS` meets: the best plain entry of L11, and the composite baseline. */
export const COVER_PACKS: readonly string[] = Object.freeze(["maxrects-cp", "select"]);

/** The count of the other routers of `ROUTERS` that each new pack entry meets, in turn. */
export const COVER_TURNS = 2;

/** One strategy that no input of the joint corpora can run. */
export interface CoverException {
  readonly reason: string;
  /** The roadmap item that removes the exception. */
  readonly removedBy: string;
}

/**
 * The closed list of the strategies with no entry. A test fails when the list has another strategy, and when this strategy starts to run.
 * The list is empty since L94. The array `shapes` of `joint-v3` has circle items for `hole-degree` and `circle-quasi-physical`, and small strips for `exact-strip`.
 * On `joint-v2`, these 3 strategies skip each input, because the cell of each input is outside their supports.
 */
export const COVER_EXCEPTIONS: Readonly<Record<string, CoverException>> = Object.freeze({});

/**
 * The settings of the strategies that do not run with their defaults. The reason of each skip names the setting.
 * - `aspect-fit` and `compact` need the strategy that they wrap. The entry `compact` has the settings of the bench entry `compact-maxrects-bl` of `packing`.
 * - `push` needs the mode `incremental`, and each input of the joint corpora has the mode `offline`.
 */
const COVER_SETTINGS: Readonly<Record<string, Pick<PackEntry, "options" | "mode">>> = Object.freeze({
  "aspect-fit": { options: { strategy: "maxrects", options: { rule: "bl" } } },
  compact: { options: { strategy: "maxrects", options: { rule: "bl" } } },
  push: { options: {}, mode: "incremental" },
});

/** This function gives the id of each strategy of `packing`, from its one list of all strategies. */
export function packStrategyIds(): string[] {
  return allStrategies.map((s) => s.id);
}

/** This function gives a pack entry for each strategy that has no entry in `PACK_ENTRIES`, without the exceptions. The list follows the registry of `packing`. */
export function coverEntries(): PackEntry[] {
  const used = new Set(PACK_ENTRIES.map((e) => e.strategy));
  return packStrategyIds()
    .filter((id) => !used.has(id) && COVER_EXCEPTIONS[id] === undefined)
    .map((id) => ({ id, strategy: id, options: {}, ...COVER_SETTINGS[id] }));
}

/** This function gives the routers that are not in `ROUTERS`. Only the pairs of `coverPairs` run them. */
export function coverRouters(): string[] {
  return OPEN_ROUTERS.filter((name) => !ROUTERS.includes(name));
}

/**
 * This function gives the pairs of the cover, without a pair of the product of `PACK_ENTRIES` and `ROUTERS`.
 * - Each new pack entry meets `COVER_ROUTERS`, and `COVER_TURNS` other routers of `ROUTERS` in turn. Thus the new entries meet each router when the list is long enough.
 * - Each new router meets `COVER_PACKS`.
 */
export function coverPairs(): string[] {
  const others = ROUTERS.filter((r) => !COVER_ROUTERS.includes(r));
  const out: string[] = [];
  coverEntries().forEach((entry, i) => {
    const turns = Array.from({ length: COVER_TURNS }, (_, t) => others[(i * COVER_TURNS + t) % others.length]!);
    for (const router of [...COVER_ROUTERS, ...turns]) out.push(pairId(entry.id, router));
  });
  for (const router of coverRouters()) for (const pack of COVER_PACKS) out.push(pairId(pack, router));
  return out;
}

/** This function gives the routers of the bench that are router or highway entries of the registry of `highways`. The portfolio and its member forms are not in the registry. */
export function coverKeyedRouters(): string[] {
  const keyed = new Set([...listStrategies(KEYED_STRATEGIES, "router"), ...listStrategies(KEYED_STRATEGIES, "highway")].map((s) => s.name));
  return [...ROUTERS, ...coverRouters()].filter((name) => keyed.has(name));
}

/** This function gives the pairs of the plain cover: the product of the bench, then `coverPairs`. */
function plainPairs(): string[] {
  return [...PACK_ENTRIES.flatMap((entry) => ROUTERS.map((router) => pairId(entry.id, router))), ...coverPairs()];
}

/**
 * This function gives the pairs in the order in which a cover grows. At its end, each strategy of `packing` has a pair with each router of `coverKeyedRouters`.
 * The pairs of the plain cover come first. Then each turn gives each strategy one more router, so each prefix of the list spreads over the two catalogs.
 * A strategy with more than one entry meets a new router with its first entry. A router that one entry of the strategy meets is not new.
 */
export function fullCoverPairs(): string[] {
  const out = plainPairs();
  const entries = [...PACK_ENTRIES, ...coverEntries()];
  const routers = coverKeyedRouters();
  const strategyOf = new Map(entries.map((entry) => [entry.id, entry.strategy]));
  const met = new Set(out.map(partsOfPair).map(({ pack, router }) => pairId(strategyOf.get(pack)!, router)));
  const firsts = entries.filter((entry, i) => entries.findIndex((e) => e.strategy === entry.strategy) === i);
  routers.forEach((_, turn) => {
    firsts.forEach((entry, i) => {
      const router = routers[(turn + i) % routers.length]!;
      if (!met.has(pairId(entry.strategy, router))) out.push(pairId(entry.id, router));
    });
  });
  return out;
}

/**
 * This function gives the options of `pairRuns` for a run with the cover: the product of the bench, then the pairs of the cover.
 * With a size, the run has the first pairs of `fullCoverPairs`. Thus a run with a larger size keeps each pair of the smaller run, and a carry keeps their records.
 *
 * @param size - The count of the pairs. A size below the plain cover stops the run. A size above the full list gives the full list.
 */
export function coverOptions(size?: number): Pick<RunOptions, "packs" | "routers" | "pairs"> {
  const plain = plainPairs();
  if (size !== undefined && (!Number.isInteger(size) || size < plain.length)) throw new RangeError(`The size of the cover is a whole number of ${plain.length} or more, not ${size}.`);
  return { packs: [...PACK_ENTRIES, ...coverEntries()], routers: [...ROUTERS, ...coverRouters()], pairs: size === undefined ? plain : fullCoverPairs().slice(0, size) };
}

/**
 * This function gives the options of `pairRuns` for a run of chosen pairs of `fullCoverPairs`. A new strategy thus does not need a whole cover run.
 * The baseline pair always runs, because the analysis compares each pair with it. An id that is not a pair of the bench stops the run.
 * The list can also have lane pairs, skeleton pairs and optimizer pairs. The base pair of each one also runs, because the analysis compares the two.
 */
export function chosenOptions(ids: readonly string[]): Pick<RunOptions, "packs" | "routers" | "pairs" | "lanes" | "skeletons" | "optimized"> {
  const cover = coverOptions();
  const known = new Set(fullCoverPairs());
  const chosen = new Set(ids);
  const named = <T extends { readonly id: string; readonly router: string }>(entries: readonly T[]): T[] => entries.filter((e) => chosen.has(pairId(e.id, e.router)));
  const lanes = named(laneEntries());
  const skeletons = named(skeletonEntries());
  const optimized = named(optimizeEntries());
  const derived = [...lanes, ...skeletons, ...optimized];
  const joint = new Set(derived.map((e) => pairId(e.id, e.router)));
  const unknown = ids.filter((id) => !known.has(id) && !joint.has(id));
  if (unknown.length > 0) throw new RangeError(`These ids are not pairs of the cover, lane pairs, skeleton pairs or optimizer pairs: ${unknown.join(", ")}.`);
  if (ids.length === 0) throw new RangeError("Name at least one pair of the cover.");
  const bases = derived.map((e) => pairId(e.pack, e.router));
  return {
    ...cover,
    pairs: [...new Set([BASELINE, ...bases, ...ids.filter((id) => !joint.has(id))])],
    ...(lanes.length === 0 ? {} : { lanes }),
    ...(skeletons.length === 0 ? {} : { skeletons }),
    ...(optimized.length === 0 ? {} : { optimized }),
  };
}
