import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { nextNightProblem, readNights, type NightsState } from "./next-night.ts";

/** This function makes the nights of a state. */
const state = (...dates: string[]): NightsState => ({ epoch: "e1", nights: dates.map((date) => ({ date })) });

describe("nextNightProblem", () => {
  it("accepts the next night of the branch", () => {
    expect(nextNightProblem(state("2026-11-01", "2026-11-02"), state("2026-11-01"))).toBeNull();
  });

  it("accepts the first night of a new epoch", () => {
    expect(nextNightProblem(state("2026-11-02"), null)).toBeNull();
  });

  it("refuses a tree when the branch already has a later night", () => {
    expect(nextNightProblem(state("2026-11-01", "2026-11-02"), state("2026-11-01", "2026-11-02"))).toMatch(/removes the data of a night/);
    expect(nextNightProblem(state("2026-11-01", "2026-11-03"), state("2026-11-01", "2026-11-02"))).toMatch(/2026-11-03 comes after 2026-11-01/);
  });

  it("refuses a tree with no night", () => {
    expect(nextNightProblem(state(), null)).toMatch(/no night/);
  });
});

describe("nextNightProblem over the other epochs", () => {
  const other = (epoch: string, tree: string[] | null, branch: string[]) => {
    const nights = (dates: string[]): NightsState => ({ epoch, nights: dates.map((date) => ({ date })) });
    return { tree: tree === null ? null : nights(tree), branch: nights(branch) };
  };

  it("refuses a tree when the branch got a night of another epoch", () => {
    const text = nextNightProblem(state("2026-11-02"), null, [other("e2", ["2026-11-01"], ["2026-11-01", "2026-11-02"])]);
    expect(text).toMatch(/nights 2026-11-02 of the epoch e2/);
    expect(text).toMatch(/removes the data of a night/);
  });

  it("refuses a tree when the branch got an epoch that the tree does not have", () => {
    expect(nextNightProblem(state("2026-11-02"), null, [other("e2", null, ["2026-11-02"])])).toMatch(/epoch e2/);
  });

  it("accepts a tree with each night of the other epochs of the branch", () => {
    expect(nextNightProblem(state("2026-11-02"), null, [other("e0", ["2026-10-01", "2026-10-02"], ["2026-10-01", "2026-10-02"])])).toBeNull();
  });
});

describe("the push of a night in the workflows", () => {
  const read = (path: string): string => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");

  it("builds on the commit that the check read, so a night that arrives after the check stops the push", () => {
    for (const name of ["sweep.yml", "sweep-summarize.yml"]) {
      const workflow = read(`.github/workflows/${name}`);
      const built = 'git switch -C sweep-data "$BASE"';
      // A person applies the patch of the workflows. Until then, the text of the file comes from the patch.
      const patch = read("notes/all-workflow-changes.workflow.patch").split("diff --git ").find((part) => part.startsWith(`a/.github/workflows/${name} `)) ?? "";
      const text = workflow.includes(built) ? workflow : patch;
      expect(text, name).toContain(built);
      expect(text, name).toContain('echo "base=$base" >> "$GITHUB_OUTPUT"');
      expect(text, name).toContain("BASE: ${{ steps.next.outputs.base }}");
    }
  });

  it("does not read a failed read of the branch as a branch that does not exist", () => {
    for (const [name, reads] of [["sweep.yml", 3], ["sweep-summarize.yml", 2]] as const) {
      const workflow = read(`.github/workflows/${name}`);
      const patch = read("notes/all-workflow-changes.workflow.patch").split("diff --git ").find((part) => part.startsWith(`a/.github/workflows/${name} `)) ?? "";
      // The lines of the file after the patch: each added line of the patch, or the file when a person applied it.
      const text = workflow.includes("ls-remote") ? workflow : patch.split("\n").filter((line) => !line.startsWith("-")).join("\n");
      expect(text, name).not.toContain("if git fetch");
      expect(text.match(/git ls-remote --exit-code origin refs\/heads\/sweep-data/g), name).toHaveLength(reads);
      expect(text.match(/The read of the branch sweep-data failed with the code \$code/g), name).toHaveLength(reads);
    }
  });
});

describe("readNights", () => {
  it("reads the latest epoch of the tree and the same epoch of the branch", () => {
    const root = mkdtempSync(join(tmpdir(), "next-night-"));
    const write = (dir: string, epoch: string, s: NightsState) => {
      mkdirSync(join(root, dir, "epochs", epoch), { recursive: true });
      writeFileSync(join(root, dir, "epochs", epoch, "state.json"), JSON.stringify({ ...s, epoch }));
    };
    mkdirSync(join(root, "tree"), { recursive: true });
    writeFileSync(join(root, "tree", "index.json"), JSON.stringify({ latest: "e1" }));
    write("tree", "e1", state("2026-11-01", "2026-11-02"));
    write("branch", "e1", state("2026-11-01"));
    write("branch", "e0", state("2026-10-01"));
    // The tree does not have the epoch e0 of the branch, so a push removes its night.
    const lost = readNights(join(root, "tree"), join(root, "branch"));
    expect(nextNightProblem(lost.tree, lost.branch, lost.others)).toMatch(/nights 2026-10-01 of the epoch e0/);
    write("tree", "e0", state("2026-10-01"));
    const { tree, branch, others } = readNights(join(root, "tree"), join(root, "branch"));
    expect(others).toHaveLength(1);
    expect(nextNightProblem(tree, branch, others)).toBeNull();
    expect(readNights(join(root, "tree"), join(root, "none"))).toMatchObject({ branch: null, others: [] });
  });
});
