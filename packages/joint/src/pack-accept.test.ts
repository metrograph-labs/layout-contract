// The draw of a night reads which inputs a config packs, so most of the new configs give a score and not a skip.
import { configId, enumerateSpace, type LayoutInput, type StrategyConfig } from "@mark1russell7/layout-contract";
import { mean } from "@mark1russell7/rigor-statistics";
import { beforeAll, describe, expect, it } from "vitest";
import { jointCorpus, SET_V2 } from "./corpus.ts";
import { emptyState, planRound1 } from "./night.ts";
import { optionCounts } from "./option-floor.ts";
import { acceptedShare, acceptLine, packProbes, PROBE_BOXES, refusedOptions } from "./pack-accept.ts";
import { PACK_ENTRIES, packEntry, packInputOf } from "./runner.ts";
import { configRun, JOINT_SPACE } from "./space.ts";
import { sweepSpace } from "./sweep-space.ts";
import { sampleConfigs, type SweepInput } from "./sweep.ts";

const ENGINES = sweepSpace("engines");
const SEED = 20261230;
const { inputs, manifest } = jointCorpus(SET_V2, { seeds: [1] });
const accepts = acceptedShare(packProbes(inputs), ENGINES);

/** This function tells if the packer of a config packs a whole input. */
function packsWhole(config: StrategyConfig, input: LayoutInput): boolean {
  const run = configRun(config, ENGINES);
  try {
    packEntry(run.packEntry ?? PACK_ENTRIES.find((e) => e.id === run.pack)!, packInputOf(input), input.seed ?? 0);
    return true;
  } catch {
    return false;
  }
}

describe("the probe of a config", () => {
  it("has the container and the obstacles of its input, with the first boxes", () => {
    const probes = packProbes(inputs);
    expect(probes.length).toBe(inputs.length);
    for (const [i, { pack }] of probes.entries()) {
      const whole = packInputOf(inputs[i]!);
      expect(pack.items.length).toBe(Math.min(PROBE_BOXES, whole.items.length));
      expect({ ...pack, items: [] }).toEqual({ ...whole, items: [] });
    }
  });

  it("gives the share 1 for each named config of the bench", () => {
    const bench = acceptedShare(packProbes(inputs), JOINT_SPACE);
    const named = new Map(Object.values(JOINT_SPACE.named ?? {}).map((config) => [configRun(config, JOINT_SPACE).pack, config]));
    expect(named.size).toBeGreaterThan(10);
    expect([...named].filter(([, config]) => bench(config) !== 1).map(([pack]) => pack)).toEqual([]);
  });

  it("gives the answer of the whole run for an input with few boxes", { timeout: 60_000 }, () => {
    // The smallest inputs keep the whole runs short.
    const small = [...inputs].sort((a, b) => a.boxes.length - b.boxes.length).slice(0, 4);
    const configs = sampleConfigs({ n: 24, seed: SEED, known: new Set() }, ENGINES);
    const pairs = configs.flatMap((config) => small.map((input) => ({ id: `${configId(ENGINES, config)} on ${input.id}`, whole: packsWhole(config, input), probe: acceptedShare(packProbes([input]), ENGINES)(config) === 1 })));
    expect(new Set(pairs.map((p) => p.whole))).toEqual(new Set([true, false]));
    expect(pairs.filter((p) => p.whole !== p.probe)).toEqual([]);
  });

  it("packs the probes one time for all the configs of a packer", () => {
    let packs = 0;
    const [first] = packProbes(inputs);
    const probe = { seed: first!.seed, get pack() { return packs++, first!.pack; } };
    const share = acceptedShare([probe], JOINT_SPACE);
    const rows = Object.values(JOINT_SPACE.named ?? {}).filter((config) => configRun(config, JOINT_SPACE).pack === "rows");
    expect(rows.length).toBeGreaterThan(1);
    expect([new Set(rows.map(share)), packs]).toEqual([new Set([1]), 1]);
  });

  it("refuses an empty list of probes", () => {
    expect(() => acceptedShare([], ENGINES)).toThrow(new RangeError("The share of the inputs that a config packs needs one probe or more."));
  });

  it("names the options that refuse each input, also when an earlier night has configs of them", { timeout: 60_000 }, () => {
    const rows = optionCounts([], ENGINES).filter((r) => r.stage === "packing.placement" && (r.option.startsWith("circle") || r.option === "maxrects"));
    const refused = refusedOptions(rows, ENGINES, accepts);
    // The corpus has only rectangles, so a packer for circles packs nothing.
    expect([...refused].sort()).toEqual(["packing.placement=circle-quasi-physical", "packing.placement=circle-threshold"]);
    expect(rows.length).toBe(3);
    expect(refusedOptions(rows.map((r) => ({ ...r, count: 1 })), ENGINES, accepts)).toEqual(refused);
    expect(refusedOptions(rows, ENGINES, () => 1).size).toBe(0);
    // A config of the epoch that packs an input shows that a rare option is not refused, and a config that packs nothing does not.
    const [rare, other] = enumerateSpace(ENGINES, { mode: "sample", n: 2, seed: 2, fixed: { "packing.placement": "circle-threshold" }, draw: "walk" });
    const id = configId(ENGINES, rare!);
    const onlyRare = (config: StrategyConfig): number => (configId(ENGINES, config) === id ? 0.01 : accepts(config));
    expect([...refusedOptions(rows, ENGINES, onlyRare, [other!, rare!])]).toEqual(["packing.placement=circle-quasi-physical"]);
    expect(refusedOptions(rows, ENGINES, onlyRare, [other!])).toEqual(refused);
  });

  it("gives the line of the log", () => {
    expect(acceptLine([])).toBe("The round has no new config.");
    expect(acceptLine([1, 0.5])).toBe("The 2 new configs of the round pack 75% of the inputs of the screen on average, by the probe. 1 of them pack each input.");
  });
});

