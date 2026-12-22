// The rule of a solved region of the input space, and the proof that a record of the region keeps (`docs/SOLVED.md`).
import { compareMeasure, type MeasureSpec, minEffectOf } from "./measures.ts";

/** The days of one week. */
const WEEK_DAYS = 7;

/** The milliseconds of one day in UTC. */
const DAY_MS = 86_400_000;

/** The largest count of days between two reads of one leader, by default. A weekly run can miss one week. */
export const SOLVED_MAX_GAP_DAYS = 14;

/** The proof by a bound: the best result of the region is within a measured distance of a proven bound. */
export interface BoundProof {
  readonly kind: "bound";
  /** The id of the measure of the two values. */
  readonly measure: string;
  /** The best result of the region. */
  readonly best: number;
  /** The proven bound: no strategy can give a better value. It is a lower bound for the direction `lower` and an upper bound for `higher`. */
  readonly bound: number;
  /** The largest distance between `best` and `bound` that counts as solved, in the unit of the measure. */
  readonly within: number;
}

/** The proof by weeks: the same strategy leads the region in each read of a number of weeks. */
export interface WeeksProof {
  readonly kind: "weeks";
  /** The id of the strategy that leads. */
  readonly leader: string;
  /** The count of full weeks from `since` to `until`. */
  readonly weeks: number;
  /** The date of the first read with this leader, as `YYYY-MM-DD`. */
  readonly since: string;
  /** The date of the newest read, as `YYYY-MM-DD`. */
  readonly until: string;
}

/** The proof that a region of the input space is solved. The field `kind` names the rule. */
export type SolvedProof = BoundProof | WeeksProof;

/** The field of a region record of an atlas. A record without the field is of a region that is not solved. */
export interface SolvedField {
  readonly solved?: SolvedProof;
}

/** One read of a region: its date and the strategy that leads. */
export interface LeaderRead {
  /** The date of the read, as `YYYY-MM-DD`. */
  readonly date: string;
  /** The id of the strategy with the best result. */
  readonly leader: string;
}

/** The facts of a region for the rule. Each part is optional, because a region can have no proven bound or no history. */
export interface RegionFacts {
  /** The best result and the proven bound of one measure. */
  readonly bound?: { readonly spec: Pick<MeasureSpec, "id" | "direction">; readonly best: number; readonly bound: number };
  /** The reads of the region, in each order. */
  readonly reads?: readonly LeaderRead[];
}

/** The limits of the rule. A caller gives them, because the noise and the pace of the reads are facts of its bench. */
export interface SolvedRule {
  /** The measured distance to the bound: a number in the unit of the measure, or a share of the larger value. The smallest distance is `RECORD_EPS`. */
  readonly within: Required<Pick<MeasureSpec, "minEffect">>["minEffect"];
  /** The count of weeks that one leader must hold, a whole number of 1 or more. */
  readonly weeks: number;
  /** The largest count of days between two reads of one leader. A longer time with no read ends the count. The default is `SOLVED_MAX_GAP_DAYS`. */
  readonly maxGapDays?: number;
}

/** This function gives the count of days since 1970-01-01 for a date `YYYY-MM-DD`, or `undefined` for each other value. */
function dayOf(date: unknown): number | undefined {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(date)) return undefined;
  const ms = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(date) ? ms / DAY_MS : undefined;
}

/** This function gives the proof by weeks of the newest leader, or `undefined` when it does not lead for the weeks of the rule. */
function weeksProof(reads: readonly LeaderRead[], rule: SolvedRule): WeeksProof | undefined {
  const leaders = new Map<number, Set<string>>();
  const dates = new Map<number, string>();
  for (const { date, leader } of reads) {
    const day = dayOf(date);
    if (day === undefined) throw new RangeError(`The read of the leader "${leader}" has no date YYYY-MM-DD: ${String(date)}.`);
    leaders.set(day, (leaders.get(day) ?? new Set()).add(leader));
    dates.set(day, date);
  }
  const days = [...leaders.keys()].sort((a, b) => b - a);
  const newest = days[0];
  if (newest === undefined) return undefined;
  const leader = [...leaders.get(newest)!][0]!;
  const maxGap = rule.maxGapDays ?? SOLVED_MAX_GAP_DAYS;
  let first: number | undefined;
  for (const day of days) {
    const names = leaders.get(day)!;
    // A day with two leaders has no one leader, so it ends the count.
    if (names.size > 1 || !names.has(leader) || (first !== undefined && first - day > maxGap)) break;
    first = day;
  }
  if (first === undefined) return undefined;
  const weeks = Math.floor((newest - first) / WEEK_DAYS);
  return weeks >= rule.weeks ? { kind: "weeks", leader, weeks, since: dates.get(first)!, until: dates.get(newest)! } : undefined;
}

