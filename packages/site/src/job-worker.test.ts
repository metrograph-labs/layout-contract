// The worker of a page and its one job, with a worker of the test.
import { describe, expect, it } from "vitest";
import { FakeWorker } from "../test/page.ts";
import { JobWorker } from "./job-worker.ts";
import type { WorkerMessage } from "./protocol.ts";

const PARTS = { input: { kind: "build", dims: {}, count: 1, seed: 1 }, packs: [], routers: [] } as const;

/** This function gives a job worker with its workers and with each message that the page got. */
function setup(): { readonly jobs: JobWorker<string>; readonly workers: FakeWorker[]; readonly got: [string, string][] } {
  const workers: FakeWorker[] = [];
  const got: [string, string][] = [];
  const make = (): FakeWorker => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  };
  return { jobs: new JobWorker<string>(make, (m, asked) => got.push([m.type, asked])), workers, got };
}
const send = (worker: FakeWorker, data: WorkerMessage): void => worker.onmessage?.({ data } as MessageEvent<WorkerMessage>);

describe("JobWorker", () => {
  it("gives each message with what the page asked for, and keeps the worker for the next job", () => {
    const { jobs, workers, got } = setup();
    jobs.start("a", PARTS);
    expect([jobs.running, jobs.alive]).toEqual([true, true]);
    send(workers[0]!, { type: "done", job: 1, ms: 1 });
    expect(jobs.running).toBe(false);
    jobs.start("b", PARTS);
    send(workers[0]!, { type: "error", job: 2, message: "bad" });
    expect(got).toEqual([["done", "a"], ["error", "b"]]);
    expect(workers).toHaveLength(1);
    expect(workers[0]!.posted.map((j) => j.job)).toEqual([1, 2]);
  });

  it("stops a job that is not complete before the next job, and drops its messages", () => {
    const { jobs, workers, got } = setup();
    jobs.start("a", PARTS);
    jobs.start("b", PARTS);
    expect(workers.map((w) => w.ended)).toEqual([true, false]);
    send(workers[0]!, { type: "done", job: 1, ms: 1 });
    expect(got).toEqual([]);
    expect(jobs.running).toBe(true);
  });

  it("gives an error when the worker fails, and makes a new worker at the next start", () => {
    const { jobs, workers, got } = setup();
    jobs.start("a", PARTS);
    workers[0]!.onerror?.({ message: "" } as ErrorEvent);
    jobs.start("b", PARTS);
    workers[1]!.onmessageerror?.({} as MessageEvent);
    expect(got).toEqual([["error", "a"], ["error", "b"]]);
    expect([workers.length, jobs.running, jobs.alive]).toEqual([2, false, false]);
  });

  it("gives no error for a failure after a stop", () => {
    const { jobs, workers, got } = setup();
    jobs.start("a", PARTS);
    jobs.stop();
    workers[0]!.onerror?.({ message: "late" } as ErrorEvent);
    expect(got).toEqual([]);
    expect(jobs.running).toBe(false);
  });
});
