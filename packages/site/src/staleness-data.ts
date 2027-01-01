/**
 * The choice of the staleness verdict that the site shows (`docs/JOINT-BENCH.md`, "The staleness read").
 * Each staleness read in CI gives one verdict as an artifact. The page uses only a verdict of the run of its stamp.
 * This module has no file access and no network. The script `scripts/weekly-data.ts` reads the facts.
 */

import { readStalenessVerdict, type StalenessVerdictFile } from "@layout-contract/joint/browser";

/** The name of the artifact of a verdict, from the workflow `staleness.yml`. */
export const VERDICT_ARTIFACT = "staleness-verdict";

/** The count of the newest verdicts that the site reads. Each read is one download. */
export const VERDICT_LOOK = 5;

/** The fields of an artifact in the answer of the GitHub API that the choice reads. */
export interface ListedArtifact {
  readonly name: string;
  readonly expired: boolean;
  readonly created_at: string;
  readonly workflow_run: { readonly id: number; readonly head_branch: string; readonly repository_id: number; readonly head_repository_id: number } | null;
}

/** The result of a choice: the verdict, if the site takes one, and the reason of each verdict that it does not take. */
export interface VerdictChoice {
  readonly taken?: StalenessVerdictFile;
  readonly left: readonly string[];
  readonly failed: readonly string[];
}

/** This function gives the runs on main with a verdict that GitHub still has, the newest first. A branch of a fork can also have the name `main`, so its run is not in the list. */
export function verdictRuns(artifacts: readonly ListedArtifact[]): string[] {
  return artifacts
    .flatMap(({ name, expired, created_at, workflow_run: run }) =>
      run !== null && name === VERDICT_ARTIFACT && !expired && run.head_branch === "main" && run.head_repository_id === run.repository_id ? [{ id: String(run.id), at: Date.parse(created_at) }] : [],
    )
    .sort((a, b) => b.at - a.at)
    .map((run) => run.id);
}

/**
 * This function chooses the newest verdict of the run of the stamps.
 * A verdict of another full run tells nothing about the data of the page. A read with no verdict (`no read`) tells nothing too, so it does not replace a verdict. A bad file or a failed download does not hide the older verdicts.
 * A verdict that is not newer than the file of the site ends the search, so a build with no new read changes no file.
 *
 * @param runs - The runs with a verdict, the newest first (`verdictRuns`).
 * @param stamped - The id of the run of the stamps.
 * @param current - The verdict that the site has, or `undefined` when it has none.
 * @param read - The read of the content of the verdict of a run. The function calls it at most `VERDICT_LOOK` times.
 */
export function chosenVerdict(runs: readonly string[], stamped: string, current: StalenessVerdictFile | undefined, read: (run: string) => unknown): VerdictChoice {
  const left: string[] = [];
  const failed: string[] = [];
  for (const id of runs.slice(0, VERDICT_LOOK)) {
    let file: StalenessVerdictFile | string[];
    try {
      file = readStalenessVerdict(read(id));
    } catch (error) {
      failed.push(`the verdict of the run ${id} is not known: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    if (Array.isArray(file)) failed.push(`the verdict of the run ${id} is not good: ${file.join(" ")}`);
    else if (file.run !== stamped) left.push(`the verdict of the run ${id} is of the full run ${file.run}, and the page shows the run ${stamped}`);
    else if (file.outcome === "no read") left.push(`the read of the run ${id} gave no verdict`);
    else if (current !== undefined && current.run === stamped && Date.parse(current.at) >= Date.parse(file.at)) break;
    else return { taken: file, left, failed };
  }
  return { left, failed };
}
