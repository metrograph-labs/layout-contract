// The tests of the choice of the staleness verdict: which runs have one, which verdict the site takes, and what a bad file does.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readStalenessVerdict, type StalenessVerdictFile } from "@layout-contract/joint/browser";
import { describe, expect, it } from "vitest";
import { chosenVerdict, type ListedArtifact, VERDICT_ARTIFACT, VERDICT_LOOK, verdictRuns } from "./staleness-data.ts";

const source = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");

const artifact = (id: number, created_at: string, over: Partial<ListedArtifact> = {}, run: Partial<NonNullable<ListedArtifact["workflow_run"]>> = {}): ListedArtifact => ({
  name: VERDICT_ARTIFACT,
  expired: false,
  created_at,
  workflow_run: { id, head_branch: "main", repository_id: 1, head_repository_id: 1, ...run },
  ...over,
});
const verdict = (run: string, at: string): StalenessVerdictFile => ({ schema: "staleness-verdict/1", run, engines: { packing: "0.8.0" }, at, outcome: "changed", cases: 300, compared: 300, moved: 4, measuresOnly: 1, over: 0 });

describe("verdictRuns", () => {
  it("gives the runs on main with a verdict, the newest first", () => {
    expect(verdictRuns([artifact(1, "2026-12-01T00:00:00Z"), artifact(2, "2026-12-03T00:00:00Z"), artifact(3, "2026-12-02T00:00:00Z")])).toEqual(["2", "3", "1"]);
  });

  it("leaves out an expired artifact, another artifact, another branch, a fork and an artifact with no run", () => {
    const at = "2026-12-01T00:00:00Z";
    expect(verdictRuns([artifact(1, at, { expired: true }), artifact(2, at, { name: "x" }), artifact(3, at, {}, { head_branch: "x" }), artifact(4, at, {}, { head_repository_id: 9 }), artifact(5, at, { workflow_run: null })])).toEqual([]);
  });
});

describe("chosenVerdict", () => {
  const files: Record<string, unknown> = { a: verdict("8", "2026-12-04T00:00:00Z"), b: verdict("7", "2026-12-03T00:00:00Z"), c: verdict("7", "2026-12-02T00:00:00Z"), bad: { schema: "x" } };
  const read = (id: string): unknown => {
    if (files[id] === undefined) throw new Error("no download");
    return files[id];
  };

  it("takes the newest verdict of the run of the stamps, and tells why it leaves a newer one", () => {
    expect(chosenVerdict(["a", "b", "c"], "7", undefined, read)).toEqual({ taken: files["b"], left: ["the verdict of the run a is of the full run 8, and the page shows the run 7"], failed: [] });
  });

  it("does not take a read with no verdict, and keeps or finds the verdict before it", () => {
    const withBlank = (id: string): unknown => (id === "blank" ? { ...verdict("7", "2026-12-05T00:00:00Z"), outcome: "no read", compared: 0, moved: 0, measuresOnly: 0 } : read(id));
    const left = ["the read of the run blank gave no verdict"];
    expect(chosenVerdict(["blank", "b"], "7", undefined, withBlank)).toEqual({ taken: files["b"], left, failed: [] });
    expect(chosenVerdict(["blank", "b"], "7", files["b"] as StalenessVerdictFile, withBlank)).toEqual({ left, failed: [] });
  });

  it("takes nothing when the site has this verdict or a newer one, and replaces a verdict of an older full run", () => {
    expect(chosenVerdict(["b", "c"], "7", files["b"] as StalenessVerdictFile, read)).toEqual({ left: [], failed: [] });
    expect(chosenVerdict(["c"], "7", files["b"] as StalenessVerdictFile, read).taken).toBeUndefined();
    expect(chosenVerdict(["c"], "7", verdict("6", "2026-12-30T00:00:00Z"), read).taken).toBe(files["c"]);
  });

  it("goes past a bad file and a failed download to the older verdict", () => {
    const choice = chosenVerdict(["gone", "bad", "c"], "7", undefined, read);
    expect(choice.taken).toBe(files["c"]);
    expect(choice.failed).toHaveLength(2);
    expect(choice.failed[0]).toBe("the verdict of the run gone is not known: no download");
    expect(choice.failed[1]).toContain("the verdict of the run bad is not good: ");
  });

  it("reads a limited count of verdicts", () => {
    let reads = 0;
    const runs = Array.from({ length: VERDICT_LOOK + 3 }, (_, i) => String(i));
    expect(chosenVerdict(runs, "7", undefined, () => (reads++, files["a"])).left).toHaveLength(VERDICT_LOOK);
    expect(reads).toBe(VERDICT_LOOK);
  });
});

describe("the files of the site and of the workflow", () => {
  it("has a good verdict file, and the workflow writes the artifact that the script reads", () => {
    expect(Array.isArray(readStalenessVerdict(JSON.parse(source("../data/staleness.json"))))).toBe(false);
    expect(source("../../../.github/workflows/staleness.yml")).toContain(`name: ${VERDICT_ARTIFACT}\n`);
  });
});
