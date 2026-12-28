import { readFileSync } from "node:fs";
import { checkCatalog, parseStrategyCatalog, writeStrategyCatalog, type LayoutInput, type RegistryEntry } from "@mark1russell7/layout-contract";
import { OPT_IN_STRATEGIES } from "@mark1russell7/highways";
import { isErr, isOk } from "@mark1russell7/optional";
import { formatPointer } from "@mark1russell7/optional/read";
import { describe, expect, it } from "vitest";
import { chosenOptions } from "./cover.ts";
import { iterEntries, laneEntries } from "./lanes.ts";
import { optimizeEntries } from "./optimize-pairs.ts";
import { PACK_ENTRIES, pairId, ROUTERS, runInput } from "./runner.ts";
import { JOINT_SPACE } from "./space.ts";
import { catalogPairRun, catalogRouterEntry, chosenCatalogOptions, JOINT_CATALOG_VERSION, jointCatalog, OPT_IN_ROUTERS } from "./strategy-catalog.ts";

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
  // The defaults come from the strategy object, so the check compares the options of the catalog with the live router.
  ...OPT_IN_STRATEGIES.filter((s) => OPT_IN_ROUTERS.includes(s.name)).map((s) => ({ key: `route/${s.name}`, defaults: s.defaults as Record<string, unknown>, optIn: true, limits: limitsOf(`route/${s.name}`), run: () => runPair("plain", { router: `route/${s.name}` }) })),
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

  it("lists each router of OPT_IN_STRATEGIES, and each number option has a range", () => {
    const routes = new Map(jointCatalog.strategies.filter((s) => s.step === "route").map((s) => [s.id, s]));
    // The list comes from the export of `highways`, so a new opt-in router with no entry fails here.
    expect(OPT_IN_STRATEGIES.map((s) => s.name).filter((name) => !routes.has(name))).toEqual([]);
    for (const { name } of OPT_IN_STRATEGIES) {
      const entry = routes.get(name)!;
      // The default pairs of the bench have the router `portfolio`, so it is the one name that is not opt-in here.
      expect(entry.optIn, name).toBe(!ROUTERS.includes(name));
      expect(Object.keys(entry.options).length, name).toBeGreaterThan(0);
      for (const [key, option] of Object.entries(entry.options)) {
        if (option.type === "number" || option.type === "integer") expect(option.min, `${name}.${key}`).toBeLessThan(option.max);
      }
    }
  });

  it("refuses each number out of its range, with the path of the option", () => {
    let count = 0;
    for (const name of OPT_IN_ROUTERS) {
      const { options } = jointCatalog.strategies.find((s) => s.key === `route/${name}`)!;
      for (const [key, option] of Object.entries(options)) {
        if (option.type !== "number" && option.type !== "integer") continue;
        const result = catalogRouterEntry(name, { [key]: option.max + 1000 });
        if (isOk(result)) throw new Error(`${name} takes ${key} out of its range.`);
        expect(result.error.map((e) => formatPointer(e.path)), name).toEqual([`/options/${key}`]);
        count += 1;
      }
    }
    expect(count).toBeGreaterThan(OPT_IN_ROUTERS.length);
  });

  it("gives each fault of a router and its options, and throws nothing", () => {
    const faults = (router: string, options?: unknown): string[] => {
      const result = catalogRouterEntry(router, options);
      return isOk(result) ? [] : result.error.map((e) => `${formatPointer(e.path)}: ${e.message}`);
    };
    expect(faults("nudge", { lane: -1, reach: "far", constructor: 1 })).toEqual([
      '/options/lane: The option "lane" is -1, out of the range 0 to 16.',
      '/options/reach: The option "reach" takes a number.',
      '/options/constructor: The router "nudge" has no option "constructor".',
    ]);
    expect(faults("none")).toEqual(['/router: The joint catalog has no router "none".']);
    expect(faults("nudge", [])).toEqual(["/options: The options are not a record."]);
  });

  it("gives an entry of the runner that routes with its options, and the id of the router for its defaults", () => {
    const entryFor = (options: unknown) => {
      const result = catalogRouterEntry("springs", options);
      if (isErr(result)) throw new Error(JSON.stringify(result.error));
      return result.value;
    };
    expect(entryFor({ iterations: 30 })).toEqual({ id: "springs", router: "springs", options: {} });
    const custom = entryFor({ spring: 0.5, iterations: 10 });
    expect(custom).toEqual({ id: "springs?iterations=10&spring=0.5", router: "springs", options: { iterations: 10, spring: 0.5 } });
    const records = runInput(input, undefined, { packs: [entryOf("rows")], routers: ["springs", custom] });
    expect(records.map((r) => [r.strategy, r.skipped])).toEqual([["rows+springs", undefined], ["rows+springs?iterations=10&spring=0.5", undefined]]);
    // The option reaches the router, so the two records differ.
    expect(records[0]!.outputHash).not.toBe(records[1]!.outputHash);
  });

  it("reads the options of a router from the id of a chosen pair, and also runs the pair with the defaults", () => {
    const chosen = chosenCatalogOptions(["rows+springs?spring=0.5&iterations=10", "rows+portfolio?rule=all"]);
    expect(chosen.pairs).toEqual(expect.arrayContaining(["rows+springs", "rows+portfolio", "rows+springs?iterations=10&spring=0.5", "rows+portfolio?rule=all"]));
    const made = chosen.routers!.filter((r) => typeof r !== "string" && r.id.includes("?"));
    expect(made).toEqual([
      { id: "springs?iterations=10&spring=0.5", router: "springs", options: { iterations: 10, spring: 0.5 } },
      { id: "portfolio?rule=all", router: "portfolio", options: { rule: "all" } },
    ]);
    // A default value adds no second pair, and a list with no option is the list of `chosenOptions`.
    expect(chosenCatalogOptions(["rows+springs?iterations=30"])).toEqual(chosenOptions(["rows+springs"]));
    expect(chosenCatalogOptions(["rows+corners"])).toEqual(chosenOptions(["rows+corners"]));
  });

  it("stops a chosen pair with a bad option, and names its path", () => {
    expect(() => chosenCatalogOptions(["rows+nudge?lane=-1&reach=far"])).toThrow(/"rows\+nudge\?lane=-1&reach=far" has faults\. \/options\/lane: .*out of the range 0 to 16\. \/options\/reach: /);
    expect(() => chosenCatalogOptions(["rows+nudge?lane"])).toThrow("/options/lane:");
    expect(() => chosenCatalogOptions(["rows+nudge?lane=1&lane=2"])).toThrow("has an option two times");
    // A lane pair has a pack part that no pack entry has, so its options would reach no record.
    expect(() => chosenCatalogOptions(["lanes-sides.rows.portfolio+portfolio?rule=all"])).toThrow("Only a pair of a pack entry and a router takes router options");
    expect(() => chosenCatalogOptions(["rows+none?lane=1"])).toThrow('/router: The joint catalog has no router "none".');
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