/**
 * This function gives the proof that a region of the input space is solved, or `undefined`. A region is solved in one of two cases:
 *
 * - Its best result is within `rule.within` of a proven bound. The compare is `compareMeasure`, so it uses the grid of the records.
 * - The same strategy leads in each read of `rule.weeks` weeks or more, up to the newest read.
 *
 * The proof by a bound comes first, because a new strategy cannot break it. A new strategy can break a proof by weeks.
 * The function throws a `RangeError` when the best result is better than the bound: then the bound is not proven.
 * It also throws a `RangeError` for a bad rule, for a value that is not finite and for a bad date.
 */
export function solvedProof(facts: RegionFacts, rule: SolvedRule): SolvedProof | undefined {
  if (!(Number.isInteger(rule.weeks) && rule.weeks >= 1)) throw new RangeError(`The rule has the weeks ${rule.weeks}. It must be a whole number of 1 or more.`);
  if (rule.maxGapDays !== undefined && !(rule.maxGapDays >= 1)) throw new RangeError(`The rule has the maxGapDays ${rule.maxGapDays}. It must be 1 or more.`);
  const share = typeof rule.within === "number" ? rule.within : rule.within.rel;
  if (!(share >= 0) || !Number.isFinite(share)) throw new RangeError(`The rule has the distance ${share}. It must be a finite number of 0 or more.`);
  if (facts.bound !== undefined) {
    const { spec, best, bound } = facts.bound;
    if (!Number.isFinite(best) || !Number.isFinite(bound)) throw new RangeError(`The measure "${spec.id}" has the best value ${best} and the bound ${bound}. The two must be finite.`);
    if (compareMeasure(best, bound, { direction: spec.direction }) === "better") throw new RangeError(`The best value ${best} of the measure "${spec.id}" is better than its bound ${bound}, so the bound is not proven.`);
    if (compareMeasure(best, bound, { direction: spec.direction, minEffect: rule.within }) === "tie") return { kind: "bound", measure: spec.id, best, bound, within: minEffectOf({ minEffect: rule.within }, best, bound) };
  }
  return weeksProof(facts.reads ?? [], rule);
}

/** This function tells if a value is an object with fields. */
function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The fields of each kind of proof. */
const PROOF_FIELDS: Readonly<Record<SolvedProof["kind"], readonly string[]>> = { bound: ["kind", "measure", "best", "bound", "within"], weeks: ["kind", "leader", "weeks", "since", "until"] };

/**
 * This function gives the faults of the field `solved` of a region record, as texts. The list is empty for a correct proof.
 * A reader of an atlas uses it, because the record comes from JSON. It examines the numbers again, so a proof that its own numbers break is a fault.
 */
export function checkSolvedProof(value: unknown): string[] {
  if (!isObject(value)) return ["solved is not an object"];
  const kind = value["kind"];
  if (kind !== "bound" && kind !== "weeks") return [`solved.kind is ${JSON.stringify(kind)}. It must be "bound" or "weeks"`];
  const faults = Object.keys(value)
    .filter((key) => !PROOF_FIELDS[kind].includes(key))
    .map((key) => `solved has the unknown field ${key}`);
  const text = (key: string): void => {
    if (typeof value[key] !== "string" || value[key] === "") faults.push(`solved.${key} is not a text`);
  };
  if (kind === "bound") {
    text("measure");
    const { best, bound, within } = value;
    for (const key of ["best", "bound", "within"]) if (!Number.isFinite(value[key])) faults.push(`solved.${key} is not a finite number`);
    if (typeof within === "number" && within <= 0) faults.push("solved.within is not above 0");
    else if (typeof best === "number" && typeof bound === "number" && typeof within === "number" && compareMeasure(best, bound, { direction: "lower", minEffect: within }) !== "tie") faults.push("solved.best is not within solved.within of solved.bound");
    return faults;
  }
  text("leader");
  const [since, until] = [dayOf(value["since"]), dayOf(value["until"])];
  if (since === undefined) faults.push("solved.since is not a date YYYY-MM-DD");
  if (until === undefined) faults.push("solved.until is not a date YYYY-MM-DD");
  const weeks = value["weeks"];
  if (!Number.isInteger(weeks) || (weeks as number) < 1) faults.push("solved.weeks is not a whole number of 1 or more");
  else if (since !== undefined && until !== undefined && Math.floor((until - since) / WEEK_DAYS) !== weeks) faults.push("solved.weeks is not the count of full weeks from solved.since to solved.until");
  return faults;
}
