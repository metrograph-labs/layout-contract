import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { parseCliOptions, type CliOptions } from "./cli-options.ts";

const OPTIONS: CliOptions = {
  out: {},
  shards: { type: "integer", min: 1 },
  deadline: { type: "number", min: 0 },
  mode: { choices: ["on", "off"] },
  total: { optionalValue: true },
  seed: { type: "number" },
};

describe("parseCliOptions", () => {
  it("reads --name value pairs, and keeps the text of each value", () => {
    expect(parseCliOptions(OPTIONS, ["--out", "dir", "--shards", "3", "--deadline", "1.5", "--mode", "on"])).toEqual({ out: "dir", shards: "3", deadline: "1.5", mode: "on" });
    expect(parseCliOptions(OPTIONS, [])).toEqual({});
    expect(parseCliOptions(OPTIONS, ["--out", ""])).toEqual({ out: "" });
    expect(parseCliOptions(OPTIONS, ["--out", "a b", "--out", "c"])).toEqual({ out: "c" });
    expect(parseCliOptions(OPTIONS, ["--out=x"])).toEqual({ out: "x" });
  });

  it("refuses a name that the table does not have, and says which names it has", () => {
    expect(() => parseCliOptions(OPTIONS, ["--shard", "1"])).toThrow(RangeError);
    expect(() => parseCliOptions(OPTIONS, ["--shard", "1"])).toThrow(/--shard.*The options are --deadline --mode --out --seed --shards --total\./);
    expect(() => parseCliOptions({}, ["--x", "1"])).toThrow(/The options are none\./);
  });

  it("refuses a name with no value, an argument that is not an option, and a value that is another option", () => {
    expect(() => parseCliOptions(OPTIONS, ["--out"])).toThrow(RangeError);
    expect(() => parseCliOptions(OPTIONS, ["--out", "--shards", "2"])).toThrow(RangeError);
    expect(() => parseCliOptions(OPTIONS, ["stray"])).toThrow(RangeError);
    expect(() => parseCliOptions(OPTIONS, ["--out", "a", "stray"])).toThrow(RangeError);
  });

  it("checks a number option and names it", () => {
    for (const bad of ["x", "", "1.5", "0", "Infinity", "NaN", "1e999"]) expect(() => parseCliOptions(OPTIONS, ["--shards", bad]), bad).toThrow(/The option --shards is a whole number of 1 or more/);
    expect(() => parseCliOptions(OPTIONS, ["--shards=-1"])).toThrow(/The option --shards is a whole number of 1 or more, not "-1"/);
    // A value that starts with a dash needs the form --name=value.
    expect(() => parseCliOptions(OPTIONS, ["--shards", "-1"])).toThrow(/starting with a dash/);
    expect(() => parseCliOptions(OPTIONS, ["--deadline=-1"])).toThrow('The option --deadline is a number of 0 or more, not "-1".');
    expect(() => parseCliOptions(OPTIONS, ["--seed", "abc"])).toThrow('The option --seed is a number, not "abc".');
    expect(parseCliOptions(OPTIONS, ["--seed=-3"])).toEqual({ seed: "-3" });
  });

  it("checks the choices of an option", () => {
    expect(() => parseCliOptions(OPTIONS, ["--mode", "maybe"])).toThrow('The option --mode is on, off, not "maybe".');
  });

  it("gives the empty text to an option with an optional value", () => {
    expect(parseCliOptions(OPTIONS, ["--total"])).toEqual({ total: "" });
    expect(parseCliOptions(OPTIONS, ["--total", "--out", "f"])).toEqual({ total: "", out: "f" });
    expect(parseCliOptions(OPTIONS, ["--total", "2026-12-01", "--out", "f"])).toEqual({ total: "2026-12-01", out: "f" });
  });
});

describe("the scripts take their options from the module", () => {
  const root = new URL("..", import.meta.url).pathname;
  const run = (script: string, args: readonly string[]): string => {
    try {
      return execFileSync(process.execPath, [`${root}scripts/${script}`, ...args], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) {
      return String((error as { stderr?: unknown }).stderr);
    }
  };

  it("each script stops on a wrong option name and on a number that is not a number", { timeout: 60_000 }, () => {
    for (const [script, command] of [["bench.ts", ["plan"]], ["sweep.ts", ["plan"]], ["fit-cost.ts", []], ["fit-config-cost.ts", []], ["time-arms.ts", ["verdict"]], ["sensitivity.ts", []]] as const) {
      expect(run(script, [...command, "--no-such-option", "1"]), script).toMatch(/Unknown option '--no-such-option'/);
    }
    expect(run("bench.ts", ["plan", "--shards", "two"])).toContain('The option --shards is a whole number of 1 or more, not "two".');
    expect(run("bench.ts", ["plan", "--confirm", "on", "--corpus", "joint-v3"])).toContain('The confirmation runs on the corpus "joint-v2", not on "joint-v3".');
    expect(run("bench.ts", ["plan", "--pairs", "rows+nudge?lane=-1"])).toContain("/options/lane: ");
    expect(run("sweep.ts", ["plan", "--max-shards", "x"])).toContain('The option --max-shards is a number above 0, not "x".');
    expect(run("sensitivity.ts", ["--state", "x.json", "--draws", "many"])).toContain('The option --draws is a whole number of 1 or more, not "many".');
  });
});
