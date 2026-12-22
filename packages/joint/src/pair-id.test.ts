// The tests of the one cut of a pair id.
import { describe, expect, it } from "vitest";
import { packOf, routerOfPair } from "./analysis.ts";
import { jointInput, jointSpecs, SET } from "./corpus.ts";
import { coverOptions, coverPairs } from "./cover.ts";
import { iterEntries, laneEntries } from "./lanes.ts";
import { PAIR_SEPARATOR, pairId, partsOfPair } from "./pair-id.ts";
import { PACK_ENTRIES, pairRuns, type RunOptions } from "./runner.ts";

const spec = jointSpecs(SET)[0]!;
const { input } = jointInput(spec, spec.seeds[0]!, SET);

describe("partsOfPair", () => {
  it("cuts at the first separator, so a router keeps its own", () => {
    expect(partsOfPair("rows+corridors+stretch")).toEqual({ pack: "rows", router: "corridors+stretch" });
    expect(partsOfPair("rows")).toEqual({ pack: "rows", router: "rows" });
  });

  it("gives back the two parts of each pair of the cover, the lanes and the iterations", () => {
    const pairs = coverPairs();
    const packs = new Set((coverOptions().packs ?? []).map((p) => p.id));
    expect(pairs.filter((pair) => partsOfPair(pair).router.includes(PAIR_SEPARATOR)).length).toBeGreaterThan(0);
    for (const pair of pairs) {
      const { pack, router } = partsOfPair(pair);
      expect(packs.has(pack), pair).toBe(true);
      expect(pairId(pack, router)).toBe(pair);
      expect([packOf(pair), routerOfPair(pair)]).toEqual([pack, router]);
    }
    for (const e of [...laneEntries(), ...iterEntries()]) expect(partsOfPair(pairId(e.id, e.router))).toEqual({ pack: e.id, router: e.router });
  });
});

describe("the ids of the pack parts", () => {
  it("refuses a pack entry, a lane pair and an iteration pair with the separator at the start of the run", () => {
    const rows = PACK_ENTRIES.find((e) => e.id === "rows")!;
    const routers = ["corners"];
    const bad: RunOptions[] = [
      { packs: [{ ...rows, id: "rows+x" }], routers },
      { packs: [rows], routers, lanes: [{ ...laneEntries()[0]!, id: "lanes+x" }] },
      { packs: [rows], routers, iterate: [{ ...iterEntries()[0]!, id: "iter+x" }] },
    ];
    for (const options of bad) expect(() => pairRuns(input, undefined, options).next()).toThrow(/pair separator/);
  });
});
