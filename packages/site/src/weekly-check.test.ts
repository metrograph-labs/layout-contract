import { readFileSync } from "node:fs";
import type { DataStamps } from "@mark1russell7/site-pages";
import { describe, expect, it } from "vitest";
import { ANALYSIS_TITLE, CONFIRM_TITLE, SHORT_TITLE } from "./release-run.ts";
import { IMPORT_DAYS, type JointJob, type JointRun, readJobs, readRuns, SCHEDULE_DAYS, weeklyFindings, weeklyIds, weeklyLines } from "./weekly-check.ts";

const dataRun = (id: string) => ({ id, url: `https://example.test/${id}`, date: "2026-12-06T14:02:26Z", engines: { "@mark1russell7/packing": "0.20.0" } });

/** The stamps of the two measured pages, with the same run in flight on each. */
const stamps = (inFlight?: string): DataStamps => ({
  schema: "data-stamp/1",
  pages: ["index.html", "compare.html"].map((page) => ({ page, runs: [dataRun("1")], ...(inFlight === undefined ? {} : { inFlight: dataRun(inFlight) }) })),
});

const run = (id: string, over: Partial<JointRun> = {}): JointRun => ({
  id,
  event: "schedule",
  status: "completed",
  conclusion: "success",
  created: "2026-11-16T04:21:48Z",
  updated: "2026-11-18T19:45:21Z",
  ...over,
});

const job = (name: string, conclusion: string | null, status = "completed"): JointJob => ({ name, status, conclusion });

/** The jobs of the weekly run 43803648293 of 2026-11-16: GitHub cancelled one shard at 03:12 UTC, and the analysis passed. */
const jobsOf1116: JointJob[] = [job("run (27)", "success"), job("run (28)", "cancelled"), job("run (29)", "success"), job("analyze", "success"), job("Joint bench OK", "failure")];

const now = new Date("2026-11-18T20:00:00Z");

