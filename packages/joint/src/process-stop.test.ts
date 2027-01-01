import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { caseProgress, startSupervisedProcess, type SupervisedCase, type SupervisedChild, type SupervisedEnd } from "@mark1russell7/rigor-bench/supervise";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openCase, superviseThroughStops } from "./process-stop.ts";

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "process-stop-"));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** This function gives the cases of one input. The router is the text after the sign `+`, and each router has its own group. */
const casesOf = (...ids: readonly string[]): SupervisedCase[] => ids.map((id) => ({ id, budgetMs: 60_000, groups: { route: id.split("+")[1]! } }));

/** This function gives the start of a false child. It runs the cases in order, and `fault` gives the exit code of the child at a case. */
function falseChild(progressFile: string, fault: (id: string) => number | null | undefined): (left: readonly string[]) => SupervisedChild {
  return (left) => {
    const progress = caseProgress(progressFile);
    let code: number | null = 0;
    for (const id of left) {
      progress.start(id, "route");
      const ended = fault(id);
      if (ended !== undefined) {
        code = ended;
        break;
      }
      progress.end(id);
    }
    return { stop: () => undefined, exited: Promise.resolve(code) };
  };
}

describe("openCase", () => {
  const line = (event: object): string => `${JSON.stringify(event)}\n`;
  it("gives the last case that started and did not end", () => {
    const text = line({ event: "start", id: "a", stage: "pack", at: 1 }) + line({ event: "end", id: "a" }) + line({ event: "start", id: "b", stage: "pack", at: 2 }) + line({ event: "start", id: "b", stage: "route", at: 3 });
    expect(openCase(text)).toEqual({ id: "b", stage: "route", at: 3 });
    expect(openCase(text + line({ event: "end", id: "b" }))).toBeUndefined();
    expect(openCase("")).toBeUndefined();
  });

  it("does not read a last line that the stop cut", () => {
    const start = line({ event: "start", id: "a", stage: "route", at: 1 });
    expect(openCase(`${start}{"event":"en`)).toEqual({ id: "a", stage: "route", at: 1 });
  });
});

describe("superviseThroughStops", () => {
  it("goes on with the other cases after a child that fills its heap", { timeout: 60_000 }, async () => {
    const progressFile = join(dir, "heap.log");
    const script = `
      const { appendFileSync } = require("node:fs");
      const write = (event) => appendFileSync(process.argv[1], JSON.stringify(event) + "\\n");
      for (const id of process.argv.slice(2)) {
        write({ event: "start", id, stage: "route", at: Date.now() });
        if (id === "b+loop") for (const full = []; ; ) full.push(new Array(1e5).fill(full.length));
        write({ event: "end", id });
      }`;
    const ended: [SupervisedEnd, boolean][] = [];
    const result = await superviseThroughStops({
      cases: casesOf("a+x", "b+loop", "c+x"),
      progressFile,
      pollMs: 20,
      start: (left) => startSupervisedProcess([process.execPath, "--max-old-space-size=40", "-e", script, progressFile, ...left]),
      onEnd: (end, stopped) => ended.push([end, stopped]),
    });
    expect(result).toMatchObject({ code: 0, starts: 3, left: [] });
    expect(ended).toEqual([[{ kind: "over-budget", id: "b+loop", stage: "route", budgetMs: expect.any(Number) as number }, true]]);
    expect(ended[0]![0].budgetMs).toBeGreaterThan(0);
  });

  it("stops the other cases of a router after 2 pairs that ended their process", async () => {
    const progressFile = join(dir, "group.log");
    const ends: string[] = [];
    const result = await superviseThroughStops({
      cases: casesOf("a+loop", "b+loop", "c+loop", "d+loop", "a+x"),
      progressFile,
      pollMs: 1,
      start: falseChild(progressFile, (id) => (id.endsWith("+loop") ? null : undefined)),
      onEnd: (end, stopped) => ends.push(`${end.id} ${end.kind} ${stopped}`),
    });
    expect(ends).toEqual(["a+loop over-budget true", "b+loop over-budget true", "c+loop not-run false", "d+loop not-run false"]);
    expect(result).toMatchObject({ code: 0, starts: 5, left: [] });
    expect(result.ends.map((end) => end.id)).toEqual(["a+loop", "b+loop", "c+loop", "d+loop"]);
  });

  it("measures a case that ended its process one time, and gives it no end", async () => {
    const progressFile = join(dir, "retry.log");
    const retries: string[] = [];
    let first = true;
    const fault = (id: string): null | undefined => {
      if (id !== "b+y" || !first) return undefined;
      first = false;
      return null;
    };
    const result = await superviseThroughStops({ cases: casesOf("a+x", "b+y", "c+z"), progressFile, pollMs: 1, start: falseChild(progressFile, fault), onRetry: (id) => retries.push(id), onEnd: () => expect.unreachable() });
    expect(result).toMatchObject({ code: 0, starts: 2, left: [], ends: [], stopped: [] });
    expect(retries).toEqual(["b+y"]);
  });

  it("does not count a case two times when the next child ends before its first case", async () => {
    const progressFile = join(dir, "twice.log");
    const ends: string[] = [];
    let children = 0;
    const result = await superviseThroughStops({
      cases: [{ id: "a+r", budgetMs: 20, groups: { route: "r" } }, ...casesOf("b+r")],
      progressFile,
      pollMs: 1,
      start: () => {
        children += 1;
        if (children > 1) return { stop: () => undefined, exited: Promise.resolve(null) };
        caseProgress(progressFile).start("a+r", "route");
        const { promise, resolve } = Promise.withResolvers<number | null>();
        return { stop: () => resolve(null), exited: promise };
      },
      onEnd: (end, stopped) => ends.push(`${end.id} ${end.kind} ${stopped}`),
    });
    expect(ends).toEqual(["a+r over-budget false"]);
    expect(result).toMatchObject({ code: null, starts: 2, left: ["b+r"], stopped: [] });
  });

  it("ends the run at an exit code, because that is a fault of the code", async () => {
    const progressFile = join(dir, "code.log");
    const result = await superviseThroughStops({ cases: casesOf("a+x", "b+y", "c+z"), progressFile, pollMs: 1, start: falseChild(progressFile, (id) => (id === "b+y" ? 1 : undefined)), onEnd: () => expect.unreachable() });
    expect(result).toMatchObject({ code: 1, starts: 1, left: ["b+y", "c+z"], stopped: [] });
  });

  it("ends the run after the most stops, and when no case ran", async () => {
    const progressFile = join(dir, "most.log");
    const run = (stops: number, fault: (id: string) => null | undefined) => superviseThroughStops({ cases: casesOf("a+x", "b+y", "c+z"), progressFile, pollMs: 1, stops, start: falseChild(progressFile, fault), onEnd: () => undefined });
    expect(await run(4, () => null)).toMatchObject({ code: null, starts: 5, left: ["c+z"] });
    const silent = await superviseThroughStops({ cases: casesOf("a+x"), progressFile, pollMs: 1, start: () => ({ stop: () => undefined, exited: Promise.resolve(null) }), onEnd: () => expect.unreachable() });
    expect(silent).toMatchObject({ code: null, starts: 1, left: ["a+x"] });
  });
});
