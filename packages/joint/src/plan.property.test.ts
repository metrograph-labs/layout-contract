import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { planShards, type PlanItem } from "./plan.ts";

/** The options of each property: a constant seed, so a failure repeats, and many runs. */
const RUNS = { seed: 1222, numRuns: 500 };

/** Lists of plan items with unique ids. The costs are finite numbers of 0 or more, and the specs come from a small set, so the specs repeat. */
const itemsOf = (specs: number) =>
  fc
    .array(fc.record({ spec: fc.integer({ min: 0, max: specs - 1 }), cost: fc.double({ min: 0, max: 1e6, noNaN: true, noDefaultInfinity: true }) }), { maxLength: 60 })
    .map((list): PlanItem[] => list.map((item, k) => ({ id: `s${item.spec}/seed${k}`, spec: `s${item.spec}`, cost: item.cost })));

const counts = fc.integer({ min: 1, max: 24 });
const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

describe("the laws of planShards", () => {
  it("gives each input to exactly one of `count` shards, and each load is the sum of the costs of its shard", async () => {
    await fc.assert(
      fc.property(itemsOf(6), counts, (items, count) => {
        const plan = planShards(items, count);
        expect(plan.shards).toHaveLength(count);
        expect(plan.loads).toHaveLength(count);
        expect(plan.shards.flat().sort()).toEqual(items.map((i) => i.id).sort());
        const cost = new Map(items.map((i) => [i.id, i.cost]));
        plan.shards.forEach((ids, k) => expect(near(plan.loads[k]!, ids.reduce((s, id) => s + cost.get(id)!, 0))).toBe(true));
      }),
      RUNS,
    );
  });

  it("gives the same plan for each order of the inputs", async () => {
    await fc.assert(
      fc.property(itemsOf(6), counts, fc.iterator(fc.nat(), { minLength: Infinity }), (items, count, stream) => {
        const shuffled = [...items];
        const draw = stream[Symbol.iterator]();
        for (let i = shuffled.length - 1; i > 0; i--) {
          const j = draw.next().value! % (i + 1);
          [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
        }
        expect(planShards(shuffled, count)).toEqual(planShards(items, count));
      }),
      RUNS,
    );
  });

  it("runs the inputs of a shard from the least cost to the most cost", async () => {
    await fc.assert(
      fc.property(itemsOf(6), counts, (items, count) => {
        const cost = new Map(items.map((i) => [i.id, i.cost]));
        for (const ids of planShards(items, count).shards) for (let i = 1; i < ids.length; i++) expect(cost.get(ids[i]!)!).toBeGreaterThanOrEqual(cost.get(ids[i - 1]!)!);
      }),
      RUNS,
    );
  });

  it("puts no two seeds of a spec on one shard when the spec has no more seeds than there are shards", async () => {
    await fc.assert(
      fc.property(itemsOf(4), fc.integer({ min: 1, max: 24 }), (items, count) => {
        const perSpec = new Map<string, number>();
        for (const item of items) perSpec.set(item.spec, (perSpec.get(item.spec) ?? 0) + 1);
        fc.pre([...perSpec.values()].every((n) => n <= count));
        for (const ids of planShards(items, count).shards) {
          const specs = ids.map((id) => id.slice(0, id.indexOf("/")));
          expect(new Set(specs).size).toBe(specs.length);
        }
      }),
      { ...RUNS, maxSkipsPerRun: 10_000 },
    );
  });

  it("keeps the most costly shard below the mean load plus the largest cost, for inputs with no shared spec", async () => {
    await fc.assert(
      fc.property(
        fc.array(fc.double({ min: 0, max: 1e6, noNaN: true, noDefaultInfinity: true }), { maxLength: 60 }),
        counts,
        (costs, count) => {
          const items = costs.map((cost, k) => ({ id: `u${k}`, spec: `u${k}`, cost }));
          const { loads } = planShards(items, count);
          const mean = costs.reduce((s, c) => s + c, 0) / count;
          expect(Math.max(...loads)).toBeLessThanOrEqual(mean + Math.max(0, ...costs) + 1e-6);
        },
      ),
      RUNS,
    );
  });

  it("refuses a count that is not an integer of 1 or more, a repeated id and a cost that is not finite", async () => {
    await fc.assert(fc.property(itemsOf(3), fc.oneof(fc.integer({ min: -50, max: 0 }), fc.double({ noNaN: false }).filter((x) => !Number.isInteger(x))), (items, count) => {
      expect(() => planShards(items, count)).toThrow(RangeError);
    }), RUNS);
    await fc.assert(fc.property(fc.double({ noDefaultInfinity: false }).filter((x) => !(Number.isFinite(x) && x >= 0)), (cost) => {
      expect(() => planShards([{ id: "a", spec: "a", cost }], 2)).toThrow(RangeError);
    }), RUNS);
    expect(() => planShards([{ id: "a", spec: "a", cost: 1 }, { id: "a", spec: "b", cost: 1 }], 2)).toThrow(RangeError);
  });
});