describe("weeklyFindings", () => {
  it("fails on the day that a scheduled run ends cancelled, and names the shard and the report", () => {
    // The freshness gate of Pages was green on this day: it saw the stamps only, and it went red 4 days later.
    const findings = weeklyFindings(stamps(), [run("43803648293", { conclusion: "cancelled", jobs: jobsOf1116 })], now);
    expect(findings).toEqual([
      {
        level: "error",
        run: "43803648293",
        text: "The scheduled run 43803648293 ended at 2026-11-18T19:45:21Z with the conclusion cancelled. The jobs that ended badly: run (28) (cancelled). Its job analyze passed, so its report (the artifact joint-report) can still give the site data.",
      },
    ]);
  });

  it("fails while a run is in progress when one of its shards was cancelled", () => {
    const jobs = [job("run (28)", "cancelled"), job("run (29)", null, "in_progress"), job("analyze", null, "queued")];
    const findings = weeklyFindings(stamps(), [run("9", { status: "in_progress", conclusion: null, jobs })], new Date("2026-11-18T04:00:00Z"));
    expect(findings.map((f) => f.level)).toEqual(["error"]);
    expect(findings[0]?.text).toContain("run (28) (cancelled)");
  });

  it("tells to start a resume run when the analysis did not pass", () => {
    const jobs = [job("run (8)", "failure"), job("analyze", "failure"), job("Joint bench OK", "failure")];
    const [finding] = weeklyFindings(stamps("46447981229"), [run("46447981229", { conclusion: "failure", jobs })], now);
    expect(finding?.level).toBe("error");
    expect(finding?.text).toBe(
      "The run in flight 46447981229 ended at 2026-11-18T19:45:21Z with the conclusion failure. The jobs that ended badly: run (8) (failure), analyze (failure). Start a resume run (the input resume-run 46447981229) for the missing pairs, and stamp it as in flight.",
    );
  });

  it("does not name the gate job, because it fails only when another job failed", () => {
    const [finding] = weeklyFindings(stamps(), [run("5", { conclusion: "failure", jobs: [job("Joint bench OK", "failure")] })], now);
    expect(finding?.text).not.toContain("Joint bench OK");
  });

  it("gives one finding for a run in flight that both pages stamp", () => {
    const findings = weeklyFindings(stamps("7"), [run("7", { status: "in_progress", conclusion: null, jobs: [] })], now);
    expect(findings).toEqual([{ level: "notice", run: "7", text: "The run in flight 7 started at 2026-11-16T04:21:48Z and has not ended." }]);
  });

  it("warns when the run in flight ended with success and its data is not on the site", () => {
    const findings = weeklyFindings(stamps("7"), [run("7")], now);
    expect(findings.map((f) => [f.level, f.run])).toEqual([["warning", "7"]]);
    expect(findings[0]?.text).toContain("move the run from inFlight to runs");
  });

  it("fails when the data of a run that ended with success is not on the site after the days of the rule", () => {
    // The run 47658453700 ended on 2026-12-07, and its stamp stayed in inFlight until the freshness gate went red on 2026-12-20.
    const ended = run("47658453700", { event: "workflow_dispatch", created: "2026-12-06T14:02:26Z", updated: "2026-12-07T07:57:16Z" });
    const at = (days: number) => new Date(Date.parse(ended.updated) + days * 86_400_000);
    expect(weeklyFindings(stamps("47658453700"), [ended], at(IMPORT_DAYS - 0.1)).map((f) => f.level)).toEqual(["warning"]);
    expect(weeklyFindings(stamps("47658453700"), [ended], at(IMPORT_DAYS + 0.1)).map((f) => f.level)).toEqual(["error"]);
  });

  it("fails when the run in flight is not in the run list", () => {
    expect(weeklyFindings(stamps("404"), [run("7")], now).map((f) => [f.level, f.run])).toEqual([["error", "404"]]);
  });

  it("does not fail a scheduled run when a later run ended with success", () => {
    const runs = [run("10", { conclusion: "cancelled" }), run("11", { event: "workflow_dispatch", created: "2026-11-22T06:10:50Z" })];
    expect(weeklyFindings(stamps(), runs, now).map((f) => f.level)).toEqual(["notice"]);
  });

  it("fails a scheduled run when the later run has only a part of the data", () => {
    // Before this rule, an analysis of old records that passed made a cancelled weekly run a notice.
    for (const title of [ANALYSIS_TITLE, CONFIRM_TITLE, `${SHORT_TITLE} on joint-v3`]) {
      const later = run("11", { event: "workflow_dispatch", created: "2026-11-22T06:10:50Z", title });
      expect(weeklyFindings(stamps(), [run("10", { conclusion: "cancelled" }), later], now).map((f) => [f.level, f.run])).toEqual([["error", "10"]]);
      // The part run is also not the newest run of the schedule.
      const late = new Date(Date.parse("2026-11-16T04:21:48Z") + (SCHEDULE_DAYS + 0.5) * 86_400_000);
      expect(weeklyFindings(stamps(), [run("10"), later], late).map((f) => [f.level, f.run])).toEqual([["warning", "10"]]);
    }
  });

  it("checks only the newest scheduled run", () => {
    const runs = [run("10", { conclusion: "cancelled" }), run("12", { created: "2026-11-23T04:22:11Z" })];
    expect(weeklyFindings(stamps(), runs, now)).toEqual([]);
  });

  it("warns when no run started in the days of the schedule", () => {
    const late = new Date(Date.parse("2026-11-16T04:21:48Z") + (SCHEDULE_DAYS + 0.5) * 86_400_000);
    expect(weeklyFindings(stamps(), [run("10")], late).map((f) => f.level)).toEqual(["warning"]);
    const inTime = new Date(Date.parse("2026-11-16T04:21:48Z") + (SCHEDULE_DAYS - 0.5) * 86_400_000);
    expect(weeklyFindings(stamps(), [run("10")], inTime)).toEqual([]);
  });

  it("gives an error for each in-flight state that cannot end with data, over many orders of the run list", () => {
    // Each order of the list gives the same findings, because the rule sorts the runs by their start.
    const runs = [run("20", { conclusion: "cancelled", jobs: jobsOf1116 }), run("21", { created: "2026-11-10T04:00:00Z" }), run("22", { event: "push", created: "2026-11-17T00:00:00Z" })];
    const first = weeklyFindings(stamps(), runs, now);
    for (const order of [[0, 1, 2], [2, 1, 0], [1, 0, 2], [2, 0, 1]]) {
      expect(weeklyFindings(stamps(), order.map((i) => runs[i]!), now)).toEqual(first);
    }
    expect(first.map((f) => f.level)).toEqual(["error"]);
  });
});

