// The record of a pair with the compaction after its route (`docs/JOINT-BENCH.md`, "The compaction after the route").
// It reads the output of a pair of `pairRuns`, so the plan and the records of the bench do not change. This module does not use Node.
import { toLayoutRecord, type LayoutInput, type LayoutRecord, type PackOutput } from "@mark1russell7/layout-contract";
import { benchRun, inputGraph, measureName, routeMeasures, type Result } from "@mark1russell7/highways";
import { checkHard, measure, outputHash as packHash } from "@mark1russell7/packing";
import { COMPACT_LIMIT, COMPACT_ROUNDS, compactLayout, compactMiss, type CompactOptions } from "./compact.ts";
import { jointMeasures, placementFacts } from "./joint-measures.ts";
import { LANE_CLEARANCE, LANE_SEPARATOR, LANE_SPACE } from "./lanes.ts";
import { factMeasures, jointHash, packInputOf, routeFacts, routeHash, type PackedInput, type PairRun } from "./runner.ts";

/** The first part of the pack part of a pair with the compaction: `compact.<pack>+<router>`. */
export const COMPACT_VARIANT = "compact";

/** The options of `compactRun`. */
export interface CompactRunOptions extends CompactOptions {
  /** The clock in milliseconds. The default is `performance.now`. */
  readonly now?: () => number;
}

/** This function gives the id of a pair with the compaction, for example `compact.rows+corners`. */
export function compactId(pair: string): string {
  return `${COMPACT_VARIANT}${LANE_SEPARATOR}${pair}`;
}

/**
 * This function compacts the layout of one pair after its route, and measures the new layout with the measures of the runner.
 *
 * - The record has the id `compact.<pair>`. Its option `compact` holds the base pair and the options of the compaction.
 * - `ms` and `joint.ms` are the time of the pair and the time of the compaction. `time.compact.ms` is the time of the compaction only.
 * - `compact.rounds` is the count of the rounds, and `compact.moved` the count of the boxes that moved.
 * - `compact.width` and `compact.height` are the decrease of the hull of the boxes, in units.
 * - A new layout with more breaks of a hard rule than the layout of the pair is not used. The run then has the layout of the pair, and `compact.refused` is 1.
 * - A pair without a route, and a layout that `compactMiss` refuses, give a skipped record.
 *
 * `input` is the input of the corpus that the pair ran.
 */
export function compactRun(input: LayoutInput, base: PairRun, options: CompactRunOptions = {}): PairRun {
  const now = options.now ?? ((): number => performance.now());
  const facts = {
    stage: "joint" as const,
    step: "joint",
    strategy: compactId(base.record.strategy),
    options: {
      ...base.record.options,
      compact: {
        base: base.record.strategy,
        clearance: options.clearance ?? LANE_CLEARANCE,
        space: options.space ?? LANE_SPACE,
        rounds: options.rounds ?? COMPACT_ROUNDS,
        limit: options.limit ?? COMPACT_LIMIT,
      },
    },
    corpus: base.record.corpus,
    seed: base.record.seed,
    ...(base.record.env === undefined ? {} : { env: base.record.env }),
    ...(base.record.commit === undefined ? {} : { commit: base.record.commit }),
  };
  const skip = (reason: string): PairRun => ({ record: toLayoutRecord(input, { ...facts, measures: {}, hard: {}, deterministic: null, ms: 0, skipped: reason }) });
  const { packed, pack, result } = base;
  if (packed === undefined || pack === undefined || result === undefined) return skip(base.record.skipped ?? "The pair has no routes to compact.");
  const miss = compactMiss(packed.input, result, options);
  if (miss !== undefined) return skip(miss);

  const t0 = now();
  const layout = compactLayout(packed.input, result, options);
  const ms = now() - t0;
  const next = layoutFacts(input, { input: layout.input, dropped: packed.dropped }, movedPack(input, pack, layout.input, layout.saved), layout.result);
  const refused = Object.entries(next.hard).some(([rule, breaks]) => breaks > (base.record.hard[rule] ?? 0));
  const kept = refused ? layoutFacts(input, packed, pack, result) : next;
  const totalMs = base.record.ms + ms;
  const work = {
    "compact.rounds": layout.rounds,
    "compact.moved": refused ? 0 : layout.moved,
    "compact.width": refused ? 0 : layout.saved.w,
    "compact.height": refused ? 0 : layout.saved.h,
    "compact.refused": refused ? 1 : 0,
  };
  const times = Object.fromEntries(Object.entries(base.record.measures).filter(([name]) => name === "pack.ms" || name === "route.ms"));
  const record: LayoutRecord = toLayoutRecord(input, {
    ...facts,
    measures: { ...kept.measures, ...times, ...work, "joint.ms": totalMs, "time.compact.ms": ms },
    hard: kept.hard,
    deterministic: base.record.deterministic,
    ms: totalMs,
    outputHash: kept.hash,
  });
  return { record, packed: kept.packed, pack: kept.pack, result: kept.result };
}

