import { readFileSync } from "node:fs";
import { checkCatalog, parseStrategyCatalog, writeStrategyCatalog, type LayoutInput, type RegistryEntry } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import { iterEntries, laneEntries } from "./lanes.ts";
import { optimizeEntries } from "./optimize-pairs.ts";
import { PACK_ENTRIES, pairId, ROUTERS, runInput } from "./runner.ts";
import { JOINT_SPACE } from "./space.ts";
import { catalogPairRun, JOINT_CATALOG_VERSION, jointCatalog } from "./strategy-catalog.ts";

/** Six boxes with links in an area container. Each pack entry and each router runs on it. */
const input: LayoutInput = {
  schema: "layout-input/1",
  id: "test/catalog/s1",
  seed: 1,
  container: { fixed: "size", w: 120, h: 120 },
  boxes: Array.from({ length: 6 }, (_, i) => ({ id: `n${i}`, w: 12 + 3 * i, h: 10 + 2 * (i % 3) })),
  edges: [
    { id: "e0", source: "n0", target: "n5" },
    { id: "e1", source: "n1", target: "n4" },
    { id: "e2", source: "n0", target: "n3" },
  ],
};

const entryOf = (id: string) => PACK_ENTRIES.find((e) => e.id === id)!;

/** This function runs one pair of the catalog, and gives the hashes of its records. */
function runPair(id: string, options: Record<string, unknown> = {}): string {
  const { pack, router, lane, iter, optimize } = catalogPairRun(id, options);
  const plain = lane === undefined && iter === undefined && optimize === undefined;
  const records = runInput(input, undefined, { packs: [entryOf(pack)], routers: [router], pairs: plain ? [pairId(pack, router)] : [], ...(lane === undefined ? {} : { lanes: [lane] }), ...(iter === undefined ? {} : { iterate: [iter] }), ...(optimize === undefined ? {} : { optimized: [optimize] }) });
  if (records.length !== 1 || records[0]!.skipped !== undefined) throw new Error(`${records.length} records, ${records[0]?.skipped ?? ""}`);
  return `${records[0]!.strategy} ${records[0]!.outputHash}`;
}

const defaultsOf = (key: string) => Object.fromEntries(Object.entries(jointCatalog.strategies.find((s) => s.key === key)?.options ?? {}).map(([k, o]) => [k, o.default]));
/** The limits come from the engines through the catalog, so the check of the limits has nothing to compare here. */
const limitsOf = (key: string) => Object.fromEntries(Object.entries(jointCatalog.strategies.find((s) => s.key === key)?.limits ?? {}).map(([k, { min, max }]) => [k, { ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) }]));

const registry: RegistryEntry[] = [
  ...PACK_ENTRIES.map((e) => ({ key: `pack/${e.id}`, defaults: {}, optIn: false, limits: limitsOf(`pack/${e.id}`), run: () => runPair("plain", { pack: `pack/${e.id}`, router: "route/straight" }) })),
  ...ROUTERS.map((r) => ({ key: `route/${r}`, defaults: {}, optIn: false, limits: limitsOf(`route/${r}`), run: () => runPair("plain", { router: `route/${r}` }) })),
  ...["plain", "lanes", "iter", "optimize"].map((id) => ({ key: `pair/${id}`, defaults: defaultsOf(`pair/${id}`), optIn: false, run: () => runPair(id) })),
];

describe("the joint strategy catalog", () => {
  it("has each pack entry, each router and each pair, and its claims hold on two runs", () => {
    const check = checkCatalog(jointCatalog, registry);
    expect(check.faults).toEqual([]);
    expect(check.notRun).toEqual([]);
  }, 60_000);

  it("equals the committed file", () => {
    const text = readFileSync(new URL("../strategy-catalog.json", import.meta.url), "utf8");
    expect(text, "Write the file again with `pnpm --filter @layout-contract/joint run catalog`.").toBe(writeStrategyCatalog(jointCatalog, JOINT_CATALOG_VERSION));
    expect(parseStrategyCatalog(JSON.parse(text)).ok).toBe(true);
    const packageText = readFileSync(new URL("../package.json", import.meta.url), "utf8");
    expect((JSON.parse(packageText) as { version: string }).version).toBe(JOINT_CATALOG_VERSION);
  });

  it("gives each named pair of the joint space from the options of a pair", () => {
    const names = new Set<string>();
    for (const p of PACK_ENTRIES) for (const r of ROUTERS) {
      const run = catalogPairRun("plain", { pack: `pack/${p.id}`, router: `route/${r}` });
      names.add(pairId(run.pack, run.router));
    }
    for (const e of laneEntries()) {
      const { lane } = catalogPairRun("lanes", { pack: `pack/${e.pack}`, router: `route/${e.router}`, mode: e.variant.mode, passes: e.variant.passes });
      expect(lane).toEqual(e);
      names.add(pairId(lane!.id, lane!.router));
    }
    for (const e of iterEntries()) {
      const { iter } = catalogPairRun("iter", { pack: `pack/${e.pack}`, router: `route/${e.router}`, rounds: e.variant.rounds });
      expect(iter).toEqual(e);
      names.add(pairId(iter!.id, iter!.router));
    }
    expect([...names].sort()).toEqual(Object.keys(JOINT_SPACE.named ?? {}).sort());
  });

  it("gives each optimizer pair of the bench from the options of a pair", () => {
    const entries = optimizeEntries();
    expect(entries.length).toBeGreaterThan(0);
    for (const e of entries) expect(catalogPairRun("optimize", { pack: `pack/${e.pack}`, router: `route/${e.router}` }).optimize).toEqual(e);
  });

  it("names a lane pair with its own lane numbers, and refuses an option that the pair does not have", () => {
    expect(catalogPairRun("lanes", { clearance: 8 }).lane).toMatchObject({ id: "lanes-sides-c8s4k8.rows.corners", options: { clearance: 8, space: 4, cap: 8 } });
    expect(() => catalogPairRun("plain", { mode: "max" })).toThrow('The pair "plain" has no option mode.');
    expect(() => catalogPairRun("plain", { pack: "pack/none" })).toThrow(/has no strategy "pack\/none"/);
    expect(() => catalogPairRun("lanes", { mode: "none" })).toThrow(/has no mode "none"/);
    expect(() => catalogPairRun("iter", { rounds: 9 })).toThrow(/takes 1 to 3 rounds/);
    expect(() => catalogPairRun("none")).toThrow(/has no pair "none"/);
  });
});
