import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("../scripts/bench-text.ts", import.meta.url));

/** This function starts the text bench with a command that it refuses, and gives its exit code and its error text. No case gets a time. */
function refusal(...args: readonly string[]): { readonly status: number | null; readonly error: string } {
  const { status, stderr } = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
  return { status, error: stderr };
}

const FILES = ["--base", "no-base.js", "--head", "no-head.js"] as const;

// The option reader is `benchOptions` of rigor-bench. A reader that drops a word it does not know times the default and not the command.
describe("the command line of bench-text.ts", { timeout: 60_000 }, () => {
  it.each([
    ["an option that it does not have", [...FILES, "--round", "32"], "--round"],
    ["an option with no value", [...FILES, "--rounds"], "--rounds"],
    ["a word with no option", [...FILES, "32"], "32"],
    ["a command with no head", ["--base", "no-base.js"], "--head"],
    ["an odd count of rounds", [...FILES, "--rounds", "7"], "--rounds"],
    ["a count of rounds below 6", [...FILES, "--rounds", "4"], "--rounds"],
    ["a limit of 1", [...FILES, "--limit", "1"], "--limit"],
    ["a batch of no time", [...FILES, "--target-ms", "0"], "--target-ms"],
  ] as const)("refuses %s", (_, args, named) => {
    const { status, error } = refusal(...args);
    expect(status).toBe(1);
    expect(error).toContain(named);
    expect(error).not.toContain("ERR_MODULE_NOT_FOUND");
  });

  it("reads a good command, and then stops at the file that does not exist", () => {
    const { status, error } = refusal(...FILES, "--rounds", "8", "--target-ms", "0.5", "--limit", "1.5");
    expect(status).toBe(1);
    expect(error).toContain("ERR_MODULE_NOT_FOUND");
    expect(error).toContain("no-base.js");
  });
});
