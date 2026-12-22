import type { LayoutInput } from "@mark1russell7/layout-contract";
import { checkSpace } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import { CO_BASES, coMiss, coValues, routedFacts } from "./co-arms.ts";
import { jointCorpus } from "./corpus.ts";
import { searchJoint, searchSpace } from "./joint-search.ts";
import { lexicographic, PICK_LEVELS } from "./pick.ts";
import { packEntry, packInputOf } from "./runner.ts";

const INPUTS: readonly LayoutInput[] = jointCorpus("joint-v2", { seeds: [1] }).inputs.filter((i) => coMiss(i, 12) === undefined).slice(0, 4);
const base = CO_BASES[1]!;
const startOf = (input: LayoutInput) => packEntry(base.pack, packInputOf(input), input.seed ?? 0);

describe("searchJoint", () => {
  it("has a good space", () => {
    expect(checkSpace(searchSpace(["corners", "streets"]))).toEqual([]);
  });

  it("is never worse than the sequential pair, and is better on a small input", () => {
    const verdicts = INPUTS.map((input) => {
      const start = startOf(input);
      const run = searchJoint(input, { start, routers: ["corners"], evaluations: 12, steps: 200 });
      const verdict = lexicographic(coValues(run.facts), coValues(routedFacts(input, start, "corners", "x")), PICK_LEVELS);
      expect(run.evaluated).toBeGreaterThan(0);
      expect(run.config === undefined).toBe(verdict !== "better");
      return verdict;
    });
    expect(verdicts).not.toContain("worse");
    expect(verdicts).toContain("better");
  });

  it("gives the same layout two times", () => {
    const input = INPUTS[0]!;
    const run = () => searchJoint(input, { start: startOf(input), routers: ["corners", "streets"], evaluations: 10, steps: 100 });
    const first = run();
    const again = run();
    // The trace of a packer has its time, so the test reads the hash of the layout.
    expect([again.facts.hash, again.config, again.evaluated]).toEqual([first.facts.hash, first.config, first.evaluated]);
  });

  it("starts no try after the time budget", () => {
    const input = INPUTS[0]!;
    let clock = 0;
    const run = searchJoint(input, { start: startOf(input), routers: ["corners"], evaluations: 10, steps: 50, limitMs: 3, now: () => clock++ });
    // The first read of the clock is the start. The reads 1 and 2 are inside the budget.
    expect(run.evaluated).toBe(2);
    expect(run.late).toBeGreaterThan(0);
    expect(searchJoint(input, { start: startOf(input), routers: ["corners"], evaluations: 10, limitMs: 0 })).toMatchObject({ evaluated: 0 });
  });

  it("refuses an empty list of routers", () => {
    expect(() => searchJoint(INPUTS[0]!, { start: startOf(INPUTS[0]!), routers: [] })).toThrow(/one router/);
  });
});
