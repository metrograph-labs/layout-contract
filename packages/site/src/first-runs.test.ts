// The tests of the queue of the first runs: which run starts, when it waits, and which inputs it gives a workflow.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SWEEP_SPACES } from "@layout-contract/joint";
import { chosenOptions, SETS } from "@layout-contract/joint/browser";
import { describe, expect, it } from "vitest";
import { checkPlan, dispatchLine, FIRST_RUNS, FIRST_TRIES, FIRST_WORKFLOWS, type FirstFacts, firstLines, firstOutput, firstPlan, type FirstRun, hasTurn, newerFirstRun } from "./first-runs.ts";
import { type BenchRun, FULL_TITLE, isFull, type ReleasePlan, releasePlan } from "./release-run.ts";
import { SHAPE_TITLE, type ShapePlan, type TitledRun } from "./shape-run.ts";

const NOW = new Date("2026-03-10T06:00:00Z");
const ago = (hours: number): string => new Date(NOW.getTime() - hours * 3_600_000).toISOString();
const read = (path: string): string => readFileSync(fileURLToPath(new URL(`../../../${path}`, import.meta.url)), "utf8");

const [a, b]: readonly FirstRun[] = [
  { id: "one", workflow: "one.yml", title: "One", inputs: {} },
  { id: "two", workflow: "two.yml", title: "Two", inputs: { set: "large" } },
];
const list = [a!, b!];
const run = (id: string, title: string, hours: number, over: Partial<BenchRun> = {}): BenchRun => ({ id, event: "workflow_dispatch", status: "completed", conclusion: "success", created: ago(hours), title, ...over });
const plan = (runs: readonly BenchRun[], over: Partial<FirstFacts> = {}) => firstPlan({ runs, now: NOW, busy: false, ...over }, list);

describe("firstPlan", () => {
  it("starts the first open run of the list, and then the next one", () => {
    expect(plan([])).toMatchObject({ next: { id: "one" }, open: ["one", "two"], stuck: [], reason: 'The first run "one" starts. 2 of 2 first runs are open.' });
    expect(plan([run("1", "One", 1)])).toMatchObject({ next: { id: "two" }, open: ["two"] });
  });

  it("starts nothing when each run ended with success", () => {
    const done = plan([run("1", "One", 900), run("2", "Two", 1)]);
    expect(done.next).toBeUndefined();
    expect(done.reason).toBe("Each first run ended with success.");
  });

  it("waits for a release run and for a shape run of the same check", () => {
    expect(plan([], { busy: true })).toMatchObject({ open: ["one", "two"], reason: "The first runs wait, because a release run or a shape run starts." });
    expect(plan([], { busy: true }).next).toBeUndefined();
  });

  it("waits for each active run that measures, and not for a pull request or an analysis", () => {
    const active = { status: "in_progress", conclusion: "" };
    for (const busy of [run("7", "Two", 1, active), run("7", SHAPE_TITLE, 1, active), run("7", "Joint bench", 1, { ...active, event: "schedule" }), run("7", "Joint bench, short run on joint-v1", 1, { ...active, status: "queued" })]) {
      expect(plan([busy]).next).toBeUndefined();
      expect(plan([busy]).reason).toBe("The first runs wait, because the run 7 has not ended.");
    }
    expect(plan([run("8", "A change", 1, { ...active, event: "pull_request" })]).next?.id).toBe("one");
    expect(plan([run("8", "Joint bench, analysis of the run 3", 1, active)]).next?.id).toBe("one");
  });

  it("does not count a pull request with the title of a first run", () => {
    expect(plan([run("1", "One", 30, { event: "pull_request" })]).next?.id).toBe("one");
  });

  it("starts the run after a failed run, and tries the failed run again after a day", () => {
    const failed = (hours: number) => run("1", "One", hours, { conclusion: "failure" });
    expect(plan([failed(23)]).next?.id).toBe("two");
    expect(plan([failed(25)]).next?.id).toBe("one");
    const none = plan([failed(23), run("2", "Two", 2, { conclusion: "cancelled" })]);
    expect(none.next).toBeUndefined();
    expect(none.reason).toBe("No first run starts, because each open run failed in the last 24 hours or on 3 tries.");
  });

  it("leaves a run after the last try with a warning, and starts the run after it", () => {
    const tries = Array.from({ length: FIRST_TRIES }, (_, i) => run(String(i), "One", 30 + 24 * i, { conclusion: "failure" }));
    const left = plan(tries);
    expect(left).toMatchObject({ next: { id: "two" }, stuck: ["one"] });
    expect(firstLines(left, list)).toEqual(['::warning::The last 3 tries of the first run "one" failed. Read its runs. After a repair, start it with: gh workflow run one.yml -R metrograph-labs/layout-contract --ref main', 'The first run "two" starts. 2 of 2 first runs are open.']);
  });

  it("gives the workflow the file and the inputs of the run, and an empty file name with no run", () => {
    expect(firstOutput(plan([run("1", "One", 1)]))).toEqual(["first=two.yml", 'first-inputs={"set":"large"}']);
    expect(firstOutput(plan([], { busy: true }))).toEqual(["first=", "first-inputs={}"]);
    expect(firstOutput(undefined)).toEqual(["first=", "first-inputs={}"]);
  });

  it("stops on a bad time, because a bad time can start a run each day", () => {
    expect(() => plan([run("1", "One", 1, { created: "soon", conclusion: "failure" })])).toThrow(RangeError);
  });
});

