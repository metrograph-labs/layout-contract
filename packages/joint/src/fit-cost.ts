// The fit of the cost model of the shard plan (`docs/JOINT-BENCH.md`, roadmap items L29 and L35). The rows go in and the model comes out.
// `scripts/fit-cost.mjs` reads the logs and the old model, calls these functions and writes `data/cost-margins.json`.
import { type CostFit, type CostModel } from "./plan.ts";
import { marginsOf } from "./margin-sets.ts";

/** One line of a shard log: `<input id>: <records> records, <skipped> skipped, <wall ms> ms`, with `, <pairs> pairs, <passes> lane passes` for a unit of the sweep. */
export interface LogLine {
  readonly input: string;
  /** The unit of the sweep, for example `#3`. A line of the bench has none. */
  readonly unit?: string;
  readonly records: number;
  readonly skipped: number;
  readonly ms: number;
  /** The pairs and the lane passes of the unit. A line of the bench has none. */
  readonly pairs?: number;
  readonly passes?: number;
}

const LOG_LINE = /(?:^|\s)(\S+?)(#\d+)?: (\d+) records, (\d+) skipped, ([\d.]+) ms(?:, (\d+) pairs, (\d+) lane passes)?\s*$/;

/** This function reads one line of a shard log, also a line with a prefix of the CI. A line of another form gives undefined. */
export function parseLogLine(text: string): LogLine | undefined {
  const found = LOG_LINE.exec(text);
  if (found === null) return undefined;
  const optional = (value: string | undefined): number | undefined => (value === undefined ? undefined : Number(value));
  const pairs = optional(found[6]);
  const passes = optional(found[7]);
  return { input: found[1]!, ...(found[2] === undefined ? {} : { unit: found[2] }), records: Number(found[3]), skipped: Number(found[4]), ms: Number(found[5]), ...(pairs === undefined ? {} : { pairs }), ...(passes === undefined ? {} : { passes }) };
}

/** This function reads each line of the text of a log that has the form of `parseLogLine`. */
export function parseLogText(text: string): LogLine[] {
  return text.split("\n").flatMap((line) => parseLogLine(line) ?? []);
}

/** The time of one input in a run: its wall time, and its counts of pairs and lane passes. */
export interface InputTime {
  readonly ms: number;
  readonly pairs: number;
  readonly passes: number;
}

/** The counts of a run of the bench, with its plain pairs and its lane pairs. A line of the bench has no count of pairs, so these counts give them. */
export interface RunCounts {
  /** The count of the plain pairs of an input: the pack entries times the routers. */
  readonly plain: number;
  /** The count of the lane pairs of an input. */
  readonly lanes: number;
  /** The count of the lane passes of all lane pairs of an input. */
  readonly lanePasses: number;
}

/**
 * This function gives the time of each input of the lines of a run. The units of one input of the sweep add up.
 * A line with no counts is a line of the bench. Its count of records must be the plain pairs, or the plain pairs with the lane pairs.
 */
export function inputTimes(lines: readonly LogLine[], counts: RunCounts): Map<string, InputTime> {
  const times = new Map<string, InputTime>();
  for (const line of lines) {
    const unit = line.unit !== undefined;
    if (unit && line.pairs === undefined) throw new RangeError(`The unit ${line.input}${line.unit} has no count of pairs.`);
    const old = times.get(line.input);
    if (unit && old !== undefined) {
      times.set(line.input, { ms: old.ms + line.ms, pairs: old.pairs + line.pairs!, passes: old.passes + line.passes! });
      continue;
    }
    if (old !== undefined) throw new RangeError(`The input ${line.input} has two times in the logs.`);
    if (line.pairs !== undefined) {
      times.set(line.input, { ms: line.ms, pairs: line.pairs, passes: line.passes! });
      continue;
    }
    if (line.records !== counts.plain && line.records !== counts.plain + counts.lanes)
      throw new RangeError(`The input ${line.input} has ${line.records} records. A line of the bench has ${counts.plain} records, or ${counts.plain + counts.lanes} with the lane pairs.`);
    times.set(line.input, { ms: line.ms, pairs: counts.plain, passes: line.records === counts.plain ? 0 : counts.lanePasses });
  }
  return times;
}

/** One input of a fit: its id, its counts of boxes and edges, and its time. */
export interface CostRow extends InputTime {
  readonly id: string;
  readonly boxes: number;
  readonly edges: number;
}

/** The terms that a fit gives: `pair`, `lane`, or `all`. */
export type CostTerms = "pair" | "lane" | "all";

/** The options of `fitCostModel`. */
export interface CostFitOptions {
  readonly rows: readonly CostRow[];
  readonly corpus: string;
  readonly run: number;
  readonly commit: string;
  /** The terms to fit. `auto` is `pair` for a run with no lane passes, `lane` when each input has the same ratio of passes to pairs, and `all` else. */
  readonly terms?: CostTerms | "auto";
  /** The quantile of the margins. The default is 0.9. */
  readonly quantile?: number;
  /** The model of the file before the fit. The term that the fit does not give comes from it. */
  readonly before?: CostModel;
}

/** The fit of one model on the rows. It holds the new model and the terms that the fit gives. It holds the R² of the old and of the new coefficients. */
export interface CostFitResult {
  readonly model: CostModel;
  readonly mode: CostTerms;
  readonly inputs: number;
  readonly specs: number;
  /** The R² of each model on the wall times and on their logs. The old model has a line only when `before` is set. */
  readonly r2: readonly { readonly name: "old" | "new"; readonly pair: readonly number[]; readonly lane: readonly number[]; readonly times: number; readonly logs: number }[];
}

const NO_TERM: readonly number[] = [0, 0, 0];
const asArray = (f: CostFit): number[] => [f.base, f.square, f.cross];
const toFit = ([base, square, cross]: readonly number[]): CostFit => ({ base: base!, square: square!, cross: cross! });
const round = (x: number): number => Number(x.toPrecision(3));
const shape = (r: CostRow): number[] => [1, (r.boxes * r.boxes) / 1000, (r.boxes * r.edges) / 1000];
const unitCost = (c: readonly number[], r: CostRow): number => shape(r).reduce((s, t, i) => s + t * c[i]!, 0);

/** This function gives the predicted time of one input in milliseconds: its pairs times the pair term, and its lane passes times the lane term. */
export function predictRow(pair: readonly number[], lane: readonly number[], r: CostRow): number {
  return r.pairs * unitCost(pair, r) + r.passes * unitCost(lane, r);
}

/** The simplex search of Nelder and Mead on the logs of the coefficients. It is deterministic. */
function minimize(f: (x: number[]) => number, x0: number[], iterations: number): number[] {
  type Point = { x: number[]; v: number };
  const n = x0.length;
  let s: Point[] = [x0, ...x0.map((_, i) => x0.map((v, j) => (i === j ? v + 1 : v)))].map((x) => ({ x, v: f(x) }));
  for (let it = 0; it < iterations; it++) {
    s.sort((a, b) => a.v - b.v);
    const c = Array.from({ length: n }, () => 0);
    for (const p of s.slice(0, n)) p.x.forEach((v, i) => (c[i]! += v / n));
    const worst = s[n]!;
    const at = (t: number): Point => {
      const x = c.map((v, i) => v + t * (worst.x[i]! - v));
      return { x, v: f(x) };
    };
    const r = at(-1);
    if (r.v < s[0]!.v) {
      const e = at(-2);
      s[n] = e.v < r.v ? e : r;
    } else if (r.v < s[n - 1]!.v) s[n] = r;
    else {
      const k = at(0.5);
      if (k.v < worst.v) s[n] = k;
      else {
        const best = s[0]!;
        s = s.map((p, i) => (i === 0 ? p : { x: p.x.map((v, j) => (best.x[j]! + v) / 2), v: Number.NaN })).map((p) => ({ x: p.x, v: Number.isNaN(p.v) ? f(p.x) : p.v }));
      }
    }
  }
  s.sort((a, b) => a.v - b.v);
  return s[0]!.x;
}

/** The most frequent value of a list. Equal counts give the smaller value. */
const mostOf = (xs: readonly number[]): number => [...xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<number, number>())].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0];

