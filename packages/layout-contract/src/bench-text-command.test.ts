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
    ["an option that it does not have", [...FILES, "--round", "32"], "--round is not an option of this program."],
    ["an option with no value", [...FILES, "--rounds"], "--rounds has no value."],
    ["a word with no option", [...FILES, "32"], 'The word "32" belongs to no option.'],
    ["a command with no head", ["--base", "no-base.js"], "--head is missing."],
    ["an odd count of rounds", [...FILES, "--rounds", "7"], "--rounds is an even whole number, not 7."],
    ["a count of rounds below 6", [...FILES, "--rounds", "4"], '--rounds is an integer of 6 or more, not "4".'],
    ["a limit of 1", [...FILES, "--limit", "1"], "--limit is a ratio above 1, not 1."],
    ["a batch of no time", [...FILES, "--target-ms", "0"], "--target-ms is a number above 0, not 0."],
  ] as const)("refuses %s", (_, args, fault) => {
    const { status, error } = refusal(...args);
    expect(status).toBe(1);
    // The usage text names each option, so only the full sentence of the fault proves the cause.
    expect(error).toContain(fault);
  });

  it("reads a good command, and then stops at the file that does not exist", () => {
    const { status, error } = refusal(...FILES, "--rounds", "8", "--target-ms", "0.5", "--limit", "1.5");
    expect(status).toBe(1);
    expect(error).toContain("ERR_MODULE_NOT_FOUND");
    expect(error).toContain("no-base.js");
  });
});
