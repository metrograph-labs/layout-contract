import type { LayoutRecord } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import { AUDIT_LEAST, strataSample } from "./carry.ts";
import { closeEpochCarry, EPOCH_AUDIT_PAIRS, epochCarryBlock, epochCarryLines, openEpochCarry, unitsWithoutAudit } from "./epoch-carry.ts";
import { applyRecords, emptyState, epochEndLines, lostPairs, type NightPlan, planRound1, type SweepState } from "./night.ts";
import { configRun } from "./space.ts";
import { baselineIds, type SweepInput } from "./sweep.ts";

/** The inputs of a test: 8 specs with 3 seeds each. */
const INPUTS: SweepInput[] = ["a", "b", "c", "d", "e", "f", "g", "h"].flatMap((s) =>
  [1, 2, 3].map((seed) => ({ id: `test/${s}.k/s${seed}`, hash: `h-${s}-${seed}`, spec: `test/${s}.k`, kind: "cards", seed, stress: false, boxes: 20, edges: 19 })),
);
const OPTIONS = { target: 60000, maxShards: 2, maxConfigs: 40 };

/** This function gives the fill of a config on an input in the tests. An engine that changed no output gives it again. */
const fillOf = (config: string, input: string): number => 0.3 + (Number.parseInt(config.slice(0, 6), 16) % 97) / 200 + input.length / 1000;

/** This function gives the record of a pair with a fill. */
function record(strategy: string, input: string, fill: number = fillOf(strategy, input)): LayoutRecord {
  return { strategy, input, seed: 1, ms: 5, measures: { "joint.fill": fill, "route.cap.1.25": 0, "pack.overflow.excessArea": 0, "joint.spill": 0, "joint.straight.crossings": 0, "route.crossings": 3 }, hard: {} } as unknown as LayoutRecord;
}

/** This function gives the records of each pair of a plan. */
const recordsOf = (plan: NightPlan): LayoutRecord[] => plan.plan.units.flatMap((u) => u.configs.map((c) => record(c, u.input)));

/** This function gives the state of an old epoch after round 1 of one night. */
function oldEpoch(): SweepState {
  const state = emptyState("old_space-1", "test", INPUTS);
  const plan = planRound1(state, INPUTS, { ...OPTIONS, date: "2026-12-01" });
  applyRecords(state, recordsOf(plan), INPUTS, "2026-12-01");
  return state;
}

/** This function plans the first night of a new epoch with the carry of an old epoch. */
function firstNight(old: SweepState): { readonly state: SweepState; readonly plan: NightPlan } {
  const state = emptyState("new_space-1", "test", INPUTS);
  expect(openEpochCarry(state, old, "2026-12-02")).toBeUndefined();
  return { state, plan: planRound1(state, INPUTS, { ...OPTIONS, date: "2026-12-02" }) };
}

/** This function runs round 1 with the records of a test, and closes the carry. */
function close(old: SweepState, change: (r: LayoutRecord) => LayoutRecord | undefined = (r) => r) {
  const { state, plan } = firstNight(old);
  const audit = state.carry!.open!.audit;
  const records = recordsOf(plan).flatMap((r) => change(r) ?? []);
  applyRecords(state, records, INPUTS, "2026-12-02");
  return { state, plan, audit, records, result: closeEpochCarry(state, old, records, "2026-12-02")! };
}

const valuesOf = (state: SweepState): number => Object.values(state.values).flat().filter((v) => v !== null).length;
const baseline = new Set(baselineIds());

