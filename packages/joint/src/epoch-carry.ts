// The carry of an epoch of the sweep over a release of an engine (`docs/SWEEP.md`, "The carry of an epoch").
// A new engine version starts a new epoch. Its first night measures the baseline arm again, and a seeded audit of the pairs of the epoch before it.
// When no value moved, the configs of the old epoch go on in the new epoch, and the sweep measures none of them again.
import { canonicalJson, type LayoutRecord, type StrategyConfig } from "@mark1russell7/layout-contract";
import { wilson, Z95 } from "@mark1russell7/rigor-statistics";
import { AUDIT_LEAST, strataSample } from "./carry.ts";
import { familyOf } from "./memory-gate.ts";
import type { ConfigEntry, SweepState } from "./night.ts";
import { configRun } from "./space.ts";
import { spaceOfState } from "./sweep-space.ts";
import { rowKey, sweepValue, takeBudget, type Reference, type SweepJob } from "./sweep.ts";

/** The count of the pairs of the audit of a carry. With 0 differences, the 95 % upper bound of the rate of a difference is 1.3 % (`wilson`). */
export const EPOCH_AUDIT_PAIRS = 300;

/** The smallest share of the old values of the baseline arm that a carry needs again on its first night. */
export const EPOCH_BASE_SHARE = 0.9;

/** The count of the first nights of an epoch that can start a carry. A night with no read leaves the next one a try. */
export const EPOCH_CARRY_NIGHTS = 3;

/** One pair of the audit of a carry, with the score that the old epoch has. */
export interface EpochAuditPair {
  readonly config: string;
  readonly input: string;
  readonly score: number;
}

/** The result of a carry. */
export interface EpochCarryResult {
  readonly night: string;
  /** `carried`: no value moved, and the configs go on. `moved`: one value or more moved, so the new epoch starts alone. `no read`: too few values came back. */
  readonly status: "carried" | "moved" | "no read";
  /** The pairs of the baseline arm with a value on the two sides, the pairs that moved, and the old values with no new one. */
  readonly baseline: { readonly pairs: number; readonly moved: number; readonly unread: number };
  readonly audit: { readonly pairs: number; readonly moved: number; readonly unread: number };
  /** The 95 % upper bound of the rate of a difference in the audit with 0 differences, or 1 with no read. */
  readonly upper: number;
  /** The first 5 pairs that moved, as `<config>|<input>`. */
  readonly movedPairs: readonly string[];
  /** The configs and the values that went on. */
  readonly configs: number;
  readonly values: number;
}

/** The carry of a state. The plan of a night starts it, and the race of that night ends it. */
export interface EpochCarry {
  /** The epoch before this one. Its name has the versions of its engines. */
  readonly from: string;
  /** The configs of the old epoch and the audit, only between the plan and the race of one night. */
  readonly open?: { readonly configs: Readonly<Record<string, StrategyConfig>>; readonly audit: readonly EpochAuditPair[] };
  readonly result?: EpochCarryResult;
}

/** This function gives the reason why an epoch cannot go on in a new state, or `undefined`. */
export function epochCarryBlock(state: SweepState, old: SweepState): string | undefined {
  if (state.epoch === old.epoch) return "it is the same epoch";
  if (state.corpus !== old.corpus) return `it has the corpus ${old.corpus}`;
  if (old.spaceFingerprint === undefined || old.spaceFingerprint !== state.spaceFingerprint) return "it has another space";
  if (old.inputHashes === undefined || canonicalJson([old.inputs, old.inputHashes]) !== canonicalJson([state.inputs, state.inputHashes ?? null])) return "it has other inputs";
  if (canonicalJson(armOf(old)) !== canonicalJson(armOf(state))) return "it has another baseline arm";
  if (auditPool(old).length < AUDIT_LEAST) return `it has fewer than ${AUDIT_LEAST} pairs for the audit`;
  return undefined;
}

/** This function gives the ids of the baseline arm of a state, in the order of each `Reference`. */
function armOf(state: SweepState): string[] {
  return Object.keys(state.configs).filter((id) => state.configs[id]!.status === "baseline");
}

/**
 * This function gives the pairs that an audit can read. Such a pair has a config outside the baseline arm and a score above 0.
 * Each config that misses the floor and each skip has the score 0, so a pair with 0 is weak evidence.
 */
function auditPool(old: SweepState): EpochAuditPair[] {
  return Object.entries(old.values).flatMap(([config, scores]) =>
    old.configs[config] === undefined || old.configs[config].status === "baseline"
      ? []
      : scores.flatMap((score, i) => (score === null || score <= 0 ? [] : [{ config, input: old.inputs[i]!, score }])),
  );
}

