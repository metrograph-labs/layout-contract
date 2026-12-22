// Custom terms of an objective as Vex formulas over the measures of one layout (`docs/OBJECTIVE.md`, "A term as a formula").
// A formula gives a new measure. Thus `rankByObjective` stays the one evaluator, and the objectives of the contract stay plain data.
import { measureEntry, measureKey, type MeasureEntry, type MeasureSpec, type ObjectiveCandidate } from "@mark1russell7/layout-contract";
import { children, compile, type Expr, formatError, type Program, ref, shapeError, space } from "@mark1russell7/vex";
import { NumDomain } from "@mark1russell7/vex-domains";

/** The start of the id of each custom measure. No engine has a measure with this start. */
export const CUSTOM_PREFIX = "custom.";

/** One custom measure: its spec and its formula. The two are JSON, so a page or a file can hold them. */
export interface VexTerm {
  /** The spec of the value of the formula. Its id starts with `CUSTOM_PREFIX`. */
  readonly spec: MeasureSpec;
  /** The formula. Each reference reads one measure of the layout, as `measureRef` writes it. */
  readonly formula: Expr;
}

/** This function gives the reference of a formula to a measure, in the state `state` when it is given. The id of a measure has points, so the whole key is one segment of the path. */
export const measureRef = (id: string, state?: Parameters<typeof measureKey>[1]): Expr => ref([measureKey(id, state)]);

/** The errors that tell a missing value and not a wrong formula. The layout does not have the measure, or the value is not finite. */
const MISSING_KINDS: ReadonlySet<string> = new Set(["missing-field", "not-finite"]);

/** This function gives the paths that a formula reads, each reference one time. */
function refsOf(formula: Expr): (readonly string[])[] {
  const out: (readonly string[])[] = [];
  const stack: Expr[] = [formula];
  for (let e = stack.pop(); e !== undefined; e = stack.pop()) {
    if (e.tag === "ref") out.push(e.path);
    stack.push(...children(e));
  }
  return out;
}

/**
 * This function gives the faults of custom terms against a registry, as plain text. An empty list tells that the terms are good.
 * An id without `CUSTOM_PREFIX`, a repeated id and a formula that is not a Vex expression are faults.
 * So is a read of a measure that is not in the registry, that is planned, or that is a time of the machine.
 */
export function vexTermProblems(terms: readonly VexTerm[], registry: readonly MeasureEntry[]): string[] {
  const out: string[] = [];
  const entries = new Map<string, MeasureEntry>();
  for (const e of registry) for (const key of [e.id, ...(e.states ?? []).map((s) => measureKey(e.id, s))]) entries.set(key, e);
  const ids = new Set(registry.map((e) => e.id));
  for (const { spec, formula } of terms) {
    const name = `the term ${JSON.stringify(spec.id)}`;
    if (!spec.id.startsWith(CUSTOM_PREFIX) || spec.id.length === CUSTOM_PREFIX.length) out.push(`${name} has an id that does not start with ${CUSTOM_PREFIX}`);
    if (ids.has(spec.id)) out.push(`${name} has an id that is in use`);
    ids.add(spec.id);
    const shape = shapeError(formula);
    if (shape !== undefined) {
      out.push(`${name} has no Vex expression: ${shape}`);
      continue;
    }
    for (const path of refsOf(formula)) {
      const key = path.join(".");
      const entry = path.length === 1 ? entries.get(key) : undefined;
      if (path.length !== 1) out.push(`${name} reads ${JSON.stringify(key)} as ${path.length} fields: make the reference with measureRef`);
      else if (entry === undefined) out.push(`${name} reads ${JSON.stringify(key)}, which is not in the registry`);
      else if (entry.planned !== undefined) out.push(`${name} reads ${JSON.stringify(key)}, which is planned, and no code computes it`);
      else if (entry.noise === "timed") out.push(`${name} reads ${JSON.stringify(key)}, which is a time of the machine`);
    }
  }
  return out;
}

/** The custom terms of an objective, ready for `rankByObjective`. */
export interface VexTerms {
  /** The registry of the caller with one entry for each custom term. */
  readonly registry: readonly MeasureEntry[];
  /** This function gives a layout with the value of each custom term beside its measures. The given layout does not change. */
  readonly candidate: (candidate: ObjectiveCandidate) => ObjectiveCandidate;
}

/**
 * This function compiles custom terms one time, for use on many layouts.
 *
 * - A formula reads only the measures of its own layout. A term cannot read another custom term.
 * - A formula with a missing measure, or with a value that is not finite, gives no value. The term then has the loss 1, as each missing value.
 * - A term uses the rule `range` for a finite range and the rule `none` for the other ranges, as `measureEntry` does.
 *
 * The function throws a `RangeError` for the faults of `vexTermProblems`.
 * Its `candidate` throws a `RangeError` for each other error of a formula, for example an unknown op.
 * It also throws one for a value that is not a number.
 */
export function vexTerms(terms: readonly VexTerm[], registry: readonly MeasureEntry[]): VexTerms {
  const problems = vexTermProblems(terms, registry);
  if (problems.length > 0) throw new RangeError(`vexTerms: ${problems.join("; ")}`);
  const programs = terms.map(({ spec, formula }): { id: string; program: Program } => ({ id: spec.id, program: compile(formula, { domains: [NumDomain] }) }));
  return {
    registry: [...registry, ...terms.map(({ spec }) => measureEntry(spec, { source: "a formula of the caller" }))],
    candidate: (candidate) => {
      if (candidate.skipped !== undefined) return candidate;
      const at = space.array([candidate.measures]);
      const measures: Record<string, number> = { ...candidate.measures };
      for (const { id, program } of programs) {
        const result = program.run({ space: at, origin: "0" });
        if (!result.ok) {
          if (MISSING_KINDS.has(result.error.kind)) continue;
          throw new RangeError(`vexTerms: the formula of ${id} gave an error: ${formatError(result.error)}`);
        }
        if (typeof result.value !== "number") throw new RangeError(`vexTerms: the formula of ${id} gave a value of the type ${typeof result.value}, not a number.`);
        measures[id] = result.value;
      }
      return { ...candidate, measures };
    },
  };
}