describe("weeklyIds", () => {
  it("names each run in flight and the newest scheduled run, each one time", () => {
    const runs = [run("7"), run("8", { created: "2026-11-23T04:22:11Z" }), run("9", { event: "workflow_dispatch", created: "2026-11-24T00:00:00Z" })];
    expect(weeklyIds(stamps("9"), runs)).toEqual(["9", "8"]);
    expect(weeklyIds(stamps("8"), runs)).toEqual(["8"]);
  });
});

describe("weeklyLines", () => {
  it("gives the workflow command of each level, and a plain line for a notice", () => {
    const lines = weeklyLines([
      { level: "error", run: "1", text: "a" },
      { level: "warning", run: "2", text: "b" },
      { level: "notice", run: "3", text: "c" },
    ]);
    expect(lines).toEqual(["::error::a", "::warning::b", "c"]);
  });
});

describe("readRuns", () => {
  it("reads the output of gh run list, with an empty conclusion as null", () => {
    const listed = [{ databaseId: 50737782172, event: "workflow_dispatch", status: "queued", conclusion: "", createdAt: "2026-12-21T05:46:28Z", updatedAt: "2026-12-21T05:47:42Z" }];
    expect(readRuns(listed)).toEqual([{ id: "50737782172", event: "workflow_dispatch", status: "queued", conclusion: null, created: "2026-12-21T05:46:28Z", updated: "2026-12-21T05:47:42Z" }]);
    expect(readRuns([{ ...listed[0], displayTitle: "Joint bench" }])).toMatchObject([{ title: "Joint bench" }]);
  });

  it("gives a problem for a bad list", () => {
    expect(readRuns({})).toBe("The run list is not a JSON array.");
    expect(readRuns([{ event: "schedule" }])).toBe("The run 0 of the list has no databaseId.");
    expect(readRuns([{ databaseId: 1, event: "schedule", status: "completed", createdAt: "x" }])).toBe("The run 1 of the list has no updatedAt.");
  });
});

describe("readJobs", () => {
  it("reads the jobs API response", () => {
    expect(readJobs({ total_count: 1, jobs: [{ name: "run (28)", status: "completed", conclusion: "cancelled", id: 133571029585 }] })).toEqual([job("run (28)", "cancelled")]);
    expect(readJobs({ jobs: [{ name: "analyze", status: "queued", conclusion: null }] })).toEqual([job("analyze", null, "queued")]);
  });

  it("gives a problem for a bad response", () => {
    expect(readJobs(null)).toBe("The jobs response has no list jobs.");
    expect(readJobs({ jobs: [{ name: "x" }] })).toBe("The job 0 of the response has no name or no status.");
  });
});

describe("the workflow of the check", () => {
  const read = (name: string): string => readFileSync(new URL(`../../../.github/workflows/${name}`, import.meta.url), "utf8");

  it("starts when a run of the joint bench ends on main, and each day", () => {
    const text = read("weekly-check.yml");
    const name = /^name: (.+)$/m.exec(read("joint-bench.yml"))?.[1];
    expect(name).toBe("Joint bench");
    expect(text).toContain(`workflows: [${name}]`);
    expect(text).toMatch(/types: \[completed\]/);
    expect(text).toMatch(/schedule:[\s\S]*cron: "\d+ \d+ \* \* \*"/);
    expect(text).toContain("node scripts/weekly-check.ts check data/stamps.json");
  });
});