describe("checkPlan", () => {
  const release: ReleasePlan = { rows: [{ engine: "packing", version: "0.5.0", published: ago(30), state: "due", days: 1, late: false }], start: true, reason: "A run starts for packing 0.5.0." };
  const quiet: ReleasePlan = { rows: [], start: false, reason: "No release waits for a run." };
  const shape: ShapePlan = { pairs: ["a+b"], start: true, stuck: false, reason: "A shape run starts with 1 pairs." };
  const still: ShapePlan = { ...shape, start: false, reason: "No packer waits." };
  const starts = (plans: { release: ReleasePlan; shape: ShapePlan }, runs: readonly BenchRun[], of: readonly FirstRun[] = list): readonly unknown[] => {
    const chosen = checkPlan(plans, { runs, now: NOW }, of);
    return [chosen.release.start, chosen.shape.start, chosen.first.next?.id];
  };

  it("starts one run: the release run, then the shape run, then a first run", () => {
    expect(starts({ release, shape }, [])).toEqual([true, false, undefined]);
    expect(starts({ release: quiet, shape }, [])).toEqual([false, true, undefined]);
    expect(starts({ release: quiet, shape: still }, [])).toEqual([false, false, "one"]);
  });

  it("gives a first run the turn after a full run or a shape run, and the release run the turn after a first run", () => {
    for (const other of [run("7", FULL_TITLE, 25), run("7", FULL_TITLE, 25, { event: "schedule" }), run("7", SHAPE_TITLE, 25)]) expect(starts({ release, shape }, [other])).toEqual([false, false, "one"]);
    const failed = run("8", "One", 24, { conclusion: "failure" });
    expect(starts({ release, shape: still }, [run("7", FULL_TITLE, 49), failed])).toEqual([true, false, undefined]);
  });

  it("does not hold a release when no first run can start", () => {
    const runs = [run("7", FULL_TITLE, 25), run("1", "One", 90), run("2", "Two", 60)];
    expect(starts({ release, shape: still }, runs)).toEqual([true, false, undefined]);
    expect(starts({ release, shape: still }, runs, [])).toEqual([true, false, undefined]);
  });

  it("says in the log which run waits", () => {
    const chosen = checkPlan({ release, shape }, { runs: [run("7", FULL_TITLE, 25)], now: NOW }, list);
    expect([chosen.release.reason, chosen.shape.reason]).toEqual(["A run waits for packing 0.5.0, because a first run has the turn of this check.", "The shape run waits, because a first run has the turn of this check."]);
    expect(checkPlan({ release, shape }, { runs: [], now: NOW }, list).shape.reason).toBe("The shape run waits, because a release run starts.");
  });

  it("does not take a manual sweep or an analysis as the run before", () => {
    expect(hasTurn([run("9", "Sweep, space packing", 2), run("8", "Joint bench, analysis of the run 3", 1)], list)).toBe(false);
    expect(hasTurn([run("9", "Sweep, space packing", 1), run("8", "One", 3), run("7", FULL_TITLE, 30)], list)).toBe(false);
  });

  it("ends the queue when an engine has a release each day, and a release waits one check at most", () => {
    const started: string[] = [];
    const runs: BenchRun[] = [];
    let held = 0;
    let longest = 0;
    for (let day = 0; day < 40 && started.length < FIRST_RUNS.length; day++) {
      const now = new Date(NOW.getTime() + day * 24 * 3_600_000);
      // A full run has 20 hours, so each run before this check has ended. The release of this day came one hour before the check.
      const since = new Date(now.getTime() - 3_600_000).toISOString();
      const facts = { releases: [{ engine: "packing", version: `0.${day}.0`, published: since }], pins: { packing: { version: `0.${day}.0`, since } }, files: [], runs, now };
      const chosen = checkPlan({ release: releasePlan(facts), shape: still }, { runs, now });
      expect(chosen.release.start && chosen.first.next !== undefined).toBe(false);
      held = chosen.release.start ? 0 : held + 1;
      longest = Math.max(longest, held);
      if (chosen.first.next !== undefined) started.push(chosen.first.next.id);
      const title = chosen.first.next?.title ?? FULL_TITLE;
      if (chosen.release.start || chosen.first.next !== undefined) runs.push({ id: String(day), event: "workflow_dispatch", status: "completed", conclusion: "success", created: now.toISOString(), title });
    }
    expect(started).toEqual(FIRST_RUNS.map((entry) => entry.id));
    expect(runs).toHaveLength(2 * FIRST_RUNS.length);
    expect(longest).toBe(1);
  });
});

