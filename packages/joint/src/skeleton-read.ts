// The read of the predictions K1 to K9 of the skeleton pairs, and the decision after the run (`docs/JOINT-BENCH.md`, "The route-first skeleton").
// It reads the records of a run of the 14 pairs and has no input or output of its own.
import type { LayoutRecord } from "@mark1russell7/layout-contract";
import { bootstrap, cellValues, HEADLINE, indexRecords, laneRows, scoreOf, type AnalysisInput, type Interval, type LaneRow, type PredictionCheck } from "./analysis.ts";
import { pairId } from "./runner.ts";
import { skeletonEntries } from "./skeleton.ts";

/** The skeleton pair of the claims K3 and K4. */
const SKELETON = "lanes-skeleton.maxrects-cp.corners+corners";
/** The lane pair of the claim K4. */
const LANES = "lanes-sides.maxrects-cp.corners+corners";
/** The base pair of `SKELETON`. */
const BASE = "maxrects-cp+corners";
/** The count of the stress inputs of `joint-v2`, and the least count of broken records of the claim K5. */
const STRESS_INPUTS = 81;
const STRESS_BROKEN = 65;
/** The count of the headline inputs of `joint-v2`. A run with fewer inputs gives no decision. */
const HEADLINE_INPUTS = 222;
/** The count of the bootstrap samples of a gain, and the seed of the draws. They are the defaults of `analyze`, so the numbers agree with the report. */
const RESAMPLES = 1000;
const SEED = 1;

/** The gain of one skeleton pair over its base pair in the headline cell. It is the mean difference of the score, with an interval that samples the specs. */
export interface SkeletonGain {
  readonly pair: string;
  readonly base: string;
  readonly gain: Interval;
}

/** The read of the skeleton pairs of a run. */
export interface SkeletonRead {
  /** The count of the inputs of the headline cell and of the stress cell. */
  readonly inputs: { readonly headline: number; readonly stress: number };
  /** The verdict of each claim, `K1` to `K9`. */
  readonly claims: readonly PredictionCheck[];
  readonly gains: readonly SkeletonGain[];
  /**
   * The decision of the document. `option`: the skeleton becomes an option of the joint space. `out`: the skeleton pairs stay out of the default plan.
   * `no read`: the run has fewer than the 222 headline inputs of `joint-v2`, or the records do not give K7. K7 that holds with no read of K4 is also `no read`.
   */
  readonly decision: "option" | "out" | "no read";
  /** The value is `true` when K8 does not hold: a better sketch comes before a better pack. It is absent when K8 has no value. */
  readonly sketchFirst?: boolean;
}

const f3 = (v: number): string => v.toFixed(3);

/** This function gives a claim over the rows of the skeleton pairs. A row that is not there, or that has no input, makes the claim a missing read. */
function claimOf(id: string, rows: readonly (LaneRow | undefined)[], good: (row: LaneRow) => boolean, text: (row: LaneRow) => string): PredictionCheck {
  const there = rows.filter((row): row is LaneRow => row !== undefined && row.inputs > 0);
  const detail = there.map((row) => `${row.pair}: ${text(row)}`).join(". ");
  if (there.length < rows.length) return { id, held: false, noRead: true, detail: `${rows.length - there.length} of ${rows.length} skeleton pairs have no record.` };
  return { id, held: there.every(good), detail };
}

/**
 * This function gives the read of the claims K1 to K9 and the decision, or `undefined` when the records hold no skeleton pair.
 * A claim whose pairs have no record gets `noRead`, and it is no result. K5 needs each of the 81 stress inputs of `joint-v2`.
 */
