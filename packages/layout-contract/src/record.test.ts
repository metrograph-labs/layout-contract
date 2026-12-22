import { describe, expect, it } from "vitest";
import { carryRecord, checkLayoutRecord, parseLayoutRecord, type LayoutRecord, type RunEnv } from "./record.ts";

const env: RunEnv = { node: "v24.0.0", os: "linux", arch: "x64", runner: "ubuntu-latest", cpu: "AMD EPYC 7763", cpus: 4 };

const run: LayoutRecord = {
  schema: "layout-record/1",
  stage: "joint",
  step: "joint",
  strategy: "rows+corners",
  options: { pack: "rows" },
  corpus: "joint-v1",
  input: "joint-v1/p/s1",
  inputHash: "979d6f758b35b32e",
  set: "joint-v1",
  seed: 1,
  nodes: 3,
  edges: 2,
  measures: { "pack.fill": 0.5 },
  hard: { "pack.no-overlap": 0 },
  tolerance: { overlap: 0.001 },
  deterministic: true,
  ms: 1.8,
  msRuns: [1.7, 1.8, 1.9],
  outputHash: "3fce85d3fce85d00",
  env,
  commit: "3fce85d",
};

const skipped: LayoutRecord = { ...run, measures: {}, hard: {}, deterministic: null, ms: 0, skipped: "error: no" };

/** This function gives the record as one line of JSON Lines gives it back. */
const line = (record: unknown): unknown => JSON.parse(JSON.stringify(record));

describe("the numbers of a record", () => {
  const problems = (patch: Record<string, unknown>): string[] => checkLayoutRecord(line({ ...run, ...patch }));
  /** JSON turns NaN and Infinity into null, so these values come from code, as a record goes through the check before it is written. */
  const raw = (patch: Record<string, unknown>): string[] => checkLayoutRecord({ ...run, ...patch });

  it("refuses a number that is not finite, in each number field", () => {
    for (const bad of [Number.NaN, Infinity, -Infinity]) {
      expect(raw({ ms: bad })).toEqual(["ms is not a finite number of 0 or more"]);
      expect(raw({ budgetMs: bad })).toEqual(["budgetMs is not a finite number of 0 or more"]);
      expect(raw({ msAtLeast: bad })).toEqual(["msAtLeast is not a finite number of 0 or more"]);
      expect(raw({ msRuns: [1, bad] })).toEqual(["msRuns is not a list of finite numbers of 0 or more"]);
      expect(raw({ measures: { a: bad } })).toEqual(["measures.a is not a finite number"]);
      expect(raw({ tolerance: { a: bad } })).toEqual(["tolerance.a is not a finite number"]);
      expect(raw({ hard: { a: bad } })).toEqual(["hard.a is not a finite number"]);
      expect(raw({ seed: bad })).toEqual(["seed is not a whole number"]);
      expect(raw({ nodes: bad })).toEqual(["nodes is not a count"]);
      expect(raw({ edges: bad })).toEqual(["edges is not a count"]);
      expect(raw({ hardRule: bad })).toEqual(["hardRule is not a whole number of 1 or more"]);
      expect(raw({ env: { ...env, cpus: bad } })).toEqual(["env.cpus is not a count of 1 or more"]);
    }
  });

  it("refuses a count that is not a count, and a time below 0", () => {
    expect(problems({ nodes: 2.5 })).toEqual(["nodes is not a count"]);
    expect(problems({ nodes: -1 })).toEqual(["nodes is not a count"]);
    expect(problems({ edges: -1 })).toEqual(["edges is not a count"]);
    expect(problems({ seed: 1.5 })).toEqual(["seed is not a whole number"]);
    expect(problems({ ms: -1 })).toEqual(["ms is not a finite number of 0 or more"]);
    expect(problems({ msRuns: [-1] })).toEqual(["msRuns is not a list of finite numbers of 0 or more"]);
    expect(problems({ hardRule: 0 })).toEqual(["hardRule is not a whole number of 1 or more"]);
    expect(problems({ hardRule: 2.5 })).toEqual(["hardRule is not a whole number of 1 or more"]);
    expect(problems({ hard: { "pack.no-overlap": -1 } })).toEqual(["hard.pack.no-overlap is below 0"]);
    expect(problems({ env: { ...env, cpus: 0 } })).toEqual(["env.cpus is not a count of 1 or more"]);
    expect(problems({ env: { ...env, cpus: 1.5 } })).toEqual(["env.cpus is not a count of 1 or more"]);
  });

  it("keeps a good record and its edge values good", () => {
    expect(problems({})).toEqual([]);
    expect(problems({ ms: 0, nodes: 0, edges: 0, seed: -3, hardRule: 1, budgetMs: 0, msAtLeast: 0, msRuns: [0], hard: { a: 0 }, measures: { a: -2.5 } })).toEqual([]);
    expect(checkLayoutRecord(line(skipped))).toEqual([]);
  });
});