/**
 * This function starts the carry of the epoch `old` in a state, and gives the reason when it does not.
 * The audit has one pair or more for each pack entry, router, lane variant and input family. Then a seeded sample fills it to `EPOCH_AUDIT_PAIRS`.
 */
export function openEpochCarry(state: SweepState, old: SweepState, seed: number | string): string | undefined {
  const done = state.carry?.result;
  if (done !== undefined && done.status !== "no read") return `the carry of ${state.carry!.from} has the result "${done.status}"`;
  if (state.nights.length >= EPOCH_CARRY_NIGHTS) return `the epoch has ${state.nights.length} nights`;
  const block = epochCarryBlock(state, old);
  if (block !== undefined) return block;
  const byKey = new Map(auditPool(old).map((p) => [`${p.config}|${p.input}`, p]));
  const space = spaceOfState(old);
  const parts = new Map([...new Set([...byKey.values()].map((p) => p.config))].map((id) => [id, configRun(old.configs[id]!.config, space)]));
  const strataOf = (key: string): string[] => {
    const p = byKey.get(key)!;
    const run = parts.get(p.config)!;
    return [`pack\n${run.pack}`, `router\n${run.router}`, `lanes\n${run.lane?.variant.name ?? run.iter?.variant.name ?? "none"}`, `family\n${familyOf(p.input)}`];
  };
  const audit = strataSample([...byKey.keys()], strataOf, (picked) => EPOCH_AUDIT_PAIRS - picked, `epoch-carry\n${old.epoch}\n${state.epoch}\n${seed}`).map((key) => byKey.get(key)!);
  state.carry = { from: old.epoch, open: { configs: Object.fromEntries(Object.entries(old.configs).map(([id, c]) => [id, c.config])), audit } };
  return undefined;
}

/** This function gives the jobs of the audit of an open carry that fit in a budget, and keeps only these pairs in the audit. A state with no open carry gives no job. */
export function epochAuditJobs(state: SweepState, cost: (config: StrategyConfig, input: string) => number, budget: number): { readonly jobs: SweepJob[]; readonly cost: number } {
  const open = state.carry?.open;
  if (open === undefined) return { jobs: [], cost: 0 };
  const { taken, cost: sum } = takeBudget(open.audit, (p) => cost(open.configs[p.config]!, p.input), budget);
  state.carry = { ...state.carry!, open: { ...open, audit: taken } };
  return { jobs: taken.map((p) => ({ config: p.config, input: p.input })), cost: sum };
}

/** This function removes the pairs of an open audit from the units of a plan. The count of the lost pairs reads only the configs of the state. */
export function unitsWithoutAudit<U extends { readonly input: string; readonly configs: readonly string[] }>(state: SweepState, units: readonly U[]): U[] {
  const audit = new Set((state.carry?.open?.audit ?? []).filter((p) => state.configs[p.config] === undefined).map((p) => `${p.config}|${p.input}`));
  return units.map((u) => ({ ...u, configs: u.configs.filter((c) => !audit.has(`${c}|${u.input}`)) }));
}

/** This function compares the baseline arm of two states. A pair is one config of the arm on one input. */
function compareArm(state: SweepState, old: SweepState): { pairs: number; unread: number; moved: string[] } {
  const out = { pairs: 0, unread: 0, moved: [] as string[] };
  const arm = armOf(old);
  const same = (a: Reference | null | undefined, b: Reference | null | undefined, k: number): boolean => canonicalJson(a?.[k] ?? null) === canonicalJson(b?.[k] ?? null);
  old.reference.forEach((before, i) => {
    if (before === null) return;
    const after = state.reference[i];
    arm.forEach((id, k) => {
      if (after === null || after === undefined) {
        out.unread++;
        return;
      }
      out.pairs++;
      const routes = (old.stepValues?.[i] ?? null) === null || same(old.stepValues?.[i], state.stepValues?.[i], k);
      if (!same(before, after, k) || !routes) out.moved.push(`${id}|${old.inputs[i]!}`);
    });
  });
  return out;
}

/** This function compares the audit pairs with the records of the round. A pair with no record, with a skip or with no reference gives no read. */
function compareAudit(state: SweepState, audit: readonly EpochAuditPair[], records: readonly LayoutRecord[]): { read: number; moved: string[] } {
  const byKey = new Map(records.map((r) => [`${r.strategy}|${r.input}`, r]));
  const at = new Map(state.inputs.map((id, i) => [id, i]));
  const out = { read: 0, moved: [] as string[] };
  for (const p of audit) {
    const key = `${p.config}|${p.input}`;
    const record = byKey.get(key);
    const reference = state.reference[at.get(p.input)!];
    if (record === undefined || record.skipped !== undefined || reference === null || reference === undefined) continue;
    out.read++;
    if (Number(sweepValue(record, reference).score.toFixed(6)) !== p.score) out.moved.push(key);
  }
  return out;
}

