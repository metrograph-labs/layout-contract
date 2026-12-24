import { describe, expect, it } from "vitest";
import { ANALYSIS_TITLE, type BenchRun, CONFIRM_TITLE, CURRENT_DAYS, readBenchRuns, releaseLines, type ReleaseFacts, releasePlan, SHORT_TITLE } from "./release-run.ts";

const HOUR = 3_600_000;
const NOW = new Date("2026-03-10T06:00:00Z");
const ago = (hours: number): string => new Date(NOW.getTime() - hours * HOUR).toISOString();

const bench = (id: string, hours: number, over: Partial<BenchRun> = {}): BenchRun => ({ id, event: "schedule", status: "completed", conclusion: "success", created: ago(hours), title: "Joint bench", ...over });

/** The facts of a day with a release of packing 30 hours ago, in the lock file for 20 hours, and old data on the site. */
const facts = (over: Partial<ReleaseFacts> = {}): ReleaseFacts => ({
  releases: [
    { engine: "highways", version: "0.9.0", published: ago(900) },
    { engine: "packing", version: "0.5.0", published: ago(30) },
  ],
  pins: { highways: { version: "0.9.0", since: ago(890) }, packing: { version: "0.5.0", since: ago(20) } },
  files: [{ versions: { highways: "0.9.0", packing: "0.4.0" } }],
  runs: [bench("1", 200)],
  now: NOW,
  ...over,
});

const stateOf = (over: Partial<ReleaseFacts>, engine = "packing") => releasePlan(facts(over)).rows.find((row) => row.engine === engine);

