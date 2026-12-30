import { spawnSync } from "node:child_process";
import { join } from "node:path";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { jointCorpus, SET_V2 } from "./corpus.ts";
import { pairId } from "./pair-id.ts";
import { pairRuns } from "./runner.ts";
import type { ConfigRun } from "./space.ts";
import { type UnitConfig, unitBatches, unitRuns } from "./unit-run.ts";

const scripts = join(import.meta.dirname, "..", "scripts");


const PACKS = ["rows", "shelf-next", "maxrects-bl"] as const;
const ROUTERS = ["straight", "corners"] as const;
type Kind = "plain" | "lane" | "iter";

/** This function gives a config of a pack, a router and a kind. The index makes its lane entry different from each other. */
function config(pack: string, router: string, kind: Kind, index: number): UnitConfig {
  const base = { pack, router, passes: 0, rounds: 0 };
  if (kind === "plain") return { id: `c${index}`, run: { ...base, pair: pairId(pack, router) } };
  if (kind === "iter") {
    const variant = { name: `lanes-iter${index + 1}`, rounds: 1 + (index % 3) };
    const id = `${variant.name}.${pack}.${router}`;
    return { id: `c${index}`, run: { ...base, iter: { id, variant, pack, router }, pair: pairId(id, router), rounds: variant.rounds } };
  }
  const variant = { name: `lanes-max-${index}`, mode: "max" as const, passes: 1 };
  const id = `${variant.name}.${pack}.${router}`;
  const run: ConfigRun = { ...base, lane: { id, variant, pack, router, options: { clearance: 5, space: 3 + index, cap: 8 } }, pair: pairId(id, router), passes: 1 };
  return { id: `c${index}`, run };
}

const units = fc
  .array(fc.record({ pack: fc.constantFrom(...PACKS), router: fc.constantFrom(...ROUTERS), kind: fc.constantFrom<Kind>("plain", "lane", "iter") }), { maxLength: 60 })
  .map((list) => list.map((c, i) => config(c.pack, c.router, c.kind, i)));

describe("the batches of a unit", () => {
  it("hold each config one time, one pack, and no more lane and iteration configs than the limit", async () => {
    await fc.assert(
      fc.property(units, fc.integer({ min: 1, max: 6 }), (configs, limit) => {
        const batches = unitBatches(configs, limit);
        expect(batches.flat().map((c) => c.id).sort()).toEqual(configs.map((c) => c.id).sort());
        for (const batch of batches) {
          expect(batch.length).toBeGreaterThan(0);
          expect(new Set(batch.map((c) => c.run.pack)).size).toBe(1);
          expect(batch.filter((c) => c.run.passes + c.run.rounds > 0).length).toBeLessThanOrEqual(limit);
        }
        // The plain configs of a pack share one pack run, so they are in one batch.
        for (const pack of PACKS) expect(batches.filter((b) => b.some((c) => c.run.pack === pack && c.run.passes + c.run.rounds === 0)).length).toBeLessThanOrEqual(1);
      }),
    );
  });

  it("puts the iteration configs of a pack and a router in one batch when they fit, so their chain of rounds runs one time", async () => {
    await fc.assert(
      fc.property(units, fc.integer({ min: 1, max: 6 }), (configs, limit) => {
        const batches = unitBatches(configs, limit);
        for (const chain of Map.groupBy(configs.filter((c) => c.run.iter !== undefined), (c) => `${c.run.pack} ${c.run.router}`).values()) {
          const holders = batches.filter((b) => b.some((c) => chain.includes(c)));
          expect(holders).toHaveLength(Math.ceil(chain.length / limit));
        }
      }),
    );
    const mixed = [config("rows", "straight", "lane", 0), config("rows", "straight", "lane", 1), ...[2, 3, 4].map((i) => config("rows", "corners", "iter", i))];
    expect(unitBatches(mixed, 4).map((b) => b.map((c) => c.id))).toEqual([["c0", "c1"], ["c2", "c3", "c4"]]);
  });

  it("refuses a limit that is not an integer above 0", () => {
    for (const limit of [0, -1, 1.5, Number.NaN]) expect(() => unitBatches([], limit)).toThrow(RangeError);
  });
});

describe("the run of a unit", () => {
  it("gives the records of one call for the whole unit, without the times", () => {
    const { inputs, manifest } = jointCorpus(SET_V2);
    const at = manifest.inputs.findIndex((e) => e.id.includes(".n10."));
    const input = inputs[at]!;
    const cell = manifest.inputs[at]!.cell;
    const kinds: readonly Kind[] = ["plain", "lane", "iter", "lane", "lane"];
    const configs = PACKS.flatMap((pack, p) => ROUTERS.flatMap((router, r) => kinds.map((kind, k) => config(pack, router, kind, 10 * p + 5 * r + k))));
    /** This function gives the values of a record that do not come from a clock. */
    const values = (record: { readonly measures: Readonly<Record<string, number>>; readonly strategy: string; readonly hard: unknown; readonly outputHash?: string; readonly skipped?: string }) => ({
      strategy: record.strategy,
      hard: record.hard,
      hash: record.outputHash,
      skipped: record.skipped,
      measures: Object.fromEntries(Object.entries(record.measures).filter(([name]) => !/(^time\.|\.ms$|Ms$)/.test(name))),
    });
    const byStrategy = (list: readonly ReturnType<typeof values>[]) => [...list].sort((a, b) => (a.strategy < b.strategy ? -1 : 1));
    const runs = configs.map((c) => c.run);
    const whole = [
      ...pairRuns(input, cell, {
        pairs: runs.filter((r) => r.passes + r.rounds === 0).map((r) => r.pair),
        lanes: runs.flatMap((r) => r.lane ?? []),
        iterate: runs.flatMap((r) => r.iter ?? []),
        freeRoutes: true,
      }),
    ].map((r) => values(r.record));
    const batched = [...unitRuns(input, cell, configs)];
    expect(batched).toHaveLength(configs.length);
    expect(byStrategy(batched.map((r) => values(r.record)))).toEqual(byStrategy(whole));
    const pairOf = new Map(configs.map((c) => [c.id, c.run.pair]));
    for (const r of batched) expect(r.record.strategy).toBe(pairOf.get(r.config));
  });
});

// The two routers use one search of the free cells. Each of them stopped shards of the sweep.
describe.each(["sections", "sections-tree"])("the router %s", (router) => {
  it("ends on an input with cells of almost no width, in a heap of 256 MB", { timeout: 60_000 }, () => {
    // A process of its own has the heap limit, so a loop that fills the heap ends that process and not the test.
    const out = spawnSync(process.execPath, ["--max-old-space-size=256", join(scripts, "route-loop.ts"), router], { encoding: "utf8" });
    expect({ status: out.status, fatal: out.stderr.match(/FATAL ERROR.*/)?.[0] }).toEqual({ status: 0, fatal: undefined });
    expect(JSON.parse(out.stdout)).toEqual({ routes: 1, points: [expect.any(Number)] });
  });
});