/** This function gives the output of the pack with the new positions of the boxes. A side of a free size decreases by the same length as the hull. */
export function movedPack(input: LayoutInput, pack: PackOutput, moved: LayoutInput, saved: { readonly w: number; readonly h: number }): PackOutput {
  const at = new Map(moved.boxes.map((b) => [b.id, b]));
  const free = (side: number | null | undefined): boolean => side === null || side === undefined || !Number.isFinite(side);
  return {
    ...pack,
    placements: pack.placements.map((p) => ({ ...p, x: at.get(p.id)!.x!, y: at.get(p.id)!.y! })),
    size: {
      w: free(input.container?.w) ? pack.size.w - saved.w : pack.size.w,
      h: free(input.container?.h) ? pack.size.h - saved.h : pack.size.h,
    },
  };
}

/** The measures, the hard counts and the hash of one layout, with the layout. */
export interface LayoutFacts {
  readonly packed: PackedInput;
  readonly pack: PackOutput;
  readonly result: Result;
  readonly measures: Record<string, number>;
  readonly hard: Record<string, number>;
  readonly hash: string;
}

/**
 * This function measures one layout with the measures and the hard rules of the runner. It gives no time of a router, because no router ran.
 * Thus a layout that no pair of the bench made gets the same values as a pair with the same boxes and routes.
 */
export function layoutFacts(input: LayoutInput, packed: PackedInput, pack: PackOutput, result: Result): LayoutFacts {
  const score = packInputOf(input);
  const graph = inputGraph(packed.input as unknown as Parameters<typeof inputGraph>[0]);
  const { row } = benchRun({ name: COMPACT_VARIANT, route: () => result }, packed.input.id, graph, 2);
  const fact = factMeasures(routeFacts(graph)(result));
  const joint = jointMeasures(placementFacts(packed.input.boxes, packed.input.edges ?? []), result.routes, (input.edges?.length ?? 0) - packed.dropped, input.container?.aspect ?? 1);
  const measures: Record<string, number> = {};
  const add = (values: Readonly<Record<string, number>>): void => {
    for (const [name, value] of Object.entries(values)) if (typeof value === "number" && Number.isFinite(value)) measures[name] = value;
  };
  add(measure(score, pack) as unknown as Record<string, number>);
  for (const [key, value] of Object.entries(routeMeasures(graph, result, row))) add({ [measureName(key)]: value });
  add(fact.measures);
  add(joint);
  add({ "joint.overflow.edges": packed.dropped, "joint.routes": result.routes.length });
  const breaks = Object.entries(checkHard(score, pack, undefined, { exactContainer: true })).map(([rule, count]) => [`pack.${rule}`, count]);
  return { packed, pack, result, measures, hard: { ...Object.fromEntries(breaks), "route.violations": row.violations, ...fact.hard }, hash: jointHash(packHash(pack), routeHash(result)) };
}