describe("releasePlan", () => {
  it("starts a run for a release in the lock file that no run has measured", () => {
    const plan = releasePlan(facts());
    expect(plan.start).toBe(true);
    expect(plan.reason).toBe("A run starts for packing 0.5.0.");
    expect(plan.rows.map((row) => [row.engine, row.state, row.days, row.late])).toEqual([
      ["highways", "measured", 37, false],
      ["packing", "due", 1, false],
    ]);
  });

  it("starts no run when the site has data of each newest release", () => {
    expect(releasePlan(facts({ files: [{ versions: { highways: "0.9.0", packing: "0.5.0" } }] }))).toMatchObject({ start: false, reason: "No release waits for a run." });
  });

  it("does not take the file of a short run as the measure of a release", () => {
    const short = { versions: { highways: "0.9.0", packing: "0.5.0" }, short: true };
    expect(stateOf({ files: [...facts().files, short] })?.state).toBe("due");
    expect(stateOf({ files: [...facts().files, { ...short, short: false }] })?.state).toBe("measured");
  });

  it("starts no run for a release that the lock file does not have", () => {
    const pins = { ...facts().pins, packing: { version: "0.4.0", since: ago(600) } };
    expect(releasePlan(facts({ pins })).start).toBe(false);
    expect(stateOf({ pins })?.state).toBe("no-pin");
    expect(stateOf({ pins: {} })?.state).toBe("no-pin");
  });

  it("starts at most one run in 24 hours, also after a run that failed", () => {
    for (const conclusion of ["failure", "cancelled"]) {
      expect(releasePlan(facts({ runs: [bench("2", 10, { conclusion })] }))).toMatchObject({ start: false, reason: "A run waits for packing 0.5.0, because the run 2 started less than 24 hours ago." });
    }
    // The run of 10 hours ago is out of the gap 15 hours later, so the release gets its second try.
    expect(releasePlan(facts({ runs: [bench("2", 10, { conclusion: "failure" })], now: new Date(NOW.getTime() + 15 * HOUR) })).start).toBe(true);
  });

  it("gives at most 2 runs for 4 releases in 2 days", () => {
    const runs: BenchRun[] = [];
    let version = 0;
    for (let hour = 0; hour < 48; hour++) {
      if (hour % 12 === 0) version++;
      const now = new Date(NOW.getTime() + hour * HOUR);
      const at = new Date(NOW.getTime() + (hour - (hour % 12)) * HOUR).toISOString();
      const plan = releasePlan({ releases: [{ engine: "packing", version: `0.5.${version}`, published: at }], pins: { packing: { version: `0.5.${version}`, since: at } }, files: [], runs, now });
      if (plan.start) runs.push(bench(String(hour), 0, { created: now.toISOString() }));
    }
    expect(version).toBe(4);
    expect(runs.map((run) => run.id)).toEqual(["0", "24"]);
  });

  it("waits for a run that has not ended, also when it started before the pin", () => {
    expect(releasePlan(facts({ runs: [bench("3", 40, { status: "in_progress", conclusion: "" })] })).reason).toContain("because the run 3 has not ended");
    expect(stateOf({ runs: [bench("3", 5, { status: "queued", conclusion: "" })] })?.state).toBe("running");
  });

  it("reads a run that ended after the pin as the run of the release, and not a run from before the pin", () => {
    expect(stateOf({ runs: [bench("4", 19)] })?.state).toBe("run-ended");
    expect(stateOf({ runs: [bench("4", 21)] })?.state).toBe("due");
  });

  it("does not count the run of a pull request", () => {
    expect(releasePlan(facts({ runs: [bench("5", 2, { event: "pull_request", status: "in_progress", conclusion: "" })] })).start).toBe(true);
  });

  it("does not take a run of some pairs as the run of a release", () => {
    const short = { event: "workflow_dispatch", title: `${SHORT_TITLE} on joint-v3` };
    expect(stateOf({ runs: [bench("7", 5, short)] })?.state).toBe("due");
    expect(stateOf({ runs: [bench("7", 5, { ...short, title: "Joint bench" })] })?.state).toBe("run-ended");
  });

  it("does not take an analysis or a confirmation as the run of a release", () => {
    // Before this rule, an analysis of old records hid a release that no run had measured.
    for (const title of [ANALYSIS_TITLE, CONFIRM_TITLE]) {
      const part = { event: "workflow_dispatch", title: `${title} of the run 12` };
      expect(stateOf({ runs: [bench("8", 5, part)] })?.state).toBe("due");
      expect(releasePlan(facts({ runs: [bench("8", 5, part)] })).start).toBe(true);
    }
  });

  it("marks a release late only after the days of the rule", () => {
    const release = (hours: number) => [{ engine: "packing", version: "0.5.0", published: ago(hours) }];
    expect(stateOf({ releases: release(CURRENT_DAYS * 24 + 23) })?.late).toBe(false);
    expect(stateOf({ releases: release((CURRENT_DAYS + 1) * 24) })?.late).toBe(true);
    expect(stateOf({ releases: release(900), files: [{ versions: { packing: "0.5.0" } }] })?.late).toBe(false);
  });

  it("stops on a bad time, because a bad time can start a run each day", () => {
    expect(() => releasePlan(facts({ runs: [bench("6", 1, { created: "soon" })] }))).toThrow(RangeError);
  });
});

describe("releaseLines", () => {
  it("gives a warning for a late release, and the reason at the end", () => {
    const releases = [{ engine: "packing", version: "0.5.0", published: ago(120) }];
    expect(releaseLines(releasePlan(facts({ releases })))).toEqual(["::warning::packing 0.5.0 has no run, 5 days after its release.", "A run starts for packing 0.5.0."]);
  });
});

describe("readBenchRuns", () => {
  it("reads the output of gh run list, and gives a problem for a bad list", () => {
    expect(readBenchRuns([{ databaseId: 12, event: "schedule", status: "queued", conclusion: "", createdAt: ago(1), displayTitle: "Joint bench" }])).toEqual([bench("12", 1, { status: "queued", conclusion: "" })]);
    expect(readBenchRuns([{ databaseId: 12, event: "schedule", status: "queued", conclusion: "", createdAt: ago(1) }])).toMatchObject([{ title: "" }]);
    expect(readBenchRuns({})).toBe("The run list is not a JSON array.");
    expect(readBenchRuns([null])).toContain("The run 0 of the list has no databaseId");
  });
});
