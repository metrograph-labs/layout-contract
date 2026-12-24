// The worker of a joint page and its one job. The two pages use it, so a job has the same start, stop and end on each page.
import type { RunJob, WorkerMessage } from "./protocol.ts";

/** The parts of a `Worker` that a page uses. */
export type PageWorker = Pick<Worker, "onmessage" | "onerror" | "onmessageerror" | "postMessage" | "terminate">;

/** A job without its type and its number. `JobWorker` gives them. */
export type JobParts = Omit<RunJob, "type" | "job">;

/**
 * The worker of a page. It operates one job at a time, and `asked` is what the page asked for at the start of the job.
 * The page draws the result from `asked`, because a person can change the forms during a run.
 */
export class JobWorker<T> {
  readonly #make: () => PageWorker;
  readonly #listen: (message: WorkerMessage, asked: T) => void;
  #worker: PageWorker | undefined;
  #job = 0;
  #running = false;

  /** This constructor makes no worker. The first job makes it with `make`. The function `listen` gets each message of the last job. */
  constructor(make: () => PageWorker, listen: (message: WorkerMessage, asked: T) => void) {
    this.#make = make;
    this.#listen = listen;
  }

  /** The value is `true` between the start and the end of a job. */
  get running(): boolean {
    return this.#running;
  }

  /** The value is `true` when the page has a worker: after the first start, until a stop or a failure. */
  get alive(): boolean {
    return this.#worker !== undefined;
  }

  /** This function starts a job. A job that is not complete stops first, because a worker operates its jobs one after the other. */
  start(asked: T, parts: JobParts): void {
    if (this.#running) this.stop();
    const job = ++this.#job;
    this.#running = true;
    const worker = (this.#worker ??= this.#make());
    worker.onmessage = (e: MessageEvent<WorkerMessage>) => {
      if (e.data.job !== this.#job) return;
      if (e.data.type === "done" || e.data.type === "error") this.#running = false;
      this.#listen(e.data, asked);
    };
    // A worker with a file that does not load sends no message. Without these two handlers, the page waits with no end.
    const fail = (reason: string): void => {
      if (job !== this.#job) return;
      const running = this.#running;
      this.stop();
      if (running) this.#listen({ type: "error", job, message: reason }, asked);
    };
    worker.onerror = (e: ErrorEvent) => fail(e.message ? `The worker of the page failed: ${e.message}` : "The worker of the page did not load. Load the page again.");
    worker.onmessageerror = () => fail("The page cannot read a message of its worker.");
    worker.postMessage({ type: "run", job, ...parts } satisfies RunJob);
  }

  /** This function ends the worker and its job. The page gets no more messages of the job, and the next start makes a new worker. */
  stop(): void {
    this.#worker?.terminate();
    this.#worker = undefined;
    this.#job++;
    this.#running = false;
  }
}

/** This function makes the worker of the joint pages. */
export const jointWorker = (): PageWorker => new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
