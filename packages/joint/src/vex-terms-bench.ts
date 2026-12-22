// The cost of one Vex term in the evaluator of an objective (`docs/OBJECTIVE.md`, "The cost of a formula").
// `scripts/vex-terms.ts` gives it the records of a run of the joint bench. The time of the machine decides the read, so it belongs in CI.
import { candidateOfRecord, type LayoutRecord, type MeasureEntry, type Objective, OBJECTIVE_SCHEMA, rankByObjective } from "@mark1russell7/layout-contract";
import { type BudgetRound, type BudgetVerdict, budgetVerdict, timeArmRounds } from "@mark1russell7/rigor-bench";
import { median } from "@mark1russell7/rigor-statistics";
import { app, lit } from "@mark1russell7/vex";
import { measureRef, type VexTerm, vexTerms } from "./vex-terms.ts";

/** The schema of the file of the read. */
export const VEX_COST_SCHEMA = "joint-vex-terms/1";

/**
 * The rule of the read, from before the first run. A ranking with one Vex term takes at most 0.01 ms for each record.
 * Thus 1,500 records rank inside one frame of 16 ms. The medians of two equal arms differ by at most 0.002 ms, or the read decides nothing.
 */
export const VEX_COST_RULE: { readonly limit: number; readonly maxDifference: number } = Object.freeze({ limit: 0.01, maxDifference: 0.002 });

/** The objective with plain data only: two tiers of the compare page. */
const PRESET: Objective = { schema: OBJECTIVE_SCHEMA, id: "preset", tiers: [{ terms: [{ measure: "joint.fill" }], tolerance: 0.01 }, { terms: [{ measure: "route.crossings.pairs", weight: 2 }, { measure: "route.turn.mean" }] }] };

/** The Vex term of the read: the empty share plus one tenth of the turns. */
const TERM: VexTerm = {
  spec: { id: "custom.wasteAndTurns", unit: "no unit", direction: "lower", min: 0, max: Infinity },
  formula: app("add", app("subtract", lit(1), measureRef("joint.fill")), app("divide", measureRef("route.turn.mean"), lit(10))),
};
const WITH_TERM: Objective = { ...PRESET, id: "with-term", tiers: [...PRESET.tiers, { terms: [{ measure: TERM.spec.id }] }] };

/** The times of one case, in milliseconds for each record. */
export interface VexCostRow {
  readonly input: string;
  readonly records: number;
  /** The median time of the objective with plain data only. */
  readonly preset: number;
  /** The median time of the same objective with one Vex term, and of the second copy of this arm. */
  readonly vex: number;
  readonly aa: number;
}

/** The read of the cost of a Vex term. */
export interface VexCostRead {
  readonly schema: typeof VEX_COST_SCHEMA;
  readonly rule: typeof VEX_COST_RULE;
  readonly rows: readonly VexCostRow[];
  readonly verdict: BudgetVerdict;
}

/** The options of `vexCostRead`. The times and the clock are those of `timeArmRounds`. */
export interface VexCostOptions {
  readonly registry: readonly MeasureEntry[];
  /** The count of the rounds. `budgetVerdict` needs 6 or more. */
  readonly rounds: number;
  /** The largest count of the inputs. The inputs with the most records come first. */
  readonly inputs?: number;
  readonly targetMs?: number;
  readonly warmMs?: number;
  readonly now?: () => number;
}

/**
 * This function times the evaluator on the records of a run, with plain data only and with one Vex term. Each case is the records of one input.
 * The base arm has the Vex term, because the rule is a limit of this arm. The A/A pair is two copies of the base.
 */
export function vexCostRead(records: readonly LayoutRecord[], options: VexCostOptions): VexCostRead {
  const { registry, rounds, inputs = 5, ...clock } = options;
  const terms = vexTerms([TERM], registry);
  const byInput = new Map<string, LayoutRecord[]>();
  for (const r of records) if (r.skipped === undefined) byInput.set(r.input, [...(byInput.get(r.input) ?? []), r]);
  const cases = [...byInput].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1)).slice(0, inputs);
  if (cases.length === 0) throw new RangeError("vexCostRead: no record has a layout.");
  const rows: VexCostRow[] = [];
  const values: BudgetRound[] = [];
  const again: BudgetRound[] = [];
  for (const [offset, [input, list]] of cases.entries()) {
    const layouts = list.map(candidateOfRecord);
    const run = timeArmRounds({
      case: input,
      base: { id: "vex", run: () => rankByObjective(layouts.map(terms.candidate), WITH_TERM, terms.registry).length },
      candidates: [{ id: "preset", run: () => rankByObjective(layouts, PRESET, registry).length }],
      rounds,
      offset,
      ...clock,
    });
    const each = (ms: number): number => ms / run.count / layouts.length;
    const [pair, aa] = [run.pairs["preset"]!, run.pairs["vex~aa"]!];
    for (const r of aa) {
      values.push({ case: input, round: r.round, value: each(r.a) });
      again.push({ case: input, round: r.round, value: each(r.b) });
    }
    rows.push({ input, records: layouts.length, preset: median(pair.map((r) => each(r.b))), vex: median(aa.map((r) => each(r.a))), aa: median(aa.map((r) => each(r.b))) });
  }
  return { schema: VEX_COST_SCHEMA, rule: VEX_COST_RULE, rows, verdict: budgetVerdict(values, again, VEX_COST_RULE) };
}

/** This function gives the read as a Markdown table, in microseconds for each record. */
export function vexCostMarkdown(read: VexCostRead): string {
  const us = (ms: number): string => (ms * 1000).toFixed(2);
  return [
    "| Input | Records | Plain data (µs) | With one Vex term (µs) | Second copy (µs) |",
    "|---|---|---|---|---|",
    ...read.rows.map((r) => `| \`${r.input}\` | ${r.records} | ${us(r.preset)} | ${us(r.vex)} | ${us(r.aa)} |`),
    "",
    `The limit is ${us(read.rule.limit)} µs for each record. Outcome: ${read.verdict.outcome}. ${read.verdict.reason}`,
    "",
  ].join("\n");
}