describe("the draw with the share of the packed inputs", () => {
  const base = { n: 40, seed: SEED, known: new Set<string>() };
  let plain: number[];
  let weighted: number[];
  beforeAll(() => {
    plain = sampleConfigs(base, ENGINES).map(accepts);
    weighted = sampleConfigs({ ...base, accepts }, ENGINES).map(accepts);
  }, 60_000);

  it("takes no config that packs no input, and doubles the mean share", () => {
    expect(plain.filter((share) => share === 0).length).toBeGreaterThan(0);
    expect(weighted.length).toBe(base.n);
    expect(weighted.filter((share) => share === 0)).toEqual([]);
    expect(mean(weighted)).toBeGreaterThan(2 * mean(plain));
  });

  it("changes nothing when each config has the share 1, and refuses a share outside 0 to 1", () => {
    const ids = (configs: readonly StrategyConfig[]): string[] => configs.map((c) => configId(ENGINES, c));
    expect(ids(sampleConfigs({ ...base, n: 10, accepts: () => 1 }, ENGINES))).toEqual(ids(sampleConfigs({ ...base, n: 10 }, ENGINES)));
    expect(sampleConfigs({ ...base, n: 10, accepts: () => 0 }, ENGINES)).toEqual([]);
    for (const share of [-0.1, 1.1, Number.NaN]) expect(() => sampleConfigs({ ...base, n: 1, accepts: () => share }, ENGINES)).toThrow(RangeError);
  });

  it("stops on a bad share of a config that the stratum draws", () => {
    // The pool has one config, so the stratum draws a config with its target option. That config is the second call.
    let calls = 0;
    const accepts = (): number => (calls++ === 0 ? 1 : Number.NaN);
    expect(() => sampleConfigs({ n: 1, oversample: 1, seed: SEED, known: new Set(), stratum: { share: 1, floors: { "packing.entry": 1 } }, accepts }, JOINT_SPACE)).toThrow(/from 0 to 1, not NaN/);
    expect(calls).toBe(2);
  });

  it("keeps an option of the stratum when some of its configs pack no input", () => {
    // One config in 4 packs, whatever its options are. The pool is small, so the stratum draws most of the options.
    const some = (config: StrategyConfig): number => ("0123".includes(configId(JOINT_SPACE, config)[0]!) ? 1 : 0);
    const out = sampleConfigs({ n: 10, oversample: 1, seed: SEED, known: new Set(), stratum: { share: 1, floors: { "packing.entry": 1 } }, accepts: some }, JOINT_SPACE);
    // Each pick takes the next option with no config, so no option comes two times.
    expect(new Set(out.map((config) => configRun(config, JOINT_SPACE).pack)).size).toBe(10);
  });

  it("goes into the plan of round 1", { timeout: 60_000 }, () => {
    const sweep: SweepInput[] = inputs.map((input, i) => ({ id: manifest.inputs[i]!.id, hash: manifest.inputs[i]!.hash, spec: manifest.inputs[i]!.id, kind: "cards", seed: 1, stress: false, boxes: input.boxes.length, edges: input.edges?.length ?? 0 }));
    const date = "2026-12-30";
    const state = emptyState("test", "test", sweep, JOINT_SPACE, date);
    // The function takes only the configs with the packer `rows`.
    const onlyRows = (config: StrategyConfig): number => (configRun(config, JOINT_SPACE).pack === "rows" ? 1 : 0);
    planRound1(state, sweep, { target: 60_000, maxShards: 20, maxConfigs: 12, date, space: JOINT_SPACE, accepts: onlyRows });
    const fresh = Object.values(state.configs).filter((c) => c.status === "screened");
    expect(fresh.length).toBeGreaterThan(0);
    expect(new Set(fresh.map((c) => configRun(c.config, JOINT_SPACE).pack))).toEqual(new Set(["rows"]));
  });
});
