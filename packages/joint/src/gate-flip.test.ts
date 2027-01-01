// The flip of each gate check of a measure: an injected fault turns the check red, and a clean copy stays green in the same test.
// Each case starts the production script in its own process, with the flags of its workflow. So a check that cannot fail turns this file red.
// Two flips are not here, because they need real times: the stop of a shard (`scripts/sweep-stop-flip.ts`, the job `stop-flip` of `joint-bench.yml`),
// and the limit of the text bench (`packages/layout-contract/scripts/bench-text.ts`, in each run of `text-bench.yml`).
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { LayoutRecord } from "@mark1russell7/layout-contract";
import { afterAll, describe, expect, it } from "vitest";
import { CONFIRM_GUARDS, CONFIRM_PAIRS, CONFIRM_SEEDS } from "./confirm.ts";
import { jointCorpus, SET_V2 } from "./corpus.ts";
import { nightDue } from "./night-check.ts";
import { incumbentId, NIGHT_CONFIGS, PROMOTE_SEEDS } from "./promote.ts";
import { type ShardEnd, shardEndFile } from "./shard-run.ts";

const root = join(import.meta.dirname, "..");
const dir = mkdtempSync(join(tmpdir(), "gate-flip-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** The result of one start of a script: its exit code and its output. */
interface Started {
  readonly code: number | null;
  readonly text: string;
}

/** This function starts one script from the package folder, and gives its exit code. A gate that fails is not an error here. */
function start(script: string, args: readonly string[]): Started {
  const r = spawnSync(process.execPath, [join(root, "scripts", script), ...args], { cwd: root, encoding: "utf8", env: { ...process.env, GITHUB_SHA: "" }, maxBuffer: 1 << 28 });
  return { code: r.status, text: `${r.stdout}${r.stderr}` };
}

/** This function writes a file under the test folder, and gives its path. */
function put(name: string, text: string): string {
  const file = join(dir, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
}

/** This function gives the lines of a JSONL file. */
const jsonl = (rows: readonly unknown[]): string => rows.map((r) => `${JSON.stringify(r)}\n`).join("");

/** This function gives a record with a value of each guard. The seed of the output hash is the text of the pair and the input. */
function record(strategy: string, input: string, change: Partial<LayoutRecord> = {}): LayoutRecord {
  const measures: Record<string, number> = { "joint.fill": 0.5, "joint.aspectError": 0.1, "joint.spill": 0, "joint.straight.crossings": 10, "joint.straight.length": 1, "pack.overflow": 0, "route.mixed": 0 };
  for (const guard of CONFIRM_GUARDS) measures[guard.id] ??= 0;
  return {
    schema: "layout-record/1",
    strategy,
    input,
    seed: Number(/\/s(\d+)$/.exec(input)?.[1] ?? 1),
    ms: 10,
    options: {},
    corpus: SET_V2,
    inputHash: "",
    set: SET_V2,
    nodes: 3,
    edges: 2,
    measures,
    hard: { "pack.no-overlap": 0, "route.violations": 0 },
    deterministic: true,
    outputHash: `${strategy}:${input}`,
    ...change,
  } as unknown as LayoutRecord;
}

/** This function expects that the clean copy passes and that each fault copy fails with its reason. */
function expectFlip(clean: Started, faults: Readonly<Record<string, readonly [Started, string]>>): void {
  expect(clean.code, clean.text).toBe(0);
  for (const [name, [fault, reason]] of Object.entries(faults)) {
    expect(fault.code, `${name}: ${fault.text}`).toBe(1);
    expect(fault.text, name).toContain(reason);
  }
}

describe("each gate check of a measure can fail", () => {
  it("the memory gate: a peak over the limit, an OOM and a lost probe", { timeout: 120_000 }, () => {
    const input = "joint-v2/edge-cases.empty.e-medium.random.none.free.sp-both/s2";
    const expected = put("memory/jobs.json", JSON.stringify([{ input, mode: "bench-6144", repeat: 1 }]));
    const gate = (name: string, status: string, maxRss: number | undefined): Started => {
      const probe = join("memory", name, "1");
      mkdirSync(join(dir, "memory", name), { recursive: true });
      if (name !== "lost") {
        put(join(probe, "input.txt"), `${input}\n`);
        put(join(probe, "mode.txt"), "bench-6144\n");
        put(join(probe, "status.txt"), `${status}\n`);
        put(join(probe, "probe.jsonl"), maxRss === undefined ? "" : jsonl([{ maxRss }]));
      }
      return start("bench.ts", ["gate", "--probes", join(dir, "memory", name), "--expected", expected]);
    };
    const fail = "gate: fail, 1 of 1 probes failed";
    expectFlip(gate("clean", "0", 900), { peak: [gate("peak", "0", 100_000), fail], oom: [gate("oom", "134", undefined), fail], lost: [gate("lost", "0", undefined), fail] });
  });

  it("the night check: a due night with no result, and a record that differs between its two runs", { timeout: 60_000 }, () => {
    // The clean copy gets the night of tomorrow, so a run over midnight in UTC does not change its result.
    const day = (offset: number): string => new Date(Date.parse(nightDue(new Date(), true)) + offset * 86_400_000).toISOString().slice(0, 10);
    const check = (name: string, index: unknown): Started => start("night-check.ts", [put(`night/${name}.json`, JSON.stringify(index)), "--ended"]);
    const index = (last: string, differ = 0) => ({ latest: "epoch", epochs: { epoch: { nights: 1, last, missing: 0, differ } } });
    expectFlip(check("clean", index(day(1))), { twice: [check("twice", index(day(1), 1)), "::error::"], late: [check("late", index(day(-3))), "::error::"], empty: [check("empty", {}), "::error::"] });
  });

  it("the audit of a carry: one other value, and one lost record", { timeout: 60_000 }, () => {
    const pairs = Array.from({ length: 3 }, (_, i) => record("rows+portfolio", `joint-v2/rect-grid.f.n10/s${i + 1}`));
    const carried = put("audit/carried.jsonl", jsonl(pairs));
    const audit = (name: string, measured: readonly LayoutRecord[]): Started => {
      put(`audit/${name}/records.jsonl`, jsonl(measured));
      return start("bench.ts", ["carry-audit", "--audit", carried, "--records", join(dir, "audit", name)]);
    };
    const other = record(pairs[0]!.strategy, pairs[0]!.input, { measures: { ...pairs[0]!.measures, "joint.fill": 0.6 } });
    expectFlip(audit("clean", pairs), { value: [audit("value", [other, ...pairs.slice(1)]), "1 with another record"], lost: [audit("lost", pairs.slice(1)), "1 not measured"] });
  });

  it("the analysis of the joint bench: one input with no record, and one record that differs between its two runs", { timeout: 180_000 }, () => {
    const inputs = jointCorpus(SET_V2, {}).manifest.inputs.filter((e) => e.id.endsWith("/s1") && (e.cell["count"] === "10" || e.id.includes("/edge-cases."))).map((e) => e.id);
    const records = inputs.flatMap((id) => [record("rows+portfolio", id), record("shelf+corners", id, { measures: { ...record("", id).measures, "joint.fill": 0.4 } })]);
    const analyze = (name: string, rows: readonly LayoutRecord[]): Started => {
      put(`count/${name}/records.jsonl`, jsonl(rows));
      return start("bench.ts", ["analyze", "--records", join(dir, "count", name), "--out", join(dir, "count", `${name}-out`), "--slice", "pr"]);
    };
    expectFlip(analyze("clean", records), { lost: [analyze("lost", records.filter((r) => r.input !== inputs[0])), "The record count check fails"], twice: [analyze("twice", [{ ...records[0]!, deterministic: false }, ...records.slice(1)]), "1 differ"] });
    // A stop can cut the last line of a record file. The analysis then has its report, and the pair of the line has no record.
    put("count/cut/records.jsonl", jsonl(records).slice(0, -20));
    const cut = start("bench.ts", ["analyze", "--records", join(dir, "count", "cut"), "--out", join(dir, "count", "cut-out"), "--slice", "pr"]);
    expect(cut.code).toBe(1);
    expect(cut.text).toContain("::warning::The last line of records.jsonl is cut");
    expect(cut.text).toContain("The record count check fails");
    expect(readdirSync(join(dir, "count", "cut-out"))).toContain("report.md");
  });

  it("the confirmation: a shard that stopped at the deadline, and a shard with no file", { timeout: 300_000 }, () => {
    const records = jointCorpus(SET_V2, { seeds: CONFIRM_SEEDS }).manifest.inputs.flatMap((e) => CONFIRM_PAIRS.map((pair) => record(pair, e.id)));
    const end = (shard: number, over: Partial<ShardEnd> = {}): ShardEnd => ({ stamp: "s", shard, shards: 2, state: "ended", pairsDone: 5, pairsMissing: 0, stopped: false, ...over });
    const confirm = (name: string, ends: readonly ShardEnd[], more: readonly string[] = []): Started => {
      put(`confirm/${name}/records.jsonl`, jsonl(records));
      for (const line of ends) put(`confirm/${name}/${shardEndFile(line.shard)}`, jsonl([line]));
      return start("bench.ts", ["confirm", "--confirm", "on", "--records", join(dir, "confirm", name), "--out", join(dir, "confirm", `${name}-out`), ...more]);
    };
    const cut = end(1, { pairsMissing: 4, stopped: true });
    expectFlip(confirm("clean", [end(0), end(1)]), { deadline: [confirm("deadline", [end(0), cut]), "1 of 2 shards have missing pairs: 1 (deadline)"], lost: [confirm("lost", [end(0)]), "1 of 2 shards have missing pairs: 1 (no file)"] });
    // The report of a fault copy is complete before the exit, so the workflow can show it.
    expect(readdirSync(join(dir, "confirm", "deadline-out")).sort()).toEqual(["confirm.json", "confirm.md"]);
    expect(confirm("partial", [end(0), cut], ["--allow-partial", "on"]).code).toBe(0);
  });

  it("the promotion test: a config with no full read, and an A/A spread with too few seeds", { timeout: 300_000 }, () => {
    // The A/A spread needs each pair of the fresh seeds, so the clean copy has all of them.
    const plan = (name: string, seeds: readonly number[]): string => dirname(put(`promotion/${name}/plan.json`, JSON.stringify({ corpus: SET_V2, seeds, shards: [["u1"], ["u2", "u3"]] })));
    const night = plan("night", PROMOTE_SEEDS);
    const inputs = jointCorpus(SET_V2, { seeds: PROMOTE_SEEDS }).manifest.inputs.map((e) => e.id);
    const configs = [incumbentId(), ...NIGHT_CONFIGS.map((c) => c.id)];
    const records = inputs.flatMap((id) => configs.map((config) => record(config, id)));
    const promote = (name: string, rows: readonly LayoutRecord[], of = night): Started => {
      put(`promotion/${name}/records.jsonl`, jsonl(rows));
      put(`promotion/${name}/shard-1-0.json`, JSON.stringify({ round: 1, shard: 0, planned: 1, real: 1 }));
      if (name !== "lost") put(`promotion/${name}/shard-1-1.json`, JSON.stringify({ round: 1, shard: 1, planned: 1, real: 1, ...(name === "few" ? { stopped: true, done: 1, units: 2 } : {}) }));
      return start("sweep.ts", ["promote", "--plan", of, "--records", join(dir, "promotion", name), "--out", join(dir, "promotion", `${name}-out`), "--fail-on-no-read", "on"]);
    };
    const clean = promote("clean", records);
    const cut = records.filter((r) => r.strategy !== configs[1]);
    const two = PROMOTE_SEEDS.slice(0, 2);
    const few = records.filter((r) => two.includes(r.seed));
    const lost = promote("lost", cut);
    const short = promote("few", few, plan("short-night", two));
    expectFlip(clean, { lost: [lost, "decided nothing for 1 of 9 configs"], few: [short, "decided nothing for 9 of 9 configs"] });
    // The log names the shard that gave no result, and the shard that stopped.
    expect(lost.text).toContain("::warning::The shard 1 has no shard file");
    expect(short.text).toContain("::warning::The shard 1 stopped after 1 of 2 units.");
    expect(clean.text).not.toContain("::warning::The shard");
    // A config that does not pass is a result: each config has the values of the incumbent here, so no config passes and the clean copy stays green.
    expect(clean.text).toContain("0 of 9 configs pass");
    // The report of the fault copy is complete before the exit, so the workflow can show it.
    expect(JSON.parse(readFileSync(join(dir, "promotion", "lost-out", "promotion.json"), "utf8"))).toMatchObject({ schema: "joint-promotion/1" });
    expect(readdirSync(join(dir, "promotion", "lost-out"))).toContain("promotion.md");
  });
});
