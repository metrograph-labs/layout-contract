// Each command of `scripts/sweep.ts` on a small fixture, each in its own process, with the flags of `sweep.yml` (roadmap item L85).
// The commands of `bench.ts` and `sensitivity.ts` that no job of a pull request starts also run here, on small inputs.
// `fit-cost.ts` also runs here, on the log of a few inputs.
// A crash at load time or in a command then fails the pull request, not the night. The night of 2026-11-02 failed in summarize on such a crash.
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { CARRY_PROBE_SCHEMA, packKey } from "./carry.ts";
import { CONFIG_COST, CONFIG_COST_ID } from "./config-cost.ts";
import { CONFIRM_GUARDS, CONFIRM_INCUMBENT, CONFIRM_ITER2, CONFIRM_ITER3, CONFIRM_PAIRS, CONFIRM_SEEDS } from "./confirm.ts";
import { jointCorpus, SET_V2 } from "./corpus.ts";
import { parseCostModel } from "./plan.ts";
import type { EpochStep } from "./epoch-step.ts";
import { NO_GATE_TODAY } from "./memory-gate.ts";
import type { SweepState } from "./night.ts";
import { PACK_ENTRIES, ROUTERS, runInput } from "./runner.ts";
import { PRIOR_PAIRS_FILE, shardEndFile } from "./shard-run.ts";
import { acceptedShare, packProbes } from "./pack-accept.ts";
import { pairId } from "./pair-id.ts";
import type { ConfigRun } from "./space.ts";
import { armWithNoPoint, spaceNameOf, sweepSpace } from "./sweep-space.ts";
import { BATCH_CONFIGS } from "./unit-run.ts";

