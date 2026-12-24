// The check before a job writes a data tree to the branch `sweep-data` (`docs/SWEEP.md`).
// A night comes from the state that the branch had when the night started. If the branch got another night since then, a push of the tree removes that night.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** The nights of a state of an epoch, as the data tree keeps them. */
export interface NightsState {
  readonly epoch: string;
  readonly nights: readonly { readonly date: string }[];
}

/** An epoch of the branch that is not the latest epoch of the tree. `tree` is `null` when the tree does not have the epoch. */
export interface OtherEpoch {
  readonly tree: NightsState | null;
  readonly branch: NightsState;
}

/**
 * This function gives the problem of a push of a tree, or `null` when the push adds only the last night of the tree.
 * The branch must have the nights of the tree before its last night, in the same order.
 * The tree must have each night of the `others`, because two runs with different engines write two epochs.
 */
export function nextNightProblem(tree: NightsState, branch: NightsState | null, others: readonly OtherEpoch[] = []): string | null {
  const dates = tree.nights.map((n) => n.date);
  const last = dates.at(-1);
  if (last === undefined) return `The tree of the epoch ${tree.epoch} has no night.`;
  const expected = dates.slice(0, -1);
  const before = branch?.nights.map((n) => n.date) ?? [];
  if (JSON.stringify(before) !== JSON.stringify(expected))
    return `The branch has the nights ${before.join(", ") || "none"} of the epoch ${tree.epoch}, but the night ${last} comes after ${expected.join(", ") || "none"}. A push removes the data of a night.`;
  for (const other of others) {
    const kept = new Set(other.tree?.nights.map((n) => n.date));
    const lost = other.branch.nights.map((n) => n.date).filter((date) => !kept.has(date));
    if (lost.length > 0) return `The tree does not have the nights ${lost.join(", ")} of the epoch ${other.branch.epoch} of the branch. A push removes the data of a night.`;
  }
  return null;
}

/** This function reads the state of the latest epoch of a data tree, and of that epoch in a copy of the branch. It also reads each other epoch of the branch. */
export function readNights(treeDir: string, branchDir: string): { tree: NightsState; branch: NightsState | null; others: OtherEpoch[] } {
  const read = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));
  const stateOf = (dir: string, epoch: string): NightsState | null => {
    const file = join(dir, "epochs", epoch, "state.json");
    return existsSync(file) ? (read(file) as NightsState) : null;
  };
  const { latest } = read(join(treeDir, "index.json")) as { latest: string };
  const tree = read(join(treeDir, "epochs", latest, "state.json")) as NightsState;
  const epochs = join(branchDir, "epochs");
  const names = existsSync(epochs) ? readdirSync(epochs).filter((epoch) => epoch !== latest).sort() : [];
  const others = names.flatMap((epoch): OtherEpoch[] => {
    const branch = stateOf(branchDir, epoch);
    return branch === null ? [] : [{ tree: stateOf(treeDir, epoch), branch }];
  });
  return { tree, branch: stateOf(branchDir, latest), others };
}