describe("the list of the first runs", () => {
  const byId = (id: string): FirstRun => FIRST_RUNS.find((entry) => entry.id === id)!;
  const pairsOf = (entry: FirstRun): string[] => entry.inputs["pairs"]!.split(",");

  it("has one title for each run, so a success counts for one run only", () => {
    expect(new Set(FIRST_RUNS.map((entry) => entry.title)).size).toBe(FIRST_RUNS.length);
    expect(FIRST_RUNS.map((entry) => entry.title)).not.toContain(SHAPE_TITLE);
  });

  it("has only the run with one timed run as a full run", () => {
    expect(FIRST_RUNS.filter((entry) => entry.workflow === "joint-bench.yml" && isFull({ event: "workflow_dispatch", title: entry.title })).map((entry) => entry.id)).toEqual(["one timed run"]);
  });

  it("has pairs that the bench accepts, on a corpus that it has, with a pair budget", () => {
    const short = FIRST_RUNS.filter((entry) => entry.inputs["pairs"] !== undefined);
    expect(short.map((entry) => entry.id)).toEqual(["optimizer", "skeletons", "recorded sizes"]);
    for (const entry of short) {
      expect(() => chosenOptions(pairsOf(entry))).not.toThrow();
      expect(SETS).toContain(entry.inputs["corpus"]);
      expect(entry.inputs["pair-budget"]).toBe("5");
    }
  });

  it("gives the 6 optimizer pairs, and the pairs that the docs give for the skeletons", () => {
    expect(chosenOptions(pairsOf(byId("optimizer"))).optimized).toHaveLength(6);
    const doc = /^lanes-skeleton\.\S+$/m.exec(read("docs/JOINT-BENCH.md"))![0].split(",");
    expect([...pairsOf(byId("skeletons"))].sort()).toEqual([...doc].sort());
    expect(chosenOptions(doc).skeletons).toHaveLength(6);
  });

  it("gives the recorded sizes the base pairs of the skeletons, on the corpus that the site names", () => {
    const sizes = byId("recorded sizes");
    expect(sizes.data).toBe(sizes.inputs["corpus"]);
    expect([...pairsOf(sizes)].sort()).toEqual(chosenOptions(pairsOf(byId("skeletons"))).pairs!.filter((pair) => pairsOf(sizes).includes(pair)).sort());
    expect(pairsOf(sizes)).toHaveLength(6);
  });

  it("gives each workflow only the inputs that it has", () => {
    for (const workflow of FIRST_WORKFLOWS) {
      const text = read(`.github/workflows/${workflow}`);
      for (const entry of FIRST_RUNS.filter((one) => one.workflow === workflow)) {
        for (const input of Object.keys(entry.inputs)) expect(text, `${workflow} has the input ${input}`).toMatch(new RegExp(`^ {6}${input}:$`, "m"));
      }
    }
  });

  it("gives the command of a run, and the docs have the command of the confirmation", () => {
    expect(dispatchLine({ id: "x", workflow: "x.yml", title: "X", inputs: { set: "large", label: "a b" } })).toBe("gh workflow run x.yml -R metrograph-labs/layout-contract --ref main -f set=large -f 'label=a b'");
    const line = dispatchLine(byId("confirmation"));
    expect(line).toBe("gh workflow run joint-bench.yml -R metrograph-labs/layout-contract --ref main -f confirm=true");
    expect(read("docs/JOINT-BENCH.md").split("\n")).toContain(line);
  });

  it("has the titles that the workflow writes", () => {
    const name = /run-name: .*/.exec(read(".github/workflows/joint-bench.yml"))![0];
    expect(name).toContain("format('Joint bench, short run on {0}, {1}', inputs.corpus, inputs.label)");
    expect(name).toContain("format('Joint bench, {0}', inputs.label)");
    for (const entry of FIRST_RUNS.filter((one) => one.inputs["label"] !== undefined)) {
      const { corpus, label } = entry.inputs;
      expect(entry.title).toBe(corpus === undefined ? `Joint bench, ${label}` : `Joint bench, short run on ${corpus}, ${label}`);
    }
  });

  it("has a night on the space of the engines, with a budget and the title that the sweep writes", () => {
    const night = byId("engine spaces");
    expect(SWEEP_SPACES).toContain(night.inputs["space"]);
    expect(Number(night.inputs["budget-minutes"])).toBeGreaterThan(60);
    const name = /run-name: .*/.exec(read(".github/workflows/sweep.yml"))![0];
    expect(name).toContain("format('Sweep, space {0}', inputs.space)");
    expect(night.title).toBe(`Sweep, space ${night.inputs["space"]!}`);
  });

  it("has the runs of each workflow in the facts of the daily check", () => {
    const loop = /for workflow in (.*); do/.exec(read(".github/workflows/release-run.yml"))![1]!;
    expect(loop.split(" ").map((one) => `${one}.yml`).sort()).toEqual([...FIRST_WORKFLOWS].sort());
  });
});

describe("newerFirstRun", () => {
  const sizes = FIRST_RUNS.find((entry) => entry.data !== undefined)!;
  const titled = (databaseId: number, createdAt: string, displayTitle = sizes.title): TitledRun => ({ databaseId, createdAt, displayTitle, headSha: "a".repeat(40), url: `https://example.test/${databaseId}` });

  it("gives the newest run of a first run with data, until the site has its file", () => {
    const runs = [titled(2, "2026-03-08T00:00:00Z"), titled(3, "2026-03-09T00:00:00Z")];
    expect(newerFirstRun(runs, [])).toEqual({ run: runs[1], corpus: "joint-v4" });
    expect(newerFirstRun(runs, [{ run: "3" }])).toBeUndefined();
  });

  it("gives no run that has no data for the site", () => {
    expect(newerFirstRun([titled(4, "2026-03-09T00:00:00Z", "Joint bench, confirmation"), titled(5, "2026-03-09T00:00:00Z", SHAPE_TITLE)], [])).toBeUndefined();
  });
});