describe("the carry of an epoch", () => {
  it("plans the audit after the baseline arm, and samples no config of the old epoch", () => {
    const old = oldEpoch();
    const { state, plan } = firstNight(old);
    const audit = state.carry!.open!.audit;
    const planned = new Set(plan.plan.units.flatMap((u) => u.configs.map((c) => `${c}|${u.input}`)));
    expect(audit.length).toBeGreaterThanOrEqual(AUDIT_LEAST);
    expect(audit.every((p) => planned.has(`${p.config}|${p.input}`) && !baseline.has(p.config) && p.score > 0)).toBe(true);
    // The new configs of the night are not configs of the old epoch, so a carry repeats no work.
    const fresh = Object.keys(state.configs).filter((id) => !baseline.has(id));
    expect(fresh.length).toBeGreaterThan(0);
    expect(fresh.filter((id) => old.configs[id] !== undefined)).toEqual([]);
    // The lost pairs read only the configs of the state.
    const units = unitsWithoutAudit(state, plan.plan.units);
    expect(units.flatMap((u) => u.configs).every((c) => state.configs[c] !== undefined)).toBe(true);
    applyRecords(state, recordsOf(plan), INPUTS, "2026-12-02");
    expect(lostPairs(state, units, recordsOf(plan))).toEqual([]);
  });

  it("plans a pair of the audit one time, when the state has its config already", () => {
    const old = oldEpoch();
    const state = emptyState("new_space-1", "test", INPUTS);
    // The first night of the epoch opened no carry, and its sample drew a config of the old epoch that has no record yet.
    const [id, entry] = Object.entries(old.configs).find(([c]) => !baseline.has(c))!;
    state.configs[id] = { config: entry.config, status: "screened", first: "2026-12-01" };
    state.values[id] = INPUTS.map(() => null);
    expect(openEpochCarry(state, old, "2026-12-02")).toBeUndefined();
    state.carry = { ...state.carry!, open: { ...state.carry!.open!, audit: INPUTS.filter((i) => i.seed === 1).map((i) => ({ config: id, input: i.id, score: 0.5 })) } };
    const units = planRound1(state, INPUTS, { ...OPTIONS, date: "2026-12-02" }).plan.units;
    const pairs = units.flatMap((u) => u.configs.map((c) => `${c}|${u.input}`));
    expect(pairs.filter((p) => p.startsWith(`${id}|`)).length).toBe(8);
    expect(new Set(pairs).size).toBe(pairs.length);
  });

  it("carries each config, value and row of the summary when no value moved", () => {
    const old = oldEpoch();
    const before = structuredClone(old);
    const { state, result, audit } = close(old);
    expect(result).toMatchObject({ status: "carried", baseline: { pairs: 72, moved: 0, unread: 0 }, audit: { pairs: audit.length, moved: 0, unread: 0 }, movedPairs: [] });
    expect(result.upper).toBeLessThan(0.12);
    expect(old).toEqual(before);
    for (const id of Object.keys(old.configs).filter((c) => !baseline.has(c))) {
      expect(state.configs[id]).toEqual({ ...old.configs[id], carried: "old_space-1" });
      expect(state.values[id]).toEqual(old.values[id]);
      expect(state.times?.[id]).toEqual(old.times?.[id]);
      expect(state.summary.filter((r) => r.config === id)).toEqual(old.summary.filter((r) => r.config === id));
    }
    expect(result.configs).toBe(Object.keys(old.configs).length - baseline.size);
    expect(valuesOf(state)).toBeGreaterThan(valuesOf(old));
    expect(state.carry).toEqual({ from: "old_space-1", result });
    expect(epochCarryLines(state, "2026-12-02")[0]).toContain("The carry of the epoch `old_space-1`: carried.");
    expect(epochCarryLines(state, "2026-12-03")).toEqual([]);
    expect(epochEndLines({ epochBefore: { epoch: "old", open: 3, leftOut: 1 } }, true)[0]).toContain("They go on in this epoch");
    // A second carry keeps the name of the epoch that measured the values.
    const next = emptyState("next_space-1", "test", INPUTS);
    expect(openEpochCarry(next, state, 1)).toBeUndefined();
    const plan = planRound1(next, INPUTS, { ...OPTIONS, date: "2026-12-03" });
    applyRecords(next, recordsOf(plan), INPUTS, "2026-12-03");
    expect(closeEpochCarry(next, state, recordsOf(plan), "2026-12-03")!.status).toBe("carried");
    expect(new Set(Object.values(next.configs).map((c) => c.carried))).toEqual(new Set([undefined, "old_space-1", "new_space-1"]));
  });

  it("starts alone when one pair of the audit moved, or one route value of the baseline arm", () => {
    const old = oldEpoch();
    const first = firstNight(old).state.carry!.open!.audit[0]!;
    const one = close(old, (r) => (r.strategy === first.config && r.input === first.input ? record(r.strategy, r.input, 0.9999) : r));
    expect(one.result).toMatchObject({ status: "moved", audit: { moved: 1 }, movedPairs: [`${first.config}|${first.input}`], configs: 0, values: 0 });
    expect(Object.keys(one.state.configs).some((id) => old.configs[id] !== undefined && !baseline.has(id))).toBe(false);
    expect(epochCarryLines(one.state, "2026-12-02")[0]).toContain("No config goes on. The first pairs that moved");
    const id = baselineIds()[0]!;
    const route = close(old, (r) => (r.strategy === id && r.input === INPUTS[0]!.id ? ({ ...r, measures: { ...r.measures, "route.crossings": 4 } } as LayoutRecord) : r));
    expect(route.result).toMatchObject({ status: "moved", baseline: { moved: 1 }, audit: { moved: 0 } });
  });

  it("gives no read when too few values come back, and the next night tries again", () => {
    const old = oldEpoch();
    const { state, result } = close(old, (r) => (baseline.has(r.strategy) ? r : undefined));
    expect(result).toMatchObject({ status: "no read", audit: { moved: 0 }, upper: 1, configs: 0 });
    const thin = close(old, (r) => (Number(/s(\d)$/.exec(r.input)![1]) === 1 ? r : undefined));
    expect(thin.result.status).toBe("no read");
    expect(openEpochCarry(state, old, "2026-12-03")).toBeUndefined();
    expect(state.carry!.open!.audit.length).toBeGreaterThan(0);
  });

  it("starts for an old epoch with no times, as each epoch from before the field", () => {
    const { times: _, ...old } = oldEpoch();
    expect(epochCarryBlock(emptyState("new_space-1", "test", INPUTS), old)).toBeUndefined();
  });

  it("does not start for another space, other inputs, a small epoch, a late night or a carry with a result", () => {
    const old = oldEpoch();
    const fresh = (): SweepState => emptyState("new_space-1", "test", INPUTS);
    expect(epochCarryBlock(fresh(), old)).toBeUndefined();
    expect(epochCarryBlock(fresh(), { ...old, spaceFingerprint: "0" })).toMatch(/another space/);
    expect(epochCarryBlock(fresh(), { ...old, inputHashes: old.inputHashes!.map(() => "x") })).toMatch(/other inputs/);
    expect(epochCarryBlock(fresh(), { ...old, corpus: "other" })).toMatch(/corpus other/);
    expect(epochCarryBlock(fresh(), emptyState("empty_space-1", "test", INPUTS))).toMatch(/fewer than 30 pairs/);
    expect(epochCarryBlock(old, old)).toMatch(/the same epoch/);
    const late = fresh();
    for (const date of ["1", "2", "3"]) late.nights.push({ date, seed: 1, drift: 0, values: 0, missing: 0, shards: [] });
    expect(openEpochCarry(late, old, 1)).toMatch(/has 3 nights/);
    const { state } = close(old);
    state.nights.length = 0;
    expect(openEpochCarry(state, old, 1)).toMatch(/has the result "carried"/);
    const { state: open, plan } = firstNight(old);
    expect(() => closeEpochCarry(open, { ...old, epoch: "x" }, recordsOf(plan), "n")).toThrow(/cannot read the epoch x/);
    expect(closeEpochCarry(fresh(), old, [], "n")).toBeUndefined();
  });
});

