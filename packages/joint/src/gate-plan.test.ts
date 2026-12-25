// The first step of the memory gate (`.github/workflows/memory-probe.yml`): it runs the script of the step with a false `gh`, so each decision has a test.
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { describe, expect, it } from "vitest";

const text = readFileSync(new URL("../../../.github/workflows/memory-probe.yml", import.meta.url), "utf8").replace(/\r\n/g, "\n");

/** This function gives the script of the step `changed`, with no indent. */
function stepScript(): string {
  const start = text.indexOf("- id: changed");
  const run = text.indexOf("        run: |\n", start) + "        run: |\n".length;
  const lines: string[] = [];
  for (const line of text.slice(run).split("\n")) {
    if (line !== "" && !line.startsWith("          ")) break;
    lines.push(line.slice(10));
  }
  return lines.join("\n");
}

/** The facts of one start of the step. `gate` is the commit and the conclusion of the last nightly gate. */
interface Start {
  readonly event: "schedule" | "workflow_run";
  readonly sweepStart?: string;
  readonly sweepTitle?: string;
  readonly gate: string;
  readonly sweepsToday?: number;
}

/** This function runs the step with a `gh` that gives fixed answers. */
function plan({ event, sweepStart, sweepTitle = "Sweep", gate, sweepsToday = 0 }: Start): { status: number | null; out: string; skip: string | undefined } {
  const dir = mkdtempSync(join(tmpdir(), "gate-plan-"));
  const gh = join(dir, "gh");
  writeFileSync(gh, `#!/bin/sh\ncase "$*" in *sweep.yml*) echo ${sweepsToday};; *memory-probe.yml*) echo 11;; *"run view 11"*) echo "${gate}";; *) exit 9;; esac\n`);
  chmodSync(gh, 0o755);
  const output = join(dir, "output");
  writeFileSync(output, "");
  const run = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", stepScript()], {
    encoding: "utf8",
    env: { PATH: `${dir}${delimiter}${process.env["PATH"] ?? ""}`, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: join(dir, "summary"), REPO: "a/b", EVENT: event, SHA: "new", SWEEP_START: sweepStart ?? "", SWEEP_TITLE: event === "workflow_run" ? sweepTitle : "" },
  });
  return { status: run.status, out: run.stdout + run.stderr, skip: /^skip=(.*)$/m.exec(readFileSync(output, "utf8"))?.[1] };
}

// 2026-12-20 is a Sunday.
const SUNDAY = "2026-12-20T03:09:00Z";
const MONDAY = "2026-12-21T03:09:00Z";

// The script needs bash and the `date` of GNU, as on the runner of the workflow.
describe.runIf(process.platform === "linux")("the first step of the memory gate", () => {
  it("warns when a skip follows a gate that failed on an earlier commit", () => {
    const { status, out, skip } = plan({ event: "workflow_run", sweepStart: MONDAY, gate: "old failure" });
    expect([status, skip]).toEqual([0, "true"]);
    expect(out).toContain("::warning::The last nightly gate failed on old, and no gate has examined new.");
  });

  it("gives no warning when the last gate passed", () => {
    const { status, out, skip } = plan({ event: "workflow_run", sweepStart: MONDAY, gate: "old success" });
    expect([status, skip]).toEqual([0, "true"]);
    expect(out).not.toContain("::warning::");
  });

  it("runs the gate after the sweep of a Sunday, also when that sweep ends on a Monday", () => {
    expect(plan({ event: "workflow_run", sweepStart: SUNDAY, gate: "old failure" })).toMatchObject({ status: 0, skip: "false" });
  });

  it("does not run the gate after a trial night on a named space, because the scheduled sweep can still run", () => {
    const title = /format\('(Sweep, space )\{0\}'/.exec(readFileSync(new URL("../../../.github/workflows/sweep.yml", import.meta.url), "utf8"))![1]!;
    expect(plan({ event: "workflow_run", sweepStart: SUNDAY, sweepTitle: `${title}engines`, gate: "old success" })).toMatchObject({ status: 0, skip: "true" });
    // The fallback of a Sunday does not count such a night as the sweep of the day.
    expect(text).toContain(`(.displayTitle | startswith(\\"${title}\\") | not)`);
  });

  it("fails while main is on the commit of a failed gate, and stops green on the commit of a pass", () => {
    expect(plan({ event: "workflow_run", sweepStart: SUNDAY, gate: "new failure" }).status).toBe(1);
    expect(plan({ event: "workflow_run", sweepStart: SUNDAY, gate: "new success" })).toMatchObject({ status: 0, skip: "true" });
  });

  it("leaves the gate to the sweep when a sweep started on the same day", () => {
    expect(plan({ event: "schedule", gate: "old success", sweepsToday: 1 })).toMatchObject({ status: 0, skip: "true" });
  });
});