/** This function adds the configs of an old epoch to a state. A config that the state has already keeps the values of the state. The function gives the count of the new values. */
function mergeEpoch(state: SweepState, old: SweepState): { configs: number; values: number } {
  const rows = new Set(state.summary.map((r) => rowKey(r.config, r.cell, r.family)));
  const added = new Set<string>();
  let values = 0;
  for (const [id, entry] of Object.entries(old.configs)) {
    if (state.configs[id] !== undefined) continue;
    added.add(id);
    state.configs[id] = { ...entry, carried: entry.carried ?? old.epoch } satisfies ConfigEntry;
    if (old.values[id] !== undefined) {
      state.values[id] = [...old.values[id]];
      values += old.values[id].filter((v) => v !== null).length;
    }
    if (old.times?.[id] !== undefined) (state.times ??= {})[id] = [...old.times[id]];
  }
  for (const row of old.summary) if (added.has(row.config) && !rows.has(rowKey(row.config, row.cell, row.family))) state.summary.push({ ...row });
  state.summary.sort((a, b) => (rowKey(a.config, a.cell, a.family) < rowKey(b.config, b.cell, b.family) ? -1 : 1));
  // No value of the arm moved, so the old reference is valid for an input that this night did not read.
  old.reference.forEach((r, i) => {
    if ((state.reference[i] ?? null) !== null) return;
    state.reference[i] = r;
    if (old.stepValues?.[i] !== undefined) (state.stepValues ??= state.inputs.map(() => null))[i] = old.stepValues[i];
  });
  if (old.designs !== undefined) state.designs = [...old.designs, ...(state.designs ?? [])];
  return { configs: added.size, values };
}

/**
 * This function ends an open carry with the records of round 1. The caller reads it after `applyRecords` and before the race. A state with no open carry gives no result.
 * One value that moved, in the baseline arm or in the audit, stops the carry. Too few reads give the status "no read".
 */
export function closeEpochCarry(state: SweepState, old: SweepState, records: readonly LayoutRecord[], night: string): EpochCarryResult | undefined {
  const open = state.carry?.open;
  if (open === undefined) return undefined;
  if (old.epoch !== state.carry!.from) throw new RangeError(`The carry of ${state.carry!.from} cannot read the epoch ${old.epoch}.`);
  const arm = compareArm(state, old);
  const audit = compareAudit(state, open.audit, records);
  const moved = [...arm.moved, ...audit.moved];
  const read = audit.read >= AUDIT_LEAST && arm.pairs > 0 && arm.pairs >= EPOCH_BASE_SHARE * (arm.pairs + arm.unread);
  const status = moved.length > 0 ? "moved" : read ? "carried" : "no read";
  const kept = status === "carried" ? mergeEpoch(state, old) : { configs: 0, values: 0 };
  const result: EpochCarryResult = {
    night,
    status,
    baseline: { pairs: arm.pairs, moved: arm.moved.length, unread: arm.unread },
    audit: { pairs: open.audit.length, moved: audit.moved.length, unread: open.audit.length - audit.read },
    upper: audit.read === 0 ? 1 : wilson(audit.moved.length, audit.read, Z95).high,
    movedPairs: moved.slice(0, 5),
    ...kept,
  };
  state.carry = { from: old.epoch, result };
  return result;
}

/** This function gives the lines of the carry of a night, or no line on a night with no carry. */
export function epochCarryLines(state: Pick<SweepState, "carry">, night: string): string[] {
  const carry = state.carry;
  const r = carry?.result;
  if (r === undefined || r.night !== night) return [];
  const read = `The baseline arm: ${r.baseline.moved} of ${r.baseline.pairs} pairs moved, ${r.baseline.unread} with no read. The audit: ${r.audit.moved} of ${r.audit.pairs - r.audit.unread} read pairs moved, ${r.audit.unread} with no read.`;
  const end = {
    carried: `${r.configs} configs with ${r.values} values go on. The upper bound of the rate of a difference is ${(100 * r.upper).toFixed(1)} %.`,
    moved: `No config goes on. The first pairs that moved: ${r.movedPairs.map((p) => `\`${p}\``).join(", ")}.`,
    "no read": "No config goes on. The next night can try again.",
  }[r.status];
  return [`The carry of the epoch \`${carry!.from}\`: ${r.status}. ${read} ${end}`, ""];
}
