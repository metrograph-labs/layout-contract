import { readFileSync } from "node:fs";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { PART_LIMIT_MS, planParts, shardParts, type PlannedInput } from "./input-parts.ts";
import { partsOfPair } from "./pair-id.ts";
import { doneKey, runShard, SHARD_DEADLINE_MINUTES } from "./shard-run.ts";

const RUNS = { seed: 1225, numRuns: 300 };
const LIMIT = 100;

/** The pairs of `packs` pack entries and `routers` routers, in the order of the bench. */
const pairsOf = (packs: number, routers: number): string[] => Array.from({ length: packs }, (_, p) => Array.from({ length: routers }, (__, r) => `p${p}+r${r}`)).flat();

const input = (id: string, pairs: readonly string[], cost: number): PlannedInput => ({ id, spec: id.replace(/\/s\d+$/, ""), pairs: pairs.map((pair) => ({ pair, cost })) });

/** Lists of inputs with the same pairs. A part of the pairs is missing in each input, as in a resume. */
const cases = fc
  .record({
    packs: fc.integer({ min: 1, max: 8 }),
    routers: fc.integer({ min: 1, max: 5 }),
    count: fc.integer({ min: 1, max: 12 }),
    rows: fc.array(fc.record({ spec: fc.integer({ min: 0, max: 3 }), cost: fc.integer({ min: 0, max: 60 }), gone: fc.integer({ min: 1, max: 7 }) }), { minLength: 1, maxLength: 8 }),
  })
  .map(({ packs, routers, count, rows }) => {
    const pairs = pairsOf(packs, routers);
    const done = new Set<string>();
    const inputs = rows.map((row, k) => {
      const id = `s${row.spec}/s${k}`;
      const missing = pairs.filter((pair, i) => {
        const out = i % 8 >= row.gone;
        if (out) done.add(doneKey(id, pair));
        return !out;
      });
      return input(id, missing, row.cost);
    });
    return { pairs, inputs, done, count };
  });

describe("the parts of a large input", () => {
  it("runs each missing pair on exactly one shard, and no recorded pair", async () => {
    await fc.assert(
      fc.property(cases, ({ pairs, inputs, done, count }) => {
        const plan = planParts(inputs, count, LIMIT);
        const ran: string[] = [];
        for (let shard = 0; shard < count; shard++) {
          const work = shardParts(plan, shard, done, pairs);
          const result = runShard({
            rows: work.inputs.map((id) => ({ id, inputHash: "h", row: id })),
            pairs,
            done: work.done,
            stamp: "s",
            deadlineMs: Infinity,
            now: () => 0,
            runPairs: (_id, missing) => (missing ?? pairs).map((strategy) => ({ record: { strategy } })),
            write: (_record, line) => ran.push(doneKey(line.input, line.strategy)),
          });
          expect(result.pairsMissing).toBe(0);
        }
        const want = inputs.flatMap((i) => i.pairs.map(({ pair }) => doneKey(i.id, pair)));
        expect(ran.sort()).toEqual(want.sort());
      }),
      RUNS,
    );
  });

  it("keeps the pairs of one pack entry of an input in one part", async () => {
    await fc.assert(
      fc.property(cases, ({ inputs, count }) => {
        const home = new Map<string, number>();
        for (const part of planParts(inputs, count, LIMIT).parts.values())
          for (const pair of part.pairs) {
            const key = `${part.input} ${partsOfPair(pair).pack}`;
            expect(home.get(key) ?? part.part).toBe(part.part);
            home.set(key, part.part);
          }
      }),
      RUNS,
    );
  });

  it("gives the plan of whole inputs when no input is over the limit", () => {
    const inputs = [input("a/s1", pairsOf(4, 2), 10), input("b/s1", pairsOf(4, 2), 12)];
    const plan = planParts(inputs, 3, LIMIT);
    expect([...plan.parts.keys()]).toEqual(["a/s1", "b/s1"]);
    expect(shardParts(plan, 0, new Set(), pairsOf(4, 2)).divided.size).toBe(0);
  });

  it("holds the longest shard below the limit when one input costs five limits", () => {
    const pairs = pairsOf(50, 2);
    const plan = planParts([input("big/s1", pairs, 5), input("small/s1", pairs, 0.1)], 8, LIMIT);
    expect(plan.parts.get("big/s1#1")).toMatchObject({ input: "big/s1", part: 1, parts: 5 });
    // With no parts, one shard has the 500 units of the input.
    expect(Math.max(...plan.plan.loads)).toBeLessThanOrEqual(LIMIT + 10);
  });

  it("has no more parts than shards or pack entries, and it refuses a bad limit", () => {
    expect(planParts([input("a/s1", pairsOf(9, 1), 100)], 2, LIMIT).parts.size).toBe(2);
    expect(planParts([input("a/s1", pairsOf(1, 9), 100)], 4, LIMIT).parts.size).toBe(1);
    for (const limit of [0, -1, Number.NaN, Infinity]) expect(() => planParts([], 2, limit)).toThrow(RangeError);
  });

  it("has a limit that lets a plan with an error of a factor of 2 stay below the deadline", () => {
    expect(PART_LIMIT_MS * 2).toBe(SHARD_DEADLINE_MINUTES * 60_000);
  });

  it("is the plan of the script, and the shard gives the pairs of the other shards to `done`", () => {
    const script = readFileSync(new URL("../scripts/bench.ts", import.meta.url), "utf8");
    expect(script).toContain("planParts(items, shards, partLimit)");
    expect(script).toContain("shardParts(divided, shard, recorded, expectedPairs)");
  });
});
