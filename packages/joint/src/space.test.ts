import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkSpace, configId, enumerateSpace, spaceSize, splitConfig } from "@mark1russell7/layout-contract";
import { iterEntries, iterPlanPairs, laneEntries, LANE_CAP, LANE_CLEARANCE, LANE_SPACE } from "./lanes.ts";
import { PACK_ENTRIES, ROUTERS } from "./runner.ts";
import { BENCH_ADAPTER, BENCH_SPACE_VERSION, benchPackSpace, configLabel, configRun, JOINT_ENGINE, JOINT_SPACE, jointSpace, LANE_STAGE, namedId, spaceFingerprint, spaceStamp } from "./space.ts";
import { runStamp } from "./shard-run.ts";

describe("the joint space of the sweep", () => {
  it("has the fingerprint of its version, so a change of the space gets a new version (L133)", () => {
    // A change of JOINT_SPACE fails this test. Then change BENCH_SPACE_VERSION and this pair together, so that the change starts a new epoch.
    expect([BENCH_SPACE_VERSION, spaceFingerprint(JOINT_SPACE)]).toEqual(["bench-3", "5ec4b3fc987314cf"]);
    // A space with one pack entry fewer, as before PR 157, has another fingerprint.
    const pack = benchPackSpace();
    const fewer = { ...pack, stages: [{ ...pack.stages[0]!, options: pack.stages[0]!.options.slice(1) }] };
    expect(spaceFingerprint(jointSpace(fewer))).not.toBe(spaceFingerprint(JOINT_SPACE));
    expect(spaceFingerprint(jointSpace())).toBe(spaceFingerprint(JOINT_SPACE));
  });

  it("gives two spaces of one version two stamps, so a record of another space does not join a run", () => {
    const pack = benchPackSpace();
    const fewer = jointSpace({ ...pack, stages: [{ ...pack.stages[0]!, options: pack.stages[0]!.options.slice(1) }] });
    const [now, before] = [spaceStamp(), spaceStamp(fewer)];
    expect(now).toBe(`${BENCH_SPACE_VERSION}#${spaceFingerprint(JOINT_SPACE)}`);
    expect(before.split("#")[0]).toBe(BENCH_SPACE_VERSION);
    expect(runStamp({ corpus: "joint-v2", space: before })).not.toBe(runStamp({ corpus: "joint-v2", space: now }));
  });

  it("is in the stamp of the bench, and not only the version of the space", () => {
    // The script starts a run when it loads, so this test reads its text.
    const script = readFileSync(new URL("../scripts/bench.ts", import.meta.url), "utf8");
    expect(script).toMatch(/space: spaceStamp\(\)/);
    expect(script).not.toMatch(/space: BENCH_SPACE_VERSION/);
  });

  it("has no break, and the stages of the two parts and the stage of the lanes", () => {
    expect(checkSpace(JOINT_SPACE)).toEqual([]);
    expect(JOINT_SPACE.engine).toBe(JOINT_ENGINE);
    expect(JOINT_SPACE.stages.map((s) => s.name)).toEqual(["packing.entry", "highways.router", "lanes.mode"]);
    expect(JOINT_SPACE.stages[0]!.options).toHaveLength(PACK_ENTRIES.length);
    expect(JOINT_SPACE.stages[1]!.options).toHaveLength(ROUTERS.length);
  });

  it("has a named config for each pair of the bench, each lane pair of L13 and each iteration pair of L11", () => {
    const named = Object.keys(JOINT_SPACE.named ?? {});
    expect(named).toHaveLength(PACK_ENTRIES.length * ROUTERS.length + laneEntries().length + iterEntries().length);
    expect(named).toHaveLength(336);
    expect(named).toContain("rows-graph-bfs+portfolio");
    expect(named).toContain("rows+steiner");
    expect(named).toContain("select+interchanges");
    expect(named).toContain("lanes-iter2.rows.corners+corners");
    expect(named).toContain("rows+portfolio");
    expect(named).toContain("lanes-sides.maxrects-cp.corners+corners");
    expect(named).toContain("lanes-sides2.select.portfolio+portfolio");
  });

  it("has no lane config when the part of the joint options has no lane modes, so the space has no break", () => {
    const other = jointSpace(undefined, undefined, { schema: "strategy-space/1", engine: "other", version: "1", stages: [{ name: "x", optional: true, options: [{ id: "a", params: [] }] }] });
    expect(checkSpace(other)).toEqual([]);
    expect(Object.keys(other.named ?? {})).toHaveLength(PACK_ENTRIES.length * ROUTERS.length);
  });

  it("refuses a name that is only a member of each object", () => {
    for (const name of ["constructor", "toString", "hasOwnProperty", "__proto__"]) expect(() => namedId(name)).toThrow(RangeError);
  });

  it("gives the size of the grid: 300 pairs times (1 + 2 lane options with 4 params + the option iter with 1 param)", () => {
    const pairs = BigInt(PACK_ENTRIES.length * ROUTERS.length);
    expect(spaceSize(JOINT_SPACE, { levels: 1 })).toEqual({ base: pairs * 4n, meta: 0n });
    expect(spaceSize(JOINT_SPACE, { levels: 2 }).base).toBe(pairs * (1n + 2n * 16n + 2n));
    expect(spaceSize(JOINT_SPACE, { levels: 3 }).base).toBe(pairs * (1n + 2n * 81n + 3n));
    expect(spaceSize(JOINT_SPACE, { levels: 3 }).base).toBe(49800n);
  });

  it("runs a named config as the pair of the bench, with the same pair id", () => {
    for (const name of ["rows+portfolio", "select+portfolio", "maxrects-cp+corners"]) {
      const run = configRun(JOINT_SPACE.named![name]!);
      expect(run.pair).toBe(name);
      expect(run.lane).toBeUndefined();
      expect(run.passes).toBe(0);
    }
    for (const lane of laneEntries()) {
      const name = `${lane.id}+${lane.router}`;
      const run = configRun(JOINT_SPACE.named![name]!);
      expect(run.pair).toBe(name);
      expect(run.passes).toBe(lane.variant.passes);
      expect(run.lane?.variant).toEqual(lane.variant);
      expect(run.lane?.options).toEqual({ clearance: LANE_CLEARANCE, space: LANE_SPACE, cap: LANE_CAP });
    }
    for (const it of iterEntries()) {
      const name = `${it.id}+${it.router}`;
      const run = configRun(JOINT_SPACE.named![name]!);
      expect(run.pair).toBe(name);
      expect(run.iter).toEqual(it);
      expect(run.lane).toBeUndefined();
      expect(run.rounds).toBe(it.variant.rounds);
      expect(iterPlanPairs([run.iter!])).toBe(3 * it.variant.rounds);
    }
  });

  it("gives a lane config with other params another pair id and another config id", () => {
    const base = JOINT_SPACE.named!["lanes-sides.maxrects-cp.corners+corners"]!;
    const other = { ...base, stages: { ...base.stages, [LANE_STAGE]: { option: "sides", params: { passes: 1, clearance: 7, space: 4, cap: 8 } } } };
    expect(configId(JOINT_SPACE, other)).not.toBe(configId(JOINT_SPACE, base));
    expect(configRun(other).lane?.options).toEqual({ clearance: 7, space: 4, cap: 8 });
    // The lane id of a config with other params has the first 8 digits of its config id.
    expect(configRun(other).pair).toBe(`lanes-sides-${configId(JOINT_SPACE, other).slice(0, 8)}.maxrects-cp.corners+corners`);
    expect(configRun(other).lane?.variant.mode).toBe("sides");
  });

  it("gives a sample of configs that the runner can run, and the same sample for the same seed", () => {
    const a = enumerateSpace(JOINT_SPACE, { mode: "sample", n: 40, seed: 20261028 });
    const b = enumerateSpace(JOINT_SPACE, { mode: "sample", n: 40, seed: 20261028 });
    expect(a.map((c) => configId(JOINT_SPACE, c))).toEqual(b.map((c) => configId(JOINT_SPACE, c)));
    for (const c of a) {
      const run = configRun(c);
      expect(PACK_ENTRIES.map((e) => e.id)).toContain(run.pack);
      expect(ROUTERS).toContain(run.router);
    }
    expect(new Set(a.map((c) => c.stages[LANE_STAGE]?.option ?? "none")).size).toBeGreaterThan(1);
  });

  it("splits a joint config into the configs of the two engines", () => {
    const c = JOINT_SPACE.named!["rows+portfolio"]!;
    expect(splitConfig(c, "packing").stages).toEqual({ entry: { option: "rows" } });
    expect(BENCH_ADAPTER.router(c)).toBe("portfolio");
    expect(namedId("rows+portfolio")).toMatch(/^[0-9a-f]{16}$/);
    expect(configLabel(c)).toBe("rows+portfolio");
    expect(configLabel(JOINT_SPACE.named!["lanes-iter3.select.portfolio+portfolio"]!)).toBe("select+portfolio iter r3");
    expect(configLabel(JOINT_SPACE.named!["lanes-sides2.select.portfolio+portfolio"]!)).toBe("select+portfolio sides p2 c5 s4 k8");
  });
});