describe("the sample of the audit", () => {
  it("has each pack entry and each router of the old epoch, and at most the audit count", () => {
    const old = oldEpoch();
    const state = emptyState("new_space-1", "test", INPUTS);
    openEpochCarry(state, old, 1);
    const audit = state.carry!.open!.audit;
    const run = (id: string) => configRun(old.configs[id]!.config);
    const ids = Object.keys(old.configs).filter((id) => !baseline.has(id));
    expect(new Set(audit.map((p) => run(p.config).pack))).toEqual(new Set(ids.map((id) => run(id).pack)));
    expect(new Set(audit.map((p) => run(p.config).router))).toEqual(new Set(ids.map((id) => run(id).router)));
    expect(audit.length).toBeLessThanOrEqual(EPOCH_AUDIT_PAIRS);
    const again = emptyState("new_space-1", "test", INPUTS);
    openEpochCarry(again, old, 1);
    expect(again.carry).toEqual(state.carry);
  });

  it("takes the strata first, and then the count of `more`", () => {
    const keys = Array.from({ length: 50 }, (_, i) => `k${i}`);
    const strata = (key: string): string[] => [String(Number(key.slice(1)) % 10)];
    const sample = strataSample(keys, strata, (picked) => 15 - picked, 3);
    expect(sample).toHaveLength(15);
    expect(new Set(sample.slice(0, 10).flatMap(strata)).size).toBe(10);
    expect(strataSample(keys, strata, () => -5, 3)).toHaveLength(10);
  });
});