describe("parseLayoutRecord", () => {
  it("reads a run record with a boolean deterministic", () => {
    expect(checkLayoutRecord(line(run))).toEqual([]);
    expect(parseLayoutRecord(line(run))).toEqual(run);
    expect(parseLayoutRecord(line({ ...run, deterministic: false })).deterministic).toBe(false);
  });

  it("reads a skipped record with deterministic null", () => {
    expect(checkLayoutRecord(line(skipped))).toEqual([]);
    expect(parseLayoutRecord(line(skipped))).toEqual(skipped);
  });

  it("reads an old skipped record with deterministic true, and gives null in its place", () => {
    const old = line({ ...skipped, deterministic: true });
    expect(checkLayoutRecord(old)).toEqual([]);
    const record = parseLayoutRecord(old);
    expect(record.deterministic).toBeNull();
    expect(record).toEqual(skipped);
    expect((old as LayoutRecord).deterministic).toBe(true);
  });

  it("keeps env.mode and env.context through a write and a read", () => {
    const timed: LayoutRecord = { ...run, env: { ...env, mode: "fresh", context: "ci --expose-gc" } };
    const record = parseLayoutRecord(line(timed));
    expect(record.env).toEqual({ ...env, mode: "fresh", context: "ci --expose-gc" });
    expect(record).toEqual(timed);
  });

  it("reads an env without mode and context", () => {
    expect(parseLayoutRecord(line(run)).env).toEqual(env);
  });

  it("keeps fields that the format does not know", () => {
    const extra = { ...line(run) as object, screen: { id: "t", rows: 2 } };
    expect(parseLayoutRecord(extra)).toEqual(extra);
  });

  it("keeps the trace of the stages", () => {
    const traced: LayoutRecord = { ...run, trace: [{ id: "trunk", ms: 0.4, measures: { "move.powerEdge": 2 } }, { id: "plug" }] };
    expect(checkLayoutRecord(line(traced))).toEqual([]);
    expect(parseLayoutRecord(line(traced)).trace).toEqual(traced.trace);
  });

  it("refuses a trace that is not a list of stages", () => {
    expect(checkLayoutRecord({ ...run, trace: { id: "t" } })).toEqual(["trace is not a list"]);
    expect(checkLayoutRecord({ ...run, trace: [null, { ms: "1", measures: 3 }] })).toEqual([
      "trace[0] is not an object",
      "trace[1].id is not a string",
      "trace[1].ms is not a number",
      "trace[1].measures is not an object",
    ]);
  });

  it("refuses a wrong type of deterministic", () => {
    expect(checkLayoutRecord(line({ ...run, deterministic: null }))).toEqual(["deterministic is not a boolean, and the record has no skipped"]);
    expect(checkLayoutRecord(line({ ...run, deterministic: "yes" }))).toEqual(["deterministic is not a boolean, and the record has no skipped"]);
    expect(checkLayoutRecord(line({ ...skipped, deterministic: 1 }))).toEqual(["deterministic of a skipped record is not null or a boolean"]);
    expect(() => parseLayoutRecord(line({ ...run, deterministic: null }))).toThrow(TypeError);
  });

  it("refuses a wrong type of env.mode, env.context and the other env fields", () => {
    expect(checkLayoutRecord(line({ ...run, env: { ...env, mode: 1 } }))).toEqual(["env.mode is not a string"]);
    expect(checkLayoutRecord(line({ ...run, env: { ...env, context: false } }))).toEqual(["env.context is not a string"]);
    expect(checkLayoutRecord(line({ ...run, env: { ...env, cpus: "4" } }))).toEqual(["env.cpus is not a number"]);
    expect(checkLayoutRecord(line({ ...run, env: "linux" }))).toEqual(["env is not an object"]);
    expect(() => parseLayoutRecord(line({ ...run, env: { ...env, mode: 1 } }))).toThrow(/env\.mode is not a string/);
  });

  it("refuses a wrong type of the other fields", () => {
    expect(checkLayoutRecord(null)).toEqual(["the record is not an object"]);
    expect(checkLayoutRecord([run])).toEqual(["the record is not an object"]);
    expect(checkLayoutRecord(line({ ...run, schema: "layout-record/2" }))).toEqual(["schema is not layout-record/1"]);
    expect(checkLayoutRecord(line({ ...run, stage: "draw" }))).toEqual(["stage is not pack, route or joint"]);
    expect(checkLayoutRecord(line({ ...run, seed: "1" }))).toEqual(["seed is not a number"]);
    expect(checkLayoutRecord(line({ ...run, strategy: 2 }))).toEqual(["strategy is not a string"]);
    expect(checkLayoutRecord(line({ ...run, skipped: 2 }))).toEqual(["skipped is not a string"]);
    expect(checkLayoutRecord(line({ ...run, options: [] }))).toEqual(["options is not an object"]);
    expect(checkLayoutRecord(line({ ...run, measures: { "pack.fill": "0.5" } }))).toEqual(["measures.pack.fill is not a number"]);
    expect(checkLayoutRecord(line({ ...run, hard: 0 }))).toEqual(["hard is not an object"]);
    expect(checkLayoutRecord(line({ ...run, tolerance: { overlap: "x" } }))).toEqual(["tolerance.overlap is not a number"]);
    expect(checkLayoutRecord(line({ ...run, shapes: ["hexagon"] }))).toEqual(["shapes is not a list of shape kinds"]);
    expect(checkLayoutRecord(line({ ...run, msRuns: [1, "2"] }))).toEqual(["msRuns is not a list of numbers"]);
    expect(checkLayoutRecord(line({ ...run, oneRun: 1 }))).toEqual(["oneRun is not a boolean"]);
    expect(checkLayoutRecord(line({ ...run, budgetMs: "30000" }))).toEqual(["budgetMs is not a number"]);
    expect(checkLayoutRecord(line({ ...run, msAtLeast: "30000" }))).toEqual(["msAtLeast is not a number"]);
    expect(checkLayoutRecord(line({ ...run, because: "a@10" }))).toEqual(["because is not a list of strings"]);
    expect(checkLayoutRecord(line({ ...run, because: ["a@10", 2] }))).toEqual(["because is not a list of strings"]);
  });

  it("accepts null on a one-run record only", () => {
    expect(checkLayoutRecord(line({ ...run, oneRun: true, deterministic: null }))).toEqual([]);
    const refused = ["deterministic is not a boolean, and the record has no skipped"];
    expect(checkLayoutRecord(line({ ...run, oneRun: false, deterministic: null }))).toEqual(refused);
    expect(checkLayoutRecord(line({ ...run, deterministic: null }))).toEqual(refused);
    expect(checkLayoutRecord(line({ ...run, oneRun: true, deterministic: "yes" }))).toEqual(refused);
  });

  it("reads the bytes of a pass, a baseline arm and the choice of a control", () => {
    const baseline = { commit: "abcdef0", ms: 2, msRuns: [2, 2.5], ratio: 0.9, sameOutput: true };
    const full = line({ ...run, allocBytes: 4096, baseline, choice: { member: "rows", width: 320 } });
    expect(checkLayoutRecord(full)).toEqual([]);
    expect(parseLayoutRecord(full).baseline).toEqual(baseline);
    expect(checkLayoutRecord(line({ ...run, allocBytes: 0, choice: {} }))).toEqual([]);
    const bad = "is not a number of 0 or more";
    expect(checkLayoutRecord(line({ ...run, allocBytes: -1 }))).toEqual([`allocBytes ${bad}`]);
    expect(checkLayoutRecord(line({ ...run, allocBytes: "4096" }))).toEqual([`allocBytes ${bad}`]);
    expect(checkLayoutRecord(line({ ...run, baseline: "abcdef0" }))).toEqual(["baseline is not an object"]);
    expect(checkLayoutRecord(line({ ...run, baseline: {} }))).toEqual(["baseline.commit is not a commit", `baseline.ms ${bad}`, `baseline.ratio ${bad}`, "baseline.msRuns is not a list of numbers", "baseline.sameOutput is not a boolean"]);
    expect(checkLayoutRecord(line({ ...run, baseline: { ...baseline, msRuns: [] } }))).toEqual(["baseline.msRuns is not a list of numbers"]);
    expect(checkLayoutRecord(line({ ...run, choice: ["rows"] }))).toEqual(["choice is not a map of strings and numbers"]);
    expect(checkLayoutRecord(line({ ...run, choice: { width: null } }))).toEqual(["choice is not a map of strings and numbers"]);
  });

  it("accepts the fields of a wall budget", () => {
    expect(checkLayoutRecord(line({ ...run, oneRun: true }))).toEqual([]);
    expect(checkLayoutRecord(line({ ...run, oneRun: false }))).toEqual([]);
    expect(checkLayoutRecord(line({ ...run, measures: {}, deterministic: null, skipped: "over budget", budgetMs: 30000, msAtLeast: 30000 }))).toEqual([]);
    expect(checkLayoutRecord(line({ ...run, measures: {}, deterministic: null, skipped: "not run", budgetMs: 30000, because: ["a@10", "b@10"] }))).toEqual([]);
  });
});