const r2Of = (pred: readonly number[], real: readonly number[]): number => {
  const mean = real.reduce((s, v) => s + v, 0) / real.length;
  return 1 - real.reduce((s, v, i) => s + (v - pred[i]!) ** 2, 0) / real.reduce((s, v) => s + (v - mean) ** 2, 0);
};

/**
 * This function fits the cost model of the shard plan on the rows of a run.
 * The time of an input is `pairs * pair(boxes, edges) + passes * lane(boxes, edges)`, and each term is `base + square * boxes² / 1000 + cross * boxes * edges / 1000`.
 * The coefficients are 0 or more, and they make the least sum of the squares of log(real / predicted). The margin of a spec is the quantile of real / predicted over its seeds.
 */
export function fitCostModel(options: CostFitOptions): CostFitResult {
  const { rows, before } = options;
  const quantile = options.quantile ?? 0.9;
  const terms = options.terms ?? "auto";
  if (rows.length === 0) throw new RangeError("A fit of the cost model needs at least one row.");
  const anyPasses = rows.some((r) => r.passes > 0);
  const ratios = new Set(rows.map((r) => (r.pairs === 0 ? Infinity : r.passes / r.pairs)));
  const mode: CostTerms = terms !== "auto" ? terms : !anyPasses ? "pair" : ratios.size === 1 ? "lane" : "all";
  if (mode === "lane" && before === undefined) throw new RangeError("The fit of the lane term alone needs the pair term of the old model, and there is no old model.");
  if (mode === "pair" && anyPasses && before === undefined) throw new RangeError("The run has lane passes, so the fit of the pair term alone needs the lane term of the old model.");
  if (mode === "lane" && !anyPasses) throw new RangeError("The run has no lane passes, so the lane term has no data.");

  const loss = (pair: readonly number[], lane: readonly number[]): number => rows.reduce((s, r) => s + Math.log(predictRow(pair, lane, r) / r.ms) ** 2, 0);
  const coef = (t: readonly number[]): number[] => t.map(Math.exp);
  const keptPair = before === undefined ? NO_TERM : asArray(before.fit);
  const keptLane = before === undefined ? NO_TERM : asArray(before.lane);
  // The parameters of the search are the logs of the coefficients of the terms that the mode fits.
  const split = (t: readonly number[]): [readonly number[], readonly number[]] => {
    if (mode === "pair") return [coef(t), keptLane];
    if (mode === "lane") return [keptPair, coef(t)];
    return [coef(t.slice(0, 3)), coef(t.slice(3))];
  };
  const size = mode === "all" ? 6 : 3;
  let best: number[] | undefined;
  for (const start of [-2, 0, 2]) {
    const t = minimize((x) => loss(...split(x)), Array.from({ length: size }, () => start), size === 6 ? 8000 : 4000);
    if (best === undefined || loss(...split(t)) < loss(...split(best))) best = t;
  }
  const [pairC, laneC] = split(best!).map((c) => c.map(round)) as [number[], number[]];

  const ratioOf = (r: CostRow): number => r.ms / predictRow(pairC, laneC, r);
  const all = new Map(rows.map((r) => [r.id, ratioOf(r)]));
  const margins = marginsOf(all, quantile);
  const specs = Object.fromEntries(Object.entries(margins.specs).map(([spec, margin]) => [spec, round(margin)]));
  const run = options.run;
  const model: CostModel = {
    corpus: options.corpus,
    run,
    commit: options.commit,
    pairs: mostOf(rows.map((r) => r.pairs)),
    lanePasses: mostOf(rows.map((r) => r.passes)),
    pairRun: mode === "lane" ? before!.pairRun : run,
    quantile,
    fit: toFit(pairC),
    lane: toFit(laneC),
    default: round(margins.default),
    specs,
  };
  const real = rows.map((r) => r.ms);
  const r2: CostFitResult["r2"][number][] = [];
  for (const [name, pair, lane] of [...(before === undefined ? [] : [["old", keptPair, keptLane] as const]), ["new", pairC, laneC] as const]) {
    const pred = rows.map((r) => predictRow(pair, lane, r));
    r2.push({ name, pair, lane, times: r2Of(pred, real), logs: r2Of(pred.map(Math.log), real.map(Math.log)) });
  }
  return { model, mode, inputs: rows.length, specs: Object.keys(specs).length, r2 };
}
