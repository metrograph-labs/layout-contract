// The shard plan of the joint benchmark (`docs/JOINT-BENCH.md`, roadmap items L28 and L29). It gives the inputs to the shards by their planned cost.
import { readFileSync } from "node:fs";

/** The coefficients of the predicted time of one pair on one input, in milliseconds: `base + boxes * boxes * square / 1000 + boxes * edges * cross / 1000`. */
export interface CostFit {
  readonly base: number;
  readonly square: number;
  readonly cross: number;
}

/** The margin of each spec, and the margin of a spec with no measured time. A cost model and a margin set (`margin-sets.ts`) have this form. */
export interface SpecMargins {
  readonly specs: Readonly<Record<string, number>>;
  readonly default: number;
}

/**
 * The cost model of the plan, from the file `data/cost-margins.json`. The script `scripts/fit-cost.ts` writes the file from the shard logs of a full run.
 * - `fit` gives the predicted time of one pair. The fit makes the least sum of the squares of the logs of real / predicted.
 * - `lane` gives the predicted time of one pass of a lane pair (L13), in the same form. A model without `lane` gives a pass no time.
 * - `specs` gives the margin of each spec: the quantile `quantile` of real / predicted over the seeds of the spec.
 * - `default` is the margin of a spec without a measured time: the same quantile over all inputs.
 * - `pairs` and `lanePasses` are the counts of the run of the margins, for each input. `pairRun` is the run of `fit`, when another run gave it.
 */
export interface CostModel {
  readonly corpus: string;
  readonly run: number;
  readonly commit: string;
  readonly pairs: number;
  readonly lanePasses: number;
  readonly pairRun: number;
  readonly quantile: number;
  readonly fit: CostFit;
  readonly lane: CostFit;
  readonly default: number;
  readonly specs: Readonly<Record<string, number>>;
}

/** This function reads the text of a cost model and examines it. A coefficient or a margin that is not a finite number of 0 or more is an error. */
export function parseCostModel(text: string): CostModel {
  const raw = JSON.parse(text) as CostModel;
  const check = (name: string, value: unknown): number => {
    if (!(typeof value === "number" && Number.isFinite(value) && value >= 0)) throw new RangeError(`The value ${name} of the cost model is a finite number of 0 or more, not ${String(value)}.`);
    return value;
  };
  const fitOf = (name: "fit" | "lane"): CostFit => {
    const f = raw[name];
    return Object.freeze({ base: check(`${name}.base`, f?.base), square: check(`${name}.square`, f?.square), cross: check(`${name}.cross`, f?.cross) });
  };
  const fit = fitOf("fit");
  // A model of the time before L13 has no lane term. Then a lane pass has no time.
  const lane = raw.lane === undefined ? Object.freeze({ base: 0, square: 0, cross: 0 }) : fitOf("lane");
  const specs: Record<string, number> = {};
  for (const [spec, margin] of Object.entries(raw.specs ?? {})) specs[spec] = check(`specs.${spec}`, margin);
  return Object.freeze({
    corpus: String(raw.corpus),
    run: check("run", raw.run),
    commit: String(raw.commit),
    pairs: check("pairs", raw.pairs),
    lanePasses: check("lanePasses", raw.lanePasses ?? 0),
    pairRun: check("pairRun", raw.pairRun ?? raw.run),
    quantile: check("quantile", raw.quantile),
    fit,
    lane,
    default: check("default", raw.default),
    specs: Object.freeze(specs),
  });
}

/**
 * The cost model of the plan. The pair fit comes from the wall times of the full run 40743187036 (L32, 130 pairs).
 * The lane term and the margins come from the run 40757153151 (L13, 130 pairs and 18 lane pairs with 24 passes).
 */
export const COST_MODEL: CostModel = parseCostModel(readFileSync(new URL("../data/cost-margins.json", import.meta.url), "utf8"));

/** The coefficients of the predicted time of one pair, from `COST_MODEL`. */
export const COST_FIT: CostFit = COST_MODEL.fit;