describe("carried", () => {
  const from = { packing: "0.10.2", highways: "0.15.0" };
  const to = { packing: "0.10.5", highways: "0.15.2" };
  const fingerprints = { rows: "0123456789abcdef", corners: "fedcba9876543210" };
  const carried = { from, to, fingerprints, run: "42428038369" };

  it("accepts a record with the facts of a carry", () => {
    expect(checkLayoutRecord(JSON.parse(JSON.stringify({ ...run, carried })))).toEqual([]);
    const { run: _run, ...noRun } = carried;
    expect(checkLayoutRecord({ ...run, carried: noRun })).toEqual([]);
  });

  it("refuses each bad form of the facts of a carry", () => {
    expect(checkLayoutRecord({ ...run, carried: "yes" })).toEqual(["carried is not an object"]);
    expect(checkLayoutRecord({ ...run, carried: { ...carried, from: { packing: 10 } } })).toEqual(["carried.from is not a map of strings"]);
    expect(checkLayoutRecord({ ...run, carried: { ...carried, to: [] } })).toEqual(["carried.to is not a map of strings"]);
    expect(checkLayoutRecord({ ...run, carried: { ...carried, run: 1 } })).toEqual(["carried.run is not a string"]);
    expect(checkLayoutRecord({ ...run, carried: { ...carried, to: { packing: "0.10.5" } } })).toEqual(["carried.from and carried.to do not name the same engines"]);
    expect(checkLayoutRecord({ ...run, carried: { ...carried, from: {}, to: {} } })).toEqual(["carried.from and carried.to do not name the same engines"]);
    expect(checkLayoutRecord({ ...run, carried: { ...carried, to: from } })).toEqual(["carried.to has no other version than carried.from"]);
    expect(checkLayoutRecord({ ...run, carried: { ...carried, fingerprints: {} } })).toEqual(["carried.fingerprints is empty"]);
    expect(checkLayoutRecord({ ...skipped, carried })).toEqual(["a skipped record has carried"]);
  });

  it("carries a record, and a second carry keeps the versions and the run of the measure", () => {
    const once = carryRecord(run, { from, to, fingerprints, run: "42428038369" });
    expect(once).toEqual({ ...run, carried });
    expect(checkLayoutRecord(once)).toEqual([]);
    const next = { packing: "0.10.6", highways: "0.15.2" };
    const twice = carryRecord(once, { from: to, to: next, fingerprints, run: "42500000000" });
    expect(twice.carried).toEqual({ from, to: next, fingerprints, run: "42428038369" });
    expect(twice.measures).toBe(run.measures);
    expect(twice.outputHash).toBe(run.outputHash);
  });

  it("refuses a skipped record, a first carry with no from, and a carry with no change of version", () => {
    expect(() => carryRecord(skipped, { from, to, fingerprints })).toThrow(/is skipped, so a run measures it again/);
    expect(() => carryRecord(run, { to, fingerprints })).toThrow(/has no carried.from/);
    expect(() => carryRecord(run, { from, to: from, fingerprints })).toThrow(/carried.to has no other version than carried.from/);
    expect(() => carryRecord(run, { from, to: { packing: "0.10.5" }, fingerprints })).toThrow(/do not name the same engines/);
    expect(() => carryRecord(run, { from, to, fingerprints: {} })).toThrow(/carried.fingerprints is empty/);
  });

  describe("code (a carry over a change of the measure code)", () => {
    const code = { from: "ccf99ce0000000000000000000000000000000aa", to: "1c41dda0000000000000000000000000000000bb", audit: 120, upper: 0.0311 };

    it("accepts the same engine versions with code, and refuses them without code", () => {
      expect(checkLayoutRecord({ ...run, carried: { from, to: from, fingerprints, code } })).toEqual([]);
      expect(checkLayoutRecord({ ...run, carried: { ...carried, code } })).toEqual([]);
      expect(checkLayoutRecord({ ...run, carried: { from, to: from, fingerprints } })).toEqual(["carried.to has no other version than carried.from"]);
    });

    it("refuses a bad code", () => {
      const bad = (c: unknown): string[] => checkLayoutRecord({ ...run, carried: { from, to: from, fingerprints, code: c } });
      expect(bad("yes")).toEqual(["carried.code is not an object"]);
      expect(bad({ ...code, from: "" })).toEqual(["carried.code.from is not a commit"]);
      expect(bad({ ...code, to: 7 })).toEqual(["carried.code.to is not a commit"]);
      expect(bad({ ...code, to: code.from })).toEqual(["carried.code.to is the commit of carried.code.from"]);
      expect(bad({ ...code, audit: 0 })).toEqual(["carried.code.audit is not a count of 1 or more"]);
      expect(bad({ ...code, audit: 2.5 })).toEqual(["carried.code.audit is not a count of 1 or more"]);
      expect(bad({ ...code, upper: 0 })).toEqual(["carried.code.upper is not above 0 and at most 1"]);
      expect(bad({ ...code, upper: 1.01 })).toEqual(["carried.code.upper is not above 0 and at most 1"]);
      expect(bad({ ...code, upper: Number.NaN })).toEqual(["carried.code.upper is not above 0 and at most 1"]);
      expect(bad({ ...code, upper: 1 })).toEqual([]);
    });

    it("carries over a code change, and a later carry keeps the commit of the measure", () => {
      const once = carryRecord(run, { from, to: from, fingerprints, run: "42428038369", code });
      expect(once.carried).toEqual({ from, to: from, fingerprints, run: "42428038369", code });
      expect(checkLayoutRecord(once)).toEqual([]);
      const later = { from: code.to, to: "2d52eeb0000000000000000000000000000000cc", audit: 45, upper: 0.0787 };
      const twice = carryRecord(once, { from, to, fingerprints, run: "42500000000", code: later });
      expect(twice.carried?.code).toEqual({ ...later, from: code.from });
      // A later carry with no change of the code keeps the facts of the code change.
      const third = carryRecord(twice, { from: to, to: { packing: "0.10.6", highways: "0.15.2" }, fingerprints });
      expect(third.carried?.code).toEqual(twice.carried?.code);
      expect(() => carryRecord(run, { from, to: from, fingerprints, code: { ...code, upper: 0 } })).toThrow(/carried.code.upper is not above 0/);
    });
  });
});
