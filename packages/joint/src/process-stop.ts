// The run of supervised cases that goes on after a case ended its process (docs/JOINT-BENCH.md, "A time budget for each pair").
// `superviseCases` of rigor-bench ends the run when a child ends without a stop. One pair with a full heap then takes each later pair of its shard.
import { readFileSync } from "node:fs";
import { type SupervisedEnd, type SuperviseOptions, type SuperviseResult, superviseCases } from "@mark1russell7/rigor-bench/supervise";

/**
 * The count of ended processes that one shard takes. The next one ends the shard as failed.
 * A shard has approximately 4 inputs. Two routers that fill the heap on each of them give 16 stops, because each router and input stops after 2 overruns.
 */
export const PROCESS_STOPS = 20;

/** The cause in the budget facts of a pair that ended its process. */
export const PROCESS_ENDED = "process ended";

/** A case that runs at the end of a progress file. */
export interface OpenCase {
  readonly id: string;
  readonly stage: string;
  /** The time of the start of the stage, in milliseconds. */
  readonly at: number;
}

/** This function gives the case that started and did not end, from the text of a progress file. */
export function openCase(progress: string): OpenCase | undefined {
  let open: OpenCase | undefined;
  for (const line of progress.split("\n")) {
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
  /** The count of ended processes that the run takes. The default is `PROCESS_STOPS`. */
  readonly stops?: number;
}

/**
 * This function runs the cases as `superviseCases`, and it goes on after a case that ended its process by a signal.
 *
 * - V8 ends a process with a full heap by a signal, and so does the system when the memory is full.
 * - Such a case ends as `over-budget`. Its `budgetMs` is the time from the start of its stage to the end of the process.
 * - The case counts as an overrun of its group. Thus after 2 of them, the other cases of the group do not run.
 * - A child that ends with an exit code ends the run. An exit code is a fault of the code and not of one case.
 * - A signal between two cases, or a signal after `stops` stops, also ends the run.
 */
export async function superviseThroughStops({ stops = PROCESS_STOPS, onEnd, ...options }: StopOptions): Promise<SuperviseResult & { readonly stopped: readonly SupervisedEnd[] }> {
  const done = new Set(options.done ?? []);
  const earlier = [...(options.earlier ?? [])];
  const ends: SupervisedEnd[] = [];
  const stopped: SupervisedEnd[] = [];
  let starts = 0;
  for (;;) {
    const result = await superviseCases({ ...options, done, earlier, onEnd: (end) => onEnd(end, false) });
    starts += result.starts;
    ends.push(...result.ends);
    const open = result.code === null && result.left.length > 0 && stopped.length < stops ? openCase(readFileSync(options.progressFile, "utf8")) : undefined;
    if (open === undefined) return { ...result, starts, ends, stopped };
    const end: SupervisedEnd = { kind: "over-budget", id: open.id, stage: open.stage, budgetMs: Math.max(0, Date.now() - open.at) };
    onEnd(end, true);
    ends.push(end);
    stopped.push(end);
    earlier.push(...result.ends, end);
    const left = new Set(result.left);
    for (const { id } of options.cases) if (!left.has(id)) done.add(id);
  }
}