const root = join(import.meta.dirname, "..");
const dir = mkdtempSync(join(tmpdir(), "sweep-commands-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** This function starts one command of a script in a new process, from the package folder, and gives its output. */
function start(script: string, args: readonly string[]): string {
  return execFileSync(process.execPath, [join(root, "scripts", script), ...args], { cwd: root, encoding: "utf8", env: { ...process.env, GITHUB_SHA: "" } });
}

/** The flags of the limits of a round in `sweep.yml`, with a budget, as on a night with an end time. */
const LIMITS = ["--max-shards", "2", "--target-minutes", "30", "--max-configs", "400", "--budget-minutes", "120", "--lanes", "3"];

/** This function gives the state in the folder of a round. */
function readNight(folder: string): SweepState {
  return JSON.parse(readFileSync(join(folder, "state.json"), "utf8")) as SweepState;
}

interface Plan {
  units: { id: string; input: string; cost: number; configs: string[] }[];
  shards: string[][];
  loads: number[];
}

/**
 * This function keeps each unit of 3 inputs of a plan, in one shard, so each run of the fixture takes less than a second.
 * The inputs are those with the most configs, and the cheapest of them. The sensitivity script needs inputs that each config shares.
 */
function trim(night: string): void {
  const file = join(dir, night, "plan.json");
  const plan = JSON.parse(readFileSync(file, "utf8")) as Plan;
  const byInput = new Map<string, { configs: Set<string>; cost: number }>();
  for (const u of plan.units) {
    const old = byInput.get(u.input) ?? { configs: new Set<string>(), cost: 0 };
    for (const c of u.configs) old.configs.add(c);
    byInput.set(u.input, { configs: old.configs, cost: old.cost + u.cost });
  }
  const chosen = [...byInput].sort(([, a], [, b]) => b.configs.size - a.configs.size || a.cost - b.cost).slice(0, 3).map(([id]) => id);
  const units = plan.units.filter((u) => chosen.includes(u.input));
  writeFileSync(file, JSON.stringify({ ...plan, units, shards: [units.map((u) => u.id)], loads: [units.reduce((s, u) => s + u.cost, 0)] }));
  writeFileSync(join(dir, night, "matrix.json"), "[0]");
}

/** This function runs one night as `sweep.yml` does: plan, run, race, run, summarize, and the check before the push. It gives the date that the check prints. */
function night(date: string, data: string, branch: string, extra: readonly string[] = []): string {
  const at = (name: string) => join(dir, date, name);
  start("sweep.ts", ["plan", "--data", data, "--out", at("night"), "--date", date, ...LIMITS, ...extra]);
  trim(join(date, "night"));
  start("sweep.ts", ["run", "--plan", at("night"), "--shard", "0", "--out", at("records1"), "--deadline-minutes", "90", "--hard-deadline-minutes", "100"]);
  start("sweep.ts", ["race", "--night", at("night"), "--records", at("records1"), "--out", at("night2"), ...LIMITS]);
  trim(join(date, "night2"));
  start("sweep.ts", ["run", "--plan", at("night2"), "--shard", "0", "--out", at("records2"), "--deadline-minutes", "90", "--hard-deadline-minutes", "100"]);
  start("sweep.ts", ["summarize", "--night", at("night2"), "--records", at("records2"), "--data", data, "--out", at("out"), "--run", "1"]);
  return start("next-night.ts", [at("out"), branch]).trim();
}

/** A unit of a plan of the memory gates: its input and its configs. */
interface MemoryUnit {
  readonly input: string;
  readonly configs: readonly string[];
}

/** This function gives lane configs of one pack and one router. Each has its own margins, so it has its own packs, graphs and routes. The first has the widest margins. */
function marginRuns(count: number, step: number): Record<string, ConfigRun> {
  const names = Array.from({ length: count }, (_, i) => `lanes-max-${i}`);
  return Object.fromEntries(
    names.map((name, i): [string, ConfigRun] => {
      const lane = { id: `${name}.rows.straight`, variant: { name, mode: "max" as const, passes: 1 }, pack: "rows", router: "straight", options: { clearance: 5, space: 12 - i * step, cap: 8 } };
      return [name, { pack: "rows", router: "straight", lane, pair: pairId(lane.id, "straight"), passes: 1, rounds: 0 }];
    }),
  );
}

/**
 * This function runs one shard with the command `run` and gives its live heap in MB, after a collection. The load of the machine does not change such a number.
 * Each unit has one list: the heap at its start, then the heap after each of its records. The last list has the heap at the end of the shard.
 */
function heapOfShard(name: string, runs: Readonly<Record<string, ConfigRun>>, units: readonly MemoryUnit[]): number[][] {
  const at = (file: string): string => join(dir, name, file);
  const planned = units.map((unit, i) => ({ id: `unit-${i}`, cost: 1, ...unit }));
  mkdirSync(at("night"), { recursive: true });
  writeFileSync(at("night/plan.json"), JSON.stringify({ round: 1, corpus: SET_V2, runs, units: planned, shards: [planned.map((u) => u.id)], loads: [units.length] }));
  // The command writes the shard file at the start of each unit and at the end of the shard.
  const probe = at("probe.mjs");
  writeFileSync(
    probe,
    `import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const units = [];
const live = () => (gc(), process.memoryUsage().heapUsed / 2 ** 20);
const { appendFileSync, writeFileSync } = fs;
fs.writeFileSync = (file, ...rest) => {
  writeFileSync(file, ...rest);
  if (String(file).endsWith("shard-1-0.json")) units.push([live()]);
};
fs.appendFileSync = (file, ...rest) => {
  appendFileSync(file, ...rest);
  if (String(file).endsWith("records-1-0.jsonl")) units.at(-1).push(live());
};
syncBuiltinESMExports();
process.on("exit", () => writeFileSync(${JSON.stringify(at("heap.json"))}, JSON.stringify(units)));
`,
  );
  execFileSync(process.execPath, ["--expose-gc", "--import", probe, join(root, "scripts", "sweep.ts"), "run", "--plan", at("night"), "--shard", "0", "--out", at("records")], { cwd: root, encoding: "utf8" });
  const heap = JSON.parse(readFileSync(at("heap.json"), "utf8")) as number[][];
  expect(heap.map((unit) => unit.length - 1)).toEqual([...units.map((u) => u.configs.length), 0]);
  return heap;
}

describe("the commands of the sweep script", () => {
  it("run does not keep more memory for a unit with two times the configs", { timeout: 180_000 }, () => {
    // One pack and one router with 1000 boxes and 500 edges. A config that comes later does not need more memory than the first configs.
    const input = "joint-v2/rect-grid.freeWidth.ellipse.none.nearIdentical.n1000.e-sparse.bundled.nested.fixed.sp-margin/s1";
    const runs = marginRuns(2 * BATCH_CONFIGS, 1);
    // The first unit fills the caches of the engines.
    const heap = heapOfShard("memory", runs, [1, BATCH_CONFIGS, 2 * BATCH_CONFIGS].map((count) => ({ input, configs: Object.keys(runs).slice(0, count) })));
    const least = Math.min(...heap.map((unit) => unit[0]!));
    const [, one, two] = heap.map((unit) => Math.max(...unit) - least);
    // The state of 4 configs is more than 10 MB, so the probe sees the state that a unit keeps.
    expect(one).toBeGreaterThan(10);
    expect(two! / one!, `growth ${one!.toFixed(1)} MB and ${two!.toFixed(1)} MB`).toBeLessThan(1.15);
  });

  it("run holds the same memory after 100 configs of a shard as after 10", { timeout: 180_000 }, () => {
    // Each unit has 10 new configs on an input of its own, so a cache with a key of a config or of an input also shows its growth.
    // The growth is 1.1 MB. It is 8.4 MB when the command keeps the 90 later runs.
    const runs = marginRuns(100, 0.1);
    const inputs = jointCorpus(SET_V2).manifest.inputs.map((entry) => entry.id).filter((id) => id.includes(".n100.") && id.includes(".e-")).slice(0, 10);
    expect(inputs).toHaveLength(10);
    const heap = heapOfShard("shard-memory", runs, inputs.map((input, i) => ({ input, configs: Object.keys(runs).slice(10 * i, 10 * (i + 1)) })));
    const [, ten, ...rest] = heap.map((unit) => unit[0]!);
    const hundred = rest.at(-1)!;
    expect(hundred - ten!, `${ten!.toFixed(1)} MB after 10 configs and ${hundred.toFixed(1)} MB after 100`).toBeLessThan(3);
  });

  it("keeps each record of a shard whose process fills its heap, and states the unit in progress", { timeout: 120_000 }, () => {
    const at = (name: string): string => join(dir, "heap", name);
    start("sweep.ts", ["plan", "--data", join(dir, "no-data"), "--out", at("night"), "--date", "2026-01-01", ...LIMITS]);
    trim(join("heap", "night"));
    const { units } = JSON.parse(readFileSync(at("night/plan.json"), "utf8")) as Plan;
    const first = units[0]!.configs.length;
    const kept = first + 1;
    // The fault: the child of the shard fills its heap when it makes the text of the second record of the second unit. The parent has no fault.
    // The fault does not start in a write, so a shard that keeps its records in the memory loses them.
    const fault = at("fault.mjs");
    writeFileSync(
      fault,
      `const stringify = JSON.stringify;
let records = 0;
const text = (value, ...rest) => {
  if (value?.options?.pair !== undefined && ++records > ${kept}) for (const full = []; ; ) full.push(new Array(1e5).fill(records));
  return stringify(value, ...rest);
};
if (process.argv.includes("--child")) JSON.stringify = text;
`,
    );
    const args = ["run", "--plan", at("night"), "--shard", "0", "--out", at("records"), "--deadline-minutes", "90", "--hard-deadline-minutes", "100"];
    const run = spawnSync(process.execPath, ["--max-old-space-size=300", "--import", fault, join(root, "scripts", "sweep.ts"), ...args], { cwd: root, encoding: "utf8", env: { ...process.env, GITHUB_SHA: "" } });
    expect(run.stderr).toContain("JavaScript heap out of memory");
    // The job fails, so the night is red. The step of the upload also runs after a failure.
    expect(run.status).toBeGreaterThan(0);
    const lines = readFileSync(at("records/records-1-0.jsonl"), "utf8").trimEnd().split("\n");
    const records = lines.map((line) => JSON.parse(line) as { strategy: string });
    expect(records).toHaveLength(kept);
    const left = units[1]!.configs.filter((c) => c !== records.at(-1)!.strategy);
    const end = JSON.parse(readFileSync(at("records/shard-1-0.json"), "utf8")) as { stopped: boolean; done: number; censored: { unit: string; configs: string[]; reason: string } };
    expect(end).toMatchObject({ stopped: true, done: 1, censored: { unit: units[1]!.id, reason: "child failed" } });
    expect([...end.censored.configs].sort()).toEqual([...left].sort());
  });

  it("plans a night on the space of the engines in an epoch of its own, or states the config that the space does not have", { timeout: 300_000 }, () => {
    const out = join(dir, "engines", "night");
    const plan = (...space: string[]): string => start("sweep.ts", ["plan", "--data", join(dir, "no-data"), "--out", out, "--date", "2026-01-01", ...LIMITS, ...space]);
    expect(() => plan("--space", "engine")).toThrow(/The space of a sweep is one of bench, engines, not "engine"/);
    if (armWithNoPoint(sweepSpace("engines")).length > 0) {
      expect(() => plan("--space", "engines")).toThrow(/The space "engines" has no config for .*so it cannot run a night/);
      expect(existsSync(out)).toBe(false);
      return;
    }
    plan("--space", "engines");
    const state = readNight(out);
    expect(spaceNameOf(state)).toBe("engines");
    // Each new config of the two rounds packs an input of the screen.
    const accepts = acceptedShare(packProbes(jointCorpus(SET_V2, { seeds: [1] }).inputs), sweepSpace("engines"));
    const sharesOfNew = (now: SweepState, before: readonly string[]): number[] => Object.entries(now.configs).filter(([id, c]) => c.status !== "baseline" && !before.includes(id)).map(([, c]) => accepts(c.config));
    const first = sharesOfNew(state, []);
    expect(first.length).toBeGreaterThan(0);
    expect(first).not.toContain(0);
    // The jobs of the night get no option of the space: the plan and the name of the epoch are enough.
    trim(join("engines", "night"));
    start("sweep.ts", ["run", "--plan", out, "--shard", "0", "--out", join(dir, "engines", "records1"), "--deadline-minutes", "90", "--hard-deadline-minutes", "100"]);
    // The trimmed units have almost no planned time, so the measured scale is a noise of this machine. A given scale gives round 2 the same budget on each run.
    start("sweep.ts", ["race", "--night", out, "--records", join(dir, "engines", "records1"), "--out", join(dir, "engines", "night2"), ...LIMITS, "--scale", "1.5"]);
    const second = sharesOfNew(readNight(join(dir, "engines", "night2")), Object.keys(state.configs));
    expect(second.length).toBeGreaterThan(0);
    expect(second).not.toContain(0);
    trim(join("engines", "night2"));
    start("sweep.ts", ["run", "--plan", join(dir, "engines", "night2"), "--shard", "0", "--out", join(dir, "engines", "records2"), "--deadline-minutes", "90", "--hard-deadline-minutes", "100"]);
    start("sweep.ts", ["summarize", "--night", join(dir, "engines", "night2"), "--records", join(dir, "engines", "records2"), "--data", join(dir, "no-data"), "--out", join(dir, "engines", "out"), "--run", "1"]);
    // The floors of the page have the stages of the engines, and not the stages of the bench parts.
    const page = readFileSync(join(dir, "engines", "out", "night.md"), "utf8");
    expect(page).toMatch(/^\| highways\.routing \| \d+ \|/m);
    expect(page).not.toContain("| packing.entry |");
    expect(page).toMatch(/^The table does not count these options, .*`packing\.placement=circle-threshold`/m);
    // The fit of the cost factors and the surrogate read the space from the epoch of the state.
    const end = join(dir, "engines", "out", "epochs", state.epoch, "state.json");
    // The plan has no runs here, so the script gives each run from the config of the state.
    const plans = join(dir, "engines", "plan-without-runs.json");
    writeFileSync(plans, JSON.stringify({ ...(JSON.parse(readFileSync(join(out, "plan.json"), "utf8")) as object), runs: undefined }));
    cpSync(join(dir, "engines", "records1"), join(dir, "engines", "artifacts", "sweep-records-1-0"), { recursive: true });
    start("fit-config-cost.ts", ["--records", join(dir, "engines", "artifacts"), "--state", end, "--plans", plans, "--run", "1", "--night", "2026-01-01", "--out", join(dir, "engines", "cost.json")]);
    expect(existsSync(join(dir, "engines", "cost.json"))).toBe(true);
    // The groups of the bench space give the level none to each config of the engines.
    start("sensitivity.ts", ["--state", end, "--draws", "20", "--json", join(dir, "engines", "sensitivity.json")]);
    const { groups } = JSON.parse(readFileSync(join(dir, "engines", "sensitivity.json"), "utf8")) as { groups: { name: string; levels: Record<string, number> }[] };
    for (const name of ["router", "pack"]) expect(Object.keys(groups.find((g) => g.name === name)!.levels).filter((level) => level !== "none").length).toBeGreaterThan(1);
    // The surrogate has no fit of this epoch. Two workflows read its two files, so the script gives the reason and no line for the trend, and it ends with success.
    for (const variant of ["blocks", "pairs"]) {
      const files = join(dir, "engines", `surrogate-${variant}`);
      expect(start("surrogate.ts", [end, join(root, "corpus", SET_V2, "corpus.json"), variant, files])).toMatch(/^No fit: .* has constraints, so it has no Sobol design/);
      expect(readFileSync(join(files, "surrogate.md"), "utf8")).toMatch(/^No fit: the space of the epoch .*_space-engines-\d+ has constraints/);
      expect(readFileSync(join(files, "surrogate.json"), "utf8")).toBe("");
    }
  });

  it("run two nights, the first on a new epoch and the second on the tree of the first", { timeout: 300_000 }, () => {
    // The assertions below name the stages of the bench space, so this test names its space. The test above has a night on the engines.
    const bench = ["--space", "bench"];
    const first = night("2026-01-01", join(dir, "no-data"), join(dir, "no-branch"), bench);
    expect(first).toBe("2026-01-01");
    const tree = join(dir, "2026-01-01", "out");
    expect(readFileSync(join(tree, "night.md"), "utf8")).toContain("# Sweep of 2026-01-01");
    // A night without shards of the cost model plans with the scale of the fit of the model. Each shard entry keeps the model.
    expect((JSON.parse(readFileSync(join(dir, "2026-01-01", "night", "plan.json"), "utf8")) as { scale: number }).scale).toBe(CONFIG_COST.scale);
    // The fixture has 3 inputs, so no config has each headline value. The page tells the reason, and the night goes on.
    expect(readFileSync(join(tree, "night.md"), "utf8")).toMatch(/^Efficacy maps: no map of this night\. efficacyMap: 0 configs /m);
    expect(readFileSync(join(tree, "night.md"), "utf8")).toMatch(/^Atlas: no atlas of this night\. jointAtlas: 0 configs /m);
    expect(readFileSync(join(tree, "night.md"), "utf8")).toMatch(/^Selector: no read of this night\. readSelector: 0 configs /m);
    // The first epoch has no epoch before it, so its page gives no expected length. Each stage of the space has a row.
    expect(readFileSync(join(tree, "night.md"), "utf8")).toMatch(/^Floor of each option, after 1 night of this epoch\. No earlier epoch gives a length/m);
    expect(readFileSync(join(tree, "night.md"), "utf8")).toMatch(/\| The stage reads \| Condition \|/);
    expect(readFileSync(join(tree, "night.md"), "utf8")).toMatch(/^The floors use the spread .* The configs of this epoch are too few for a new read\.$/m);
    for (const stage of ["packing.entry", "highways.router", "lanes.mode"]) expect(readFileSync(join(tree, "night.md"), "utf8")).toMatch(new RegExp(`^\\| ${stage.replace(".", "\\.")} \\| \\d+ \\| \\d+ of \\d+ \\|`, "m"));
    const index1 = JSON.parse(readFileSync(join(tree, "index.json"), "utf8")) as { latest: string };
    const state1 = JSON.parse(readFileSync(join(tree, "epochs", index1.latest, "state.json"), "utf8")) as { nights: { shards: { costModel?: string }[] }[] };
    expect(state1.nights[0]!.shards.map((s) => s.costModel)).toEqual([CONFIG_COST_ID, CONFIG_COST_ID]);
    // The first night has no history, so its claim has no score, and its page facts state that.
    const costOfFirst = JSON.parse(readFileSync(join(tree, "index.json"), "utf8")) as { epochs: Record<string, { cost: unknown }> };
    expect(costOfFirst.epochs[index1.latest]!.cost).toMatchObject({ jobMinutes: null, jobMinutesStatus: "no history", wallStatus: "no history", shards: null, budget: null, thin: false });

    // A kept record of an earlier night goes with the plan, because the job of the race has no data branch. A record of a config that the state does not have gives no value.
    const keptLine = JSON.stringify({ tag: "no reference", night: "2026-01-01", round: 1, record: { input: "no-input", strategy: "no-config", measures: {}, hard: {} } });
    writeFileSync(join(tree, "epochs", index1.latest, "no-reference.jsonl"), `${keptLine}\n`);

    // The second night reads the state of the first night, and the check compares its tree with the tree of the first night.
    const second = night("2026-01-02", tree, tree, bench);
    expect(second).toBe("2026-01-02");
    expect(readFileSync(join(dir, "2026-01-02", "night", "kept-earlier.jsonl"), "utf8")).toBe(`${keptLine}\n`);
    const page = readFileSync(join(dir, "2026-01-02", "out", "night.md"), "utf8");
    expect(page).toContain("Kept records that gave a value on this night: 0.");
    expect(page).toContain("Censored rows: 0.");
    expect(page).toContain("Rounds of this epoch where a backlog gave no fresh configs:");
    expect(page).toContain("pairs over the whole budget on");
    const index = JSON.parse(readFileSync(join(dir, "2026-01-02", "out", "index.json"), "utf8")) as { latest: string; epochs: Record<string, { nights: number }> };
    expect(index.epochs[index.latest]!.nights).toBe(2);
    expect(existsSync(join(dir, "2026-01-02", "out", "epochs", index.latest, "nights", "2026-01-01.json"))).toBe(true);

    // The check refuses the tree of the first night on a branch with 2 nights, because the push removes the second night.
    expect(() => start("next-night.ts", [tree, join(dir, "2026-01-02", "out")])).toThrow();

    // The sensitivity script reads the state of an epoch of the data branch.
    const state = join(dir, "2026-01-02", "out", "epochs", index.latest, "state.json");
    expect(start("sensitivity.ts", ["--state", state, "--draws", "20", "--seed", "1"])).toContain("|");

    // The first night of a new epoch measures the step. Here the old epoch has the same engines, so each ratio is 1.
    const old = index.latest.replace("packing-", "packing-old-");
    const data = join(dir, "old-tree");
    cpSync(join(dir, "2026-01-02", "out"), data, { recursive: true });
    renameSync(join(data, "epochs", index.latest), join(data, "epochs", old));
    const oldState = join(data, "epochs", old, "state.json");
    writeFileSync(oldState, JSON.stringify({ ...JSON.parse(readFileSync(oldState, "utf8")), epoch: old }));
    writeFileSync(join(data, "index.json"), JSON.stringify({ ...index, latest: old, epochs: { [old]: index.epochs[index.latest] } }));
    const out = join(dir, "step-out");
    start("sweep.ts", ["summarize", "--night", join(dir, "2026-01-02", "night2"), "--records", join(dir, "2026-01-02", "records2"), "--data", data, "--out", out, "--run", "1"]);
    const stepped = JSON.parse(readFileSync(join(out, "index.json"), "utf8")) as { epochs: Record<string, { step: EpochStep }> };
    const step = stepped.epochs[index.latest]!.step;
    // The same run states what the old epoch left open. The line is absent on the later nights of an epoch.
    expect(readFileSync(join(out, "night.md"), "utf8")).toContain(`The epoch \`${old}\` ended with `);
    expect(page).not.toContain("A new epoch carries no config and no age.");
    expect(step).toMatchObject({ from: old, dropped: { space: 0, input: 0, hash: 0, config: 0 } });
    expect(step.pairs).toBeGreaterThan(0);
    expect(step.metrics["joint.fill"]).toMatchObject({ median: 1, q10: 1, q90: 1 });

    // The first night of a new epoch opens the carry of the old epoch, and its race closes it. The fixture runs 3 inputs, so the arm has too few reads.
    const at = (name: string): string => join(dir, "carry", name);
    // The budget reads the measured speed of this computer. On a slow computer, the baseline arm takes all of a small budget, and no pair of the audit fits. So this night has many shards.
    const wide = ["--max-shards", "200", "--target-minutes", "30", "--max-configs", "4", "--budget-minutes", "12000", "--lanes", "3"];
    start("sweep.ts", ["plan", "--data", data, "--out", at("night"), "--date", "2026-01-03", ...wide, ...bench]);
    const planned = JSON.parse(readFileSync(at("night/state.json"), "utf8")) as { epoch: string; carry: { from: string; open: { audit: unknown[] } } };
    expect(planned.epoch).toBe(index.latest);
    expect(planned.carry.from).toBe(old);
    expect(planned.carry.open.audit.length).toBeGreaterThan(0);
    expect((JSON.parse(readFileSync(at("night/carry-state.json"), "utf8")) as { epoch: string; summary: unknown[] }).epoch).toBe(old);
    trim("carry/night");
    start("sweep.ts", ["run", "--plan", at("night"), "--shard", "0", "--out", at("records1"), "--deadline-minutes", "90", "--hard-deadline-minutes", "100"]);
    start("sweep.ts", ["race", "--night", at("night"), "--records", at("records1"), "--out", at("night2"), ...LIMITS]);
    const raced = JSON.parse(readFileSync(at("night2/state.json"), "utf8")) as { carry: unknown; nights: { carry: { from: string; status: string; baseline: { pairs: number; moved: number }; audit: { moved: number } } }[] };
    expect(raced.nights[0]!.carry).toMatchObject({ from: old, status: "no read", baseline: { pairs: 9, moved: 0 }, audit: { moved: 0 } });
    expect(raced.carry).not.toHaveProperty("open");
  });
});

describe("the command of the sweep script that reads the last gates", () => {
  it("gives the estimate as its first word, from the jobs of each gate", { timeout: 60_000 }, () => {
    const gates = join(dir, "gates");
    mkdirSync(gates);
    const jobs = [{ name: "probe", conclusion: "success", startedAt: "2026-11-04T00:00:00Z", completedAt: "2026-11-04T05:03:00Z" }];
    writeFileSync(join(gates, "1.json"), JSON.stringify({ headSha: "a", jobs }));
    const text = start("sweep.ts", ["gate-estimate", "--runs", gates, "--date", "2026-12-20"]);
    expect(text.split(" ")[0]).toBe("303");
    expect(text).toContain("1: longest job 303, 303 job minutes");
  });

  it("holds no time for the weekly gate on a day that is not a Sunday", { timeout: 60_000 }, () => {
    const text = start("sweep.ts", ["gate-estimate", "--runs", join(dir, "gates"), "--date", "2026-12-21"]);
    // The budget step takes the first word as the minutes, and it reads the word "fallback" as a thin budget.
    expect(text.trim()).toBe(`0 ${NO_GATE_TODAY}`);
    expect(text).not.toContain("fallback");
  });

  it("gives the fallback when the folder holds no gate", { timeout: 60_000 }, () => {
    const text = start("sweep.ts", ["gate-estimate", "--runs", join(dir, "no-gates"), "--date", "2026-12-20"]);
    expect(text.split(" ")[0]).toBe("360");
    expect(text).toContain("no gate with job times, so the fallback");
  });
});

describe("the commands of the bench script that the nightly gate starts", () => {
  it("plan the gate, probe a small input and examine the probe", { timeout: 120_000 }, () => {
    const at = (name: string) => join(dir, "bench", name);
    const groups = start("bench.ts", ["families"]);
    expect((JSON.parse(groups) as string[]).length).toBe(101);
    writeFileSync(join(dir, "groups.json"), groups);
    const jobs = JSON.parse(start("bench.ts", ["jobs", "--groups", join(dir, "groups.json"), "--modes", "bench-6144", "--repeats", "1", "--limits", "on"])) as { mode: string }[];
    expect(jobs.filter((j) => j.mode === "measure-6144")).toHaveLength(3);
    // The nightly gives the jobs with limits the probes of a refit after a change of the versions.
    const change = start("bench.ts", ["engine-change"]).trim();
    const auto = JSON.parse(start("bench.ts", ["jobs", "--groups", join(dir, "groups.json"), "--modes", "bench-6144", "--repeats", "1", "--limits", "on", "--limit-repeats", "auto"])) as { mode: string }[];
    expect(auto.filter((j) => j.mode === "measure-6144")).toHaveLength(change === "" ? 3 : 15);
    expect(start("bench.ts", ["plan", "--shards", "2", "--slice", "pr"])).not.toBe("");

    // The probe step of `memory-probe.yml` writes these files next to the output of the probe.
    const input = "joint-v2/edge-cases.empty.e-medium.random.none.free.sp-both/s2";
    start("bench.ts", ["probe", "--inputs", input, "--out", at("probes/1")]);
    for (const [name, text] of [["status.txt", "0"], ["input.txt", input], ["mode.txt", "bench-6144"]]) writeFileSync(at(`probes/1/${name}`), `${text}
`);
    writeFileSync(at("jobs.json"), JSON.stringify([{ input, mode: "bench-6144", repeat: 1 }]));
    expect(start("bench.ts", ["gate", "--probes", at("probes"), "--expected", at("jobs.json")])).toContain("gate: pass");
    expect(readFileSync(at("probes/gate.md"), "utf8")).toContain("### Memory gate: pass");
  });

  it("refit the limits from the probes of the inputs with limits", () => {
    // The gate step of `memory-probe.yml` starts the command refit on the downloaded probes: 5 of each input with limits.
    const at = (name: string) => join(dir, "refit", name);
    const engines = { node: "26.13.0", highways: "0.13.0", packing: "0.6.1" };
    const inputs = ["s1", "s2", "s3"].map((s) => `joint-v2/rect-grid.freeHeight.holes.none.bimodal.n1000.e-dense.hubs.none.free.sp-gap/${s}`);
    let k = 0;
    for (const input of inputs) {
      for (let r = 0; r < 5; r++) {
        const sub = at(`probes/${++k}`);
        mkdirSync(sub, { recursive: true });
        for (const [name, text] of [["status.txt", "0"], ["input.txt", input], ["mode.txt", "measure-6144"], ["probe.jsonl", JSON.stringify({ maxRss: 4400 })]] as const) writeFileSync(join(sub, name), `${text}\n`);
        writeFileSync(join(sub, "summary.jsonl"), JSON.stringify({ allocMb: 2_500_000 + r, liveMaxMb: 395 }) + "\n");
        writeFileSync(join(sub, "engines.json"), JSON.stringify(engines) + "\n");
      }
    }
    const head = "ef71e84000000000000000000000000000000000";
    expect(start("bench.ts", ["refit", "--probes", at("probes"), "--run", "7", "--url", "https://example.test/7", "--head", head, "--out", at("out")])).toContain("refit: valid.");
    const refit = JSON.parse(readFileSync(at("out/refit.json"), "utf8")) as { run: number; head: string; refused: string[]; data: { head: string; engines: unknown; probes: Record<string, { allocMb: number[] }> } };
    expect(refit).toMatchObject({ run: 7, head, refused: [], data: { head: "ef71e84", engines } });
    expect(Object.keys(refit.data.probes)).toEqual(inputs);
    expect(refit.data.probes[inputs[0]!]!.allocMb).toHaveLength(5);
    expect(readFileSync(at("out/refit.md"), "utf8")).toContain("### Refit of the memory limits");
  });
});

describe("the command of the bench script that the probe of a carry starts", () => {
  it("prints the engines of the lockfile of a commit as name@version", () => {
    // The probe job of `joint-bench.yml` gives this output to `pnpm add` (L147).
    const out = start("bench.ts", ["carry-engines", "--commit", "HEAD"]).trim();
    expect(out).toMatch(/^@mark1russell7\/packing@\d+\.\d+\.\d+ @mark1russell7\/highways@\d+\.\d+\.\d+$|^@mark1russell7\/highways@\d+\.\d+\.\d+ @mark1russell7\/packing@\d+\.\d+\.\d+$/);
  });
});

describe("the commands of the bench script that resume and carry a run", () => {
  // One small input of the corpus, with the record of one pair, as an earlier run wrote it.
  const id = "joint-v2/edge-cases.empty.e-medium.random.none.free.sp-both/s2";
  const corpus = jointCorpus(SET_V2);
  const at = corpus.manifest.inputs.findIndex((e) => e.id === id);
  const input = corpus.inputs[at]!;
  const record = runInput(input, corpus.manifest.inputs[at]!.cell, { packs: [PACK_ENTRIES.find((p) => p.id === "rows")!], routers: ["straight"] })[0]!;
  const pairLine = (stamp: string): string => `${JSON.stringify({ stamp, input: record.input, inputHash: input.hash, strategy: record.strategy, wallMs: 5 })}\n`;
  const earlier = (name: string, stamp: string): string => {
    const records = join(dir, name, "earlier");
    mkdirSync(records, { recursive: true });
    writeFileSync(join(records, "pairs-0.ndjson"), pairLine(stamp));
    writeFileSync(join(records, "records-0.jsonl"), `${JSON.stringify(record)}\n`);
    return records;
  };

  it("resume keeps the pair of the stamp of this code, and leaves out a pair of another stamp", { timeout: 120_000 }, () => {
    const records = earlier("resume", "0000000000000000");
    const left = join(dir, "resume", "left");
    const out = start("bench.ts", ["resume", "--records", records, "--out", left]);
    expect(out).toMatch(/^Stamp [0-9a-f]{16}: 0 of \d+ pairs kept\. Left out: 1 of another stamp,/m);
    expect(readFileSync(join(left, PRIOR_PAIRS_FILE), "utf8")).toBe("");
    // The line has the printed stamp now, so the pair stays.
    const stamp = /^Stamp ([0-9a-f]{16})/.exec(out)![1]!;
    const same = earlier("resume2", stamp);
    const kept = join(dir, "resume2", "kept");
    expect(start("bench.ts", ["resume", "--records", same, "--out", kept])).toMatch(/: 1 of \d+ pairs kept\. Left out: 0 of another stamp, 0 of another input or pair, 0 cut lines, 0 with no record\./);
    expect(readFileSync(join(kept, "prior-0.jsonl"), "utf8")).toBe(`${JSON.stringify(record)}\n`);
    expect(JSON.parse(readFileSync(join(kept, PRIOR_PAIRS_FILE), "utf8")) as { stamp: string }).toMatchObject({ stamp, input: record.input, strategy: record.strategy });
    // A resume without --out stops with an error.
    expect(() => start("bench.ts", ["resume", "--records", same])).toThrow();
  });

  it("carry keeps the records over two engine versions, and carry-audit passes on equal records and fails on another record", { timeout: 120_000 }, () => {
    const records = earlier("carry", "1111111111111111");
    const probe = (v: string): string => {
      const file = join(dir, "carry", `probe-${v}.json`);
      const engines = { packing: v, highways: v, "layout-contract": v };
      writeFileSync(file, JSON.stringify({ schema: CARRY_PROBE_SCHEMA, corpus: SET_V2, engines, packs: { [packKey("rows", record.input)]: "p" }, routers: { straight: "r" } }));
      return file;
    };
    const out = join(dir, "carry", "out");
    const printed = start("bench.ts", ["carry", "--records", records, "--from", probe("1.0.0"), "--to", probe("1.0.1"), "--from-commit", "HEAD", "--run", "7", "--out", out]);
    expect(printed).toContain("Carry from stamp 1111111111111111 to ");
    expect(printed).toContain("1 records, 1 carried (1 of them in the audit");
    const summary = JSON.parse(readFileSync(join(out, "carry.json"), "utf8")) as { records: number; audit: number; kept: number };
    expect([summary.records, summary.audit, summary.kept]).toEqual([1, 1, 0]);
    expect(readFileSync(join(out, PRIOR_PAIRS_FILE), "utf8")).toBe("");

    // The run measured the audit pair again. The same record passes: the audit form leaves out the carry and the times.
    const measured = join(dir, "carry", "measured");
    mkdirSync(measured, { recursive: true });
    writeFileSync(join(measured, "records-0.jsonl"), `${JSON.stringify(record)}\n`);
    const report = join(dir, "carry", "audit.json");
    expect(start("bench.ts", ["carry-audit", "--audit", join(out, "carry-audit.jsonl"), "--records", measured, "--out", report])).toContain("1 pairs, 0 with another record, 0 not measured");
    expect(JSON.parse(readFileSync(report, "utf8")) as { pairs: number }).toMatchObject({ pairs: 1 });
    writeFileSync(join(measured, "records-0.jsonl"), `${JSON.stringify({ ...record, hard: { ...record.hard, "pack.overlap": 5 } })}\n`);
    expect(() => start("bench.ts", ["carry-audit", "--audit", join(out, "carry-audit.jsonl"), "--records", measured])).toThrow();
  });
});

describe("the commands of the bench script on a run that stopped", () => {
  // The short run of `joint-bench.yml` with the inputs `pairs` and `slice`: 2 pairs on the inputs of the pull request.
  const short = ["--slice", "pr", "--pairs", "rows+corners"];
  const at = (name: string): string => join(dir, "stopped", name);
  const linesOf = (file: string): string[] => readFileSync(file, "utf8").split("\n").filter((line) => line !== "");
  const keysOf = (file: string): string[] => linesOf(file).map((line) => JSON.parse(line) as { input: string; strategy: string }).map((r) => `${r.input} ${r.strategy}`);
  const endOf = (folder: string): unknown => JSON.parse(linesOf(at(join(folder, shardEndFile(0)))).at(-1)!);

  it("run stops at its deadline, resume keeps its pairs, and the next run measures only the other pairs", { timeout: 120_000 }, () => {
    // One shard of 8 ends, and one run stops at its deadline before its first pair.
    start("bench.ts", ["run", ...short, "--shards", "8", "--shard", "0", "--out", at("records/first")]);
    expect(start("bench.ts", ["run", ...short, "--deadline-minutes", "0", "--out", at("records/late")])).toContain("stopped at the deadline of 0 minutes");
    const late = endOf("records/late") as { pairsMissing: number };
    expect(late).toMatchObject({ state: "ended", pairsDone: 0, stopped: true });
    const first = keysOf(at("records/first/records-0.jsonl"));
    expect(first.length).toBeGreaterThan(0);
    expect(first.length).toBeLessThan(late.pairsMissing);

    expect(start("bench.ts", ["resume", ...short, "--records", at("records"), "--out", at("prior")])).toContain(`${first.length} of ${late.pairsMissing} pairs kept.`);
    const prior = ["--prior", at(join("prior", PRIOR_PAIRS_FILE))];
    expect(start("bench.ts", ["plan", ...short, "--shards", "2", ...prior])).toContain(`${first.length} pairs of ${late.pairsMissing} have records. The plan holds only the missing pairs.`);

    // The second run ends with no missing pair. The two runs together have each pair one time.
    start("bench.ts", ["run", ...short, ...prior, "--out", at("next")]);
    expect(endOf("next")).toMatchObject({ state: "ended", pairsDone: late.pairsMissing - first.length, pairsMissing: 0, stopped: false });
    const all = [...first, ...keysOf(at("next/records-0.jsonl"))];
    expect(all).toHaveLength(late.pairsMissing);
    expect(new Set(all).size).toBe(all.length);

    // The margin set of a run reads the same pair files.
    const margins = JSON.parse(start("bench.ts", ["margins", "--slice", "pr", "--records", at("next"), "--run", "7", "--commit", "abc", "--engines", "packing=1.0.0,highways=2.0.0"])) as { specs: Record<string, number> };
    expect(margins).toMatchObject({ corpus: SET_V2, run: 7, commit: "abc", engines: { packing: "1.0.0", highways: "2.0.0" }, pairs: ["rows+corners", "rows+portfolio"] });
    expect(Object.keys(margins.specs).length).toBeGreaterThan(0);
  });

  it("carry-probe writes a probe that the command carry reads, with the engines of this process", { timeout: 60_000 }, () => {
    // Shard 1 has one input and no routers. The routers of shard 0 take 40 s, and `carry.test.ts` examines them on one input.
    const file = at("probe/1.json");
    expect(start("bench.ts", ["carry-probe", "--slice", "pr", "--shards", "30", "--shard", "1", "--out", file])).toContain(`Probe of shard 1 of 30: ${PACK_ENTRIES.length} pack probes, 0 routers`);
    const probe = JSON.parse(readFileSync(file, "utf8")) as { schema: string; engines: Record<string, string>; packs: Record<string, string> };
    expect(probe).toMatchObject({ schema: CARRY_PROBE_SCHEMA, corpus: SET_V2, routers: {} });
    expect(Object.keys(probe.engines).sort()).toEqual(["highways", "layout-contract", "packing"]);
    const input = Object.keys(probe.packs)[0]!.split("\n")[1]!;
    expect(Object.keys(probe.packs)).toEqual(PACK_ENTRIES.map((p) => packKey(p.id, input)));
    expect(() => start("bench.ts", ["carry-probe"])).toThrow();
  });

  it("analyze prints the claims of a run with a skeleton pair and an optimizer pair, and gives no decision for a part of the pairs", { timeout: 120_000 }, () => {
    // The job plan of the workflow takes a run of chosen pairs only with a pair budget, so the budget holds the two joint pairs too.
    const pairs = ["--slice", "pr", "--pairs", "lanes-skeleton.rows.corners+corners,lanes-optimize.rows.corners+corners", "--pair-budget", "5"];
    expect(start("bench.ts", ["run", ...pairs, "--out", at("skeleton")])).toMatch(/0 pairs missing, 0 over budget, 0 not run, 1 processes/);
    expect(start("bench.ts", ["analyze", "--slice", "pr", "--records", at("skeleton"), "--out", at("skeleton-report")])).toContain("Decision: The records give no decision.");
    const read = JSON.parse(readFileSync(at("skeleton-report/skeletons.json"), "utf8")) as { claims: { id: string; noRead?: true }[]; gains: { pair: string }[]; decision: string };
    expect(read.claims.map((c) => c.id)).toEqual(["K1", "K2", "K3", "K4", "K5", "K6", "K7", "K8", "K9"]);
    expect(read.gains.map((g) => g.pair)).toEqual(["lanes-skeleton.rows.corners+corners"]);
    expect(read.decision).toBe("no read");
    expect(readFileSync(at("skeleton-report/report.md"), "utf8")).toContain("### The predictions of the skeleton pairs");
    expect(readFileSync(at("skeleton-report/report.md"), "utf8")).toMatch(/\| lanes-optimize\.rows\.corners\+corners \| headline \| \d+ \| \d+\.\d+ \|/);
  });

  it("run goes on after a pair that fills the heap, and the record of that pair gives the cause", { timeout: 120_000 }, () => {
    // The fault: the child of the shard fills its heap when it makes the text of the first record of one pair. The parent has no fault.
    const fault = join(dir, "pair-fault.mjs");
    writeFileSync(
      fault,
      `const stringify = JSON.stringify;
const text = (value, ...rest) => {
  if (value?.strategy === "rows+shared") for (const full = []; ; ) full.push(new Array(1e5).fill(full.length));
  return stringify(value, ...rest);
};
if (process.argv.includes("--child")) JSON.stringify = text;
`,
    );
    const args = ["run", "--slice", "pr", "--shards", "30", "--shard", "0", "--pairs", "rows+shared,rows+corners,skyline+corners", "--pair-budget", "5", "--out", at("heap-pair")];
    const run = spawnSync(process.execPath, ["--max-old-space-size=300", "--import", fault, join(root, "scripts", "bench.ts"), ...args], { cwd: root, encoding: "utf8", env: { ...process.env, GITHUB_SHA: "", GITHUB_STEP_SUMMARY: undefined } });
    expect(run.stderr).toContain("JavaScript heap out of memory");
    expect(run.stdout).toMatch(/0 pairs missing, 0 over budget, 0 not run, 3 processes, 1 ended their process/);
    expect(run.stdout).toMatch(/pair rows\+shared on \S+: the process ended\. The pair runs again in a new process\./);
    expect(run.stdout).toContain("::warning title=A pair ended its process::The pair rows+shared on ");
    expect(run.status).toBe(0);
    const records = readFileSync(at("heap-pair/records-0.jsonl"), "utf8").trimEnd().split("\n").map((line) => JSON.parse(line) as { strategy: string; skipped?: string; options: { budget?: object } });
    const tagged = records.filter((r) => r.strategy === "rows+shared");
    for (const r of tagged) expect(r).toMatchObject({ skipped: "over budget", options: { budget: { budget: "5", budgetMs: 300_000, stage: "route", cause: "process ended" } } });
    expect(tagged.length).toBeGreaterThan(0);
    const pairLines = readFileSync(at("heap-pair/pairs-0.ndjson"), "utf8").trimEnd().split("\n").map((line) => JSON.parse(line) as { strategy: string; cause?: string });
    expect(pairLines.filter((l) => l.cause === "process ended").map((l) => l.strategy)).toEqual(tagged.map((r) => r.strategy));
    for (const pair of ["rows+corners", "skyline+corners"]) expect(records.filter((r) => r.strategy === pair && r.skipped !== "over budget")).toHaveLength(tagged.length);
  });

  it("runs a pair with the options of its router, and also the pair with the defaults", { timeout: 120_000 }, () => {
    const pair = "rows+springs?iterations=10&spring=0.5";
    expect(start("bench.ts", ["run", "--slice", "pr", "--pairs", pair, "--pair-budget", "5", "--out", at("options")])).toMatch(/0 pairs missing/);
    const lines = readFileSync(at("options/records-0.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line) as { strategy: string; options?: Record<string, unknown> });
    expect(new Set(lines.map((r) => r.strategy))).toEqual(new Set(["rows+portfolio", "rows+springs", pair]));
    expect(lines.find((r) => r.strategy === pair)!.options).toMatchObject({ routerStrategy: "springs", routerOptions: { iterations: 10, spring: 0.5 } });
    // The analysis compares the options with the defaults, with no `--compare`.
    start("bench.ts", ["analyze", "--slice", "pr", "--records", at("options"), "--out", at("options-report")]);
    const report = JSON.parse(readFileSync(at("options-report/report.json"), "utf8")) as { cells: { compare?: { a: string; b: string }[] }[] };
    expect(report.cells.flatMap((cell) => cell.compare ?? []).map((c) => [c.a, c.b])).toContainEqual([pair, "rows+springs"]);
  });

  it("confirm writes the decision of the first default from the records of the fresh seeds", { timeout: 120_000 }, () => {
    // Made-up records on the true inputs of the run: the pairs of the candidates have the best fill on each input.
    const fills: Readonly<Record<string, number>> = { [CONFIRM_ITER3]: 0.8, [CONFIRM_ITER2]: 0.8, [CONFIRM_INCUMBENT]: 0.7 };
    const guards = Object.fromEntries(CONFIRM_GUARDS.map((g) => [g.id, 0]));
    const made = jointCorpus(SET_V2, { seeds: CONFIRM_SEEDS }).manifest.inputs.flatMap((e, i) =>
      CONFIRM_PAIRS.map((strategy) => JSON.stringify({ strategy, input: e.id, seed: Number(/\d+$/.exec(e.id)![0]), hard: {}, measures: { ...guards, "joint.fill": (fills[strategy] ?? 0.5) + (i % 3) * 1e-4 }, ms: 10 })));
    mkdirSync(at("confirm"), { recursive: true });
    writeFileSync(at("confirm/records-0.jsonl"), `${made.join("\n")}\n`);
    expect(start("bench.ts", ["confirm", "--confirm", "on", "--records", at("confirm"), "--out", at("decision")])).toContain(`The confirmation: confirmed, the chosen pair ${CONFIRM_ITER2}.`);
    const report = JSON.parse(readFileSync(at("decision/confirm.json"), "utf8")) as { confirmed: boolean };
    expect(report.confirmed).toBe(true);
    expect(readFileSync(at("decision/confirm.md"), "utf8")).toContain(CONFIRM_ITER2);
    // The records of another run cannot give the decision by mistake.
    expect(() => start("bench.ts", ["confirm", "--records", at("confirm")])).toThrow();
  });
});

describe("the command of the fit script that writes the cost model", () => {
  it("fits the pair term of a log of the bench and writes a model that parses", { timeout: 60_000 }, () => {
    const plain = PACK_ENTRIES.length * ROUTERS.length;
    const inputs = jointCorpus(SET_V2).inputs.slice(0, 12);
    const log = inputs.map((input, k) => `run (1)\tbench\t2026-12-01T00:00:00.0Z ${input.id}: ${plain} records, 0 skipped, ${100 + 10 * k + input.boxes.length} ms`).join("\n");
    mkdirSync(join(dir, "fit-logs"));
    writeFileSync(join(dir, "fit-logs", "run.log"), `${log}\n`);
    const out = join(dir, "fit-cost.json");
    const text = start("fit-cost.ts", ["--logs", join(dir, "fit-logs"), "--run", "5", "--commit", "abc", "--out", out]);
    expect(text).toContain("12 inputs");
    expect(text).toContain("the terms pair");
    const model = parseCostModel(readFileSync(out, "utf8"));
    expect(model).toMatchObject({ corpus: SET_V2, run: 5, commit: "abc", pairs: plain, lanePasses: 0, quantile: 0.9 });
    expect(Object.keys(model.specs).length).toBeGreaterThan(0);
    // A log with no input of the corpus is an error.
    writeFileSync(join(dir, "fit-logs", "run.log"), "nothing here\n");
    expect(() => start("fit-cost.ts", ["--logs", join(dir, "fit-logs"), "--run", "5", "--commit", "abc", "--out", out])).toThrow();
  });
});
