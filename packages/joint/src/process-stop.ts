// The run of supervised cases that goes on after a case ended its process (docs/JOINT-BENCH.md, "A time budget for each pair").
// `superviseCases` of rigor-bench ends the run when a child ends without a stop. One pair with a full heap then takes each later pair of its shard.
import { readFileSync } from "node:fs";
import { type SupervisedEnd, type SuperviseOptions, type SuperviseResult, superviseCases } from "@mark1russell7/rigor-bench/supervise";

/**
 * The count of ended processes that one shard takes. The next one ends the shard as failed.
 * A shard has approximately 4 inputs. Two routers that fill the heap on each of them give 32 ends.
 * There are 2 pairs for each router and input, and 2 processes for each pair.
 */
export const PROCESS_STOPS = 40;

/** A case that runs at the end of a progress file. */
export interface OpenCase {
  readonly id: string;
  readonly stage: string;
  /** The time of the start of the stage, in milliseconds. */
  readonly at: number;
}

/** This function gives the case that started and did not end, from the text of a progress file. A last line with no line end is cut, so the function does not read it. */
export function openCase(progress: string): OpenCase | undefined {
  let open: OpenCase | undefined;
  for (const line of progress.split("\n").slice(0, -1)) {
    if (line === "") continue;
    const event = JSON.parse(line) as { readonly event: string; readonly id: string; readonly stage?: string; readonly at?: number };
    if (event.event === "start") open = { id: event.id, stage: event.stage ?? "", at: event.at ?? 0 };
    else if (event.id === open?.id) open = undefined;
  }
  return open;
}

/** The options of `superviseThroughStops`. `onEnd` gets `stopped` as `true` when the case ended its process. */
export interface StopOptions extends Omit<SuperviseOptions, "onEnd" | "now"> {
  readonly onEnd: (end: SupervisedEnd, stopped: boolean) => void;
  /** This function gets the id of a case that runs again, because its process ended one time. */
  readonly onRetry?: (id: string) => void;
  /** The count of ended processes that the run takes. The default is `PROCESS_STOPS`. */
  readonly stops?: number;
}

/**
 * This function runs the cases as `superviseCases`, and it goes on after a case that ended its process by a signal.
 *
 * - V8 ends a process with a full heap by a signal, and so does the system when the memory is full.
 * - The case can be innocent: the cases before it also used the memory. Thus it runs one more time, as the first case of a new process.
 * - A case that ends its process two times ends as `over-budget`. Its `budgetMs` is the time from the start of its stage to the last end.
 * - The case counts as an overrun of its group. Thus after 2 of them, the other cases of the group do not run.
 * - A child that ends with an exit code ends the run. An exit code is a fault of the code and not of one case.
 * - A signal between two cases, or a signal after `stops` ended processes, also ends the run.
 */
export async function superviseThroughStops({ stops = PROCESS_STOPS, onEnd, onRetry, ...options }: StopOptions): Promise<SuperviseResult & { readonly stopped: readonly SupervisedEnd[] }> {
  const done = new Set(options.done ?? []);
  const earlier = [...(options.earlier ?? [])];
  const ends: SupervisedEnd[] = [];
  const stopped: SupervisedEnd[] = [];
  const retried = new Set<string>();
  let starts = 0;
  for (let processes = 0; ; processes += 1) {
    const result = await superviseCases({ ...options, done, earlier, onEnd: (end) => onEnd(end, false) });
    starts += result.starts;
    ends.push(...result.ends);
    const open = result.code === null && processes < stops ? openCase(readFileSync(options.progressFile, "utf8")) : undefined;
    // The file also has the start of a case that the supervisor stopped for its budget. That case has its end, so it is not left.
    if (open === undefined || !result.left.includes(open.id)) return { ...result, starts, ends, stopped };
    const left = new Set(result.left);
    for (const { id } of options.cases) if (!left.has(id)) done.add(id);
    earlier.push(...result.ends);
    if (!retried.has(open.id)) {
      retried.add(open.id);
      onRetry?.(open.id);
      continue;
    }
    const end: SupervisedEnd = { kind: "over-budget", id: open.id, stage: open.stage, budgetMs: Math.max(0, Date.now() - open.at) };
    onEnd(end, true);
    ends.push(end);
    stopped.push(end);
    earlier.push(end);
  }
}