export function readSkeletons(records: readonly LayoutRecord[], inputs: readonly AnalysisInput[]): SkeletonRead | undefined {
  const entries = skeletonEntries().map((e) => ({ pair: pairId(e.id, e.router), base: pairId(e.pack, e.router), router: e.router }));
  const ran = new Set(records.map((r) => r.strategy));
  if (!entries.some((e) => ran.has(e.pair))) return undefined;
  const headline = inputs.filter((i) => i.stress !== true);
  const rows = laneRows(records, inputs);
  const at = (scope: LaneRow["scope"], list = entries): (LaneRow | undefined)[] => list.map((e) => rows.find((r) => r.pair === e.pair && r.scope === scope));
  const cell = cellValues(indexRecords(records), headline, HEADLINE.rule, HEADLINE.cap);
  const measured = new Set(records.filter((r) => r.skipped === undefined).map((r) => r.strategy));
  const misses = (pair: string): number => headline.filter((i) => cell.floor.get(i.id)?.has(pair) !== true).length;
  const fewer = (id: string, a: string, b: string): PredictionCheck => {
    const none = [a, b].filter((pair) => !measured.has(pair));
    if (none.length > 0 || headline.length === 0) return { id, held: false, noRead: true, detail: `No record in the headline cell: ${none.join(", ")}.` };
    return { id, held: misses(a) < misses(b), detail: `${a} misses the floor on ${misses(a)} of ${headline.length} inputs, and ${b} misses it on ${misses(b)}.` };
  };
  const gains = entries
    .filter((e) => measured.has(e.pair) && measured.has(e.base))
    .map(({ pair, base }): SkeletonGain => ({
      pair,
      base,
      gain: bootstrap(headline.map((i) => ({ cluster: i.spec, value: scoreOf(cell, i.id, pair) - scoreOf(cell, i.id, base) })), RESAMPLES, SEED),
    }));
  const above = gains.filter((g) => g.gain.lo > 0);
  const all = [...at("headline"), ...at("stress")].filter((row) => row !== undefined);
  const skipped = all.reduce((s, row) => s + row.skipped, 0);
  const corners = at("headline", entries.filter((e) => e.router === "corners"));
  const cornerUse = corners.reduce((s, row) => s + (row?.skeleton?.use ?? 0), 0) / corners.length;
  const use = claimOf("K8", corners, () => cornerUse >= 0.2, (row) => f3(row.skeleton!.use));
  const missing = entries.filter((e) => !ran.has(e.pair)).length;
  const k5 = claimOf("K5", at("stress"), (row) => row.lane.broken >= STRESS_BROKEN, (row) => `${row.lane.broken} of ${row.inputs} broken`);
  const stress = inputs.length - headline.length;
  const claims: PredictionCheck[] = [
    missing > 0
      ? { id: "K1", held: false, noRead: true, detail: `${missing} of ${entries.length} skeleton pairs have no record.` }
      : { id: "K1", held: skipped === 0, detail: `${skipped} skeleton records are skipped while the base pair has a record.` },
    claimOf("K2", at("headline"), (row) => row.lane.fill < row.baseSide.fill, (row) => `${f3(row.lane.fill)} against ${f3(row.baseSide.fill)}`),
    fewer("K3", SKELETON, BASE),
    fewer("K4", LANES, SKELETON),
    stress < STRESS_INPUTS ? { id: "K5", held: false, noRead: true, detail: `The run has ${stress} of the ${STRESS_INPUTS} stress inputs.` } : k5,
    claimOf("K6", at("stress"), (row) => row.lane.breaks < row.baseSide.breaks, (row) => `${row.lane.breaks} breaks against ${row.baseSide.breaks}`),
    above.length === 0 && gains.length < entries.length
      ? { id: "K7", held: false, noRead: true, detail: `${gains.length} of ${entries.length} skeleton pairs have a gain, and no interval is above 0.` }
      : { id: "K7", held: above.length > 0, detail: above.length === 0 ? `No interval of the ${gains.length} pairs is above 0.` : `Above 0: ${above.map((g) => `${g.pair} (${f3(g.gain.mean)})`).join(", ")}.` },
    use.noRead === true ? use : { ...use, detail: `The mean of the ${corners.length} pairs is ${f3(cornerUse)}. ${use.detail}` },
    claimOf("K9", at("headline"), (row) => row.lane.ms < 2.5 * row.baseSide.ms, (row) => `${f3(row.lane.ms / row.baseSide.ms)} times`),
  ];
  const claim = (id: string): PredictionCheck => claims.find((c) => c.id === id)!;
  const [k4, k7, k8] = [claim("K4"), claim("K7"), claim("K8")];
  const decision = headline.length < HEADLINE_INPUTS || k7.noRead === true || (k7.held && k4.noRead === true) ? "no read" : k7.held && !k4.held ? "option" : "out";
  return { inputs: { headline: headline.length, stress }, claims, gains, decision, ...(k8.noRead === true ? {} : { sketchFirst: !k8.held }) };
}

/** The text of each decision. */
const DECISIONS: Readonly<Record<SkeletonRead["decision"], string>> = {
  option: "The skeleton becomes an option of the joint space: K7 holds and K4 does not hold.",
  out: "The skeleton pairs stay out of the default plan.",
  "no read": "The records give no decision. Run the 14 pairs on each input of `joint-v2`.",
};

/** This function gives the Markdown section of a read: the claims with their results, the gains, and the decision. */
export function skeletonMarkdown(read: SkeletonRead): string {
  return [
    "### The predictions of the skeleton pairs",
    "",
    `The headline cell has ${read.inputs.headline} inputs, and the stress cell has ${read.inputs.stress} inputs.`,
    "",
    "| Id | Held | Facts |",
    "|---|---|---|",
    ...read.claims.map((c) => `| ${c.id} | ${c.noRead === true ? "no read" : c.held ? "yes" : "no"} | ${c.detail} |`),
    "",
    "| Skeleton pair | Base pair | Gain | 95% interval |",
    "|---|---|---|---|",
    ...read.gains.map((g) => `| ${g.pair} | ${g.base} | ${f3(g.gain.mean)} | ${f3(g.gain.lo)} to ${f3(g.gain.hi)} |`),
    "",
    `Decision: ${DECISIONS[read.decision]}${read.sketchFirst === true ? " K8 does not hold, so a better sketch comes before a better pack." : ""}`,
    "",
  ].join("\n");
}