/** The coefficients of the predicted time of one pass of a lane pair, from `COST_MODEL`. */
export const LANE_FIT: CostFit = COST_MODEL.lane;

/** This function gives the time of one unit of a fit for an input with `boxes` boxes and `edges` edges, in milliseconds. */
export function fitCost(fit: CostFit, boxes: number, edges: number): number {
  return fit.base + (boxes * boxes * fit.square) / 1000 + (boxes * edges * fit.cross) / 1000;
}

/**
 * This function gives the predicted time of one input in milliseconds. The input has `boxes` boxes, `edges` edges and `pairs` pairs of a pack entry and a router.
 * `passes` is the count of the passes of the lane pairs of the input (`lanePasses`). Each pass has the time of the lane term `LANE_FIT`.
 */
export function inputCost(boxes: number, edges: number, pairs: number, passes = 0): number {
  return pairs * fitCost(COST_FIT, boxes, edges) + passes * fitCost(LANE_FIT, boxes, edges);
}

/** This function gives the margin of a spec: its value in `margins.specs`, or the default margin for a spec without a measured time. The margins of `COST_MODEL` are the default. */
export function costMargin(spec: string, margins: SpecMargins = COST_MODEL): number {
  return Object.hasOwn(margins.specs, spec) ? margins.specs[spec]! : margins.default;
}

/** This function gives the planned time of one input in milliseconds: the predicted time of `inputCost` times the margin of its spec. */
export function plannedCost(spec: string, boxes: number, edges: number, pairs: number, passes = 0, margins: SpecMargins = COST_MODEL): number {
  return inputCost(boxes, edges, pairs, passes) * costMargin(spec, margins);
}

/** One input of the plan. The inputs of one spec differ only in the seed. */
export interface PlanItem {
  readonly id: string;
  readonly spec: string;
  readonly cost: number;
}

/** The plan of the shards: the ids of each shard in the order of the run, and the planned cost of each shard. */
export interface ShardPlan {
  readonly shards: readonly (readonly string[])[];
  readonly loads: readonly number[];
}

/**
 * This function gives the inputs to `count` shards by their planned cost: the longest input first, to the shard with the least load.
 * - The plan is deterministic: equal costs go in the order of the ids, and equal loads go to the lowest shard.
 * - An input does not go to a shard with an input of the same spec, while another shard has none. Thus a lost shard loses one seed of a spec.
 * - In each shard, the inputs run from the least cost to the most cost. Thus a timeout loses the costly inputs, not the inputs after them.
 */
export function planShards(items: readonly PlanItem[], count: number): ShardPlan {
  if (!(Number.isInteger(count) && count >= 1)) throw new RangeError(`The count of the shards is an integer of 1 or more, not ${count}.`);
  const ids = new Set<string>();
  for (const item of items) {
    if (ids.has(item.id)) throw new RangeError(`The input ${item.id} is in the plan two times.`);
    if (!(Number.isFinite(item.cost) && item.cost >= 0)) throw new RangeError(`The cost of ${item.id} is a finite number of 0 or more, not ${item.cost}.`);
    ids.add(item.id);
  }
  const order = [...items].sort((a, b) => b.cost - a.cost || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const shards: PlanItem[][] = Array.from({ length: count }, () => []);
  const loads = new Array<number>(count).fill(0);
  const specs = Array.from({ length: count }, () => new Set<string>());
  for (const item of order) {
    let best = -1;
    let fallback = 0;
    for (let i = 0; i < count; i++) {
      if (loads[i]! < loads[fallback]!) fallback = i;
      if (!specs[i]!.has(item.spec) && (best < 0 || loads[i]! < loads[best]!)) best = i;
    }
    const target = best < 0 ? fallback : best;
    shards[target]!.push(item);
    loads[target]! += item.cost;
    specs[target]!.add(item.spec);
  }
  return { shards: shards.map((list) => list.reverse().map((i) => i.id)), loads };
}
