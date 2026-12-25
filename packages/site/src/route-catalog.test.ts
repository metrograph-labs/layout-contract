// The site reads the keyed routers from the strategy catalog of `highways`. The mock changes one record, so a site that reads the router objects fails.
import * as highways from "@mark1russell7/highways";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ROUTE_STAGE } from "./catalog.ts";
import { engineCatalog, keyedRouterNames, objectFacts, recordFacts } from "./engines.ts";

interface RouterRecord {
  readonly id: string;
  step: string;
  describe: string;
  readonly options: Record<string, Record<string, unknown>>;
}
type Change = (records: RouterRecord[]) => RouterRecord[];

const CATALOG = "@mark1russell7/highways/strategy-catalog.json";

/** This function gives the builder of the catalog with a changed catalog of `highways`. */
async function builderWith(next: Change): Promise<typeof engineCatalog> {
  vi.resetModules();
  vi.doMock(CATALOG, async (original) => {
    const { default: file } = await original<{ default: { strategies: RouterRecord[] } }>();
    return { default: { ...file, strategies: next(structuredClone(file.strategies)) } };
  });
  return (await import("./engines.ts")).engineCatalog;
}

const isRouter = (r: RouterRecord): boolean => r.step === "router" || r.step === "highway";

describe("the routers from the strategy catalog of highways", () => {
  afterEach(() => {
    vi.doUnmock(CATALOG);
    vi.resetModules();
  });

  it("show the text, the range and the default of the record", async () => {
    const build = await builderWith((records) => {
      const shared = records.find((r) => r.id === "shared" && isRouter(r))!;
      shared.describe = "A new line.";
      Object.assign(shared.options["k"]!, { describe: "A new text.", max: 12, default: 6 });
      return records;
    });
    const catalog = build({ packing: "test", highways: "test" });
    expect(catalog.about.highways["shared"]).toBe("A new line.");
    expect(catalog.controls.find((c) => c.engine === "highways" && c.option === "shared" && c.key === "k")?.describe).toBe("A new text.");
    const option = catalog.route.stages.find((s) => s.name === ROUTE_STAGE)!.options.find((o) => o.id === "shared")!;
    expect(option.params.find((p) => p.name === "k")).toMatchObject({ kind: "int", min: 2, max: 12, default: 6 });
  });

  it("stop the build when a keyed router has no record", async () => {
    const build = await builderWith((records) => records.filter((r) => !(r.id === "shared" && isRouter(r))));
    expect(() => build({ packing: "test", highways: "test" })).toThrow("The strategy catalog of highways has no record of the router shared.");
  });

  it("have the same facts as the router objects that run", async () => {
    const { default: file } = (await import("@mark1russell7/highways/strategy-catalog.json")) as unknown as { default: { strategies: RouterRecord[] } };
    const objects = new Map([...highways.listStrategies(highways.KEYED_STRATEGIES, "router"), ...highways.listStrategies(highways.KEYED_STRATEGIES, "highway")].map((s) => [s.name, s] as const));
    // The place of a default is not a fact: the object can have it in `defaults`. The value has the default in each case.
    const plain = (facts: ReturnType<typeof objectFacts>): unknown => ({
      id: facts.id,
      about: facts.about,
      options: Object.fromEntries(
        facts.options.map((o) => {
          const { default: named, noDefault: _none, ...schema } = o.schema;
          return [o.key, { schema, value: typeof o.value === "function" ? (named ?? (schema["values"] as unknown[] | undefined)?.[0]) : o.value }];
        }),
      ),
    });
    const records = file.strategies.filter(isRouter);
    expect(records.map((r) => r.id).sort()).toEqual(keyedRouterNames().sort());
    for (const record of records) expect(plain(recordFacts(record)), record.id).toEqual(plain(objectFacts(objects.get(record.id) as never)));
  });
});
