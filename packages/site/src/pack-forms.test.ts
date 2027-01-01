// The forms of the packers: the config of each entry gives the pack of the entry, and `packSpace` of `packing` holds each option that it places.
import { coverEntries, jointSpecs, jointInput, PACK_ENTRIES, SET_V2 } from "@layout-contract/joint/browser";
import { canonicalConfig, checkConfig, configId, type StrategySpace } from "@mark1russell7/layout-contract";
import { isRecord } from "@mark1russell7/optional/read";
import * as packing from "@mark1russell7/packing";
import { strategyCatalog as packCatalog } from "@mark1russell7/packing/strategy-catalog";
import { describe, expect, it } from "vitest";
import manifestText from "../../joint/corpus/joint-v2/corpus.json?raw";
import { buildCatalog } from "./build-catalog.ts";
import { DEFAULT_MEMBER, OMIT, packConfig, packOfConfig, PACK_STAGE, pairOfConfigs, ROUTE_STAGE, type PackChoice } from "./catalog.ts";
import { configOfState, formHtml, stateOfConfig, type FormState } from "./form.ts";

const catalog = buildCatalog(manifestText, { packing: "test", highways: "test", contract: "test" });
const { pack: space, controls } = catalog;
const entries: readonly PackChoice[] = [...PACK_ENTRIES, ...coverEntries()];
const metas = space.stages[0]!.options.filter((o) => o.members !== undefined).map((o) => o.id);
const enginePack = packing.packSpace as unknown as StrategySpace;

/** This function gives the config that a form state gives after the page reads it: the state goes through the config and back. */
const roundTrip = (state: FormState) => configOfState(space, PACK_STAGE, stateOfConfig(configOfState(space, PACK_STAGE, state), PACK_STAGE));

/**
 * This function gives the options of an entry without the options that `packSpace` leaves out and that have their default value.
 * The strategy catalog declares these options, for example `precision` of `binary-height`. Another value stays, so `packSpace` then gives no point.
 * The options of a member follow the same rule. Since `packing` 0.22.3, `orbitCost` of a `maxrects` member is such an option.
 */
function placedOptions(entry: Omit<PackChoice, "id">): Record<string, unknown> {
  const places = (packing.PACK_SPACE_OPTIONS as Record<string, Record<string, string | null>>)[entry.strategy] ?? {};
  const declared = packCatalog.strategies.find((s) => s.id === entry.strategy)?.options ?? {};
  const own = Object.fromEntries(Object.entries(entry.options).filter(([key, value]) => !(places[key] === null && value === declared[key]?.default)));
  for (const key of ["options", "strategyOptions"]) {
    const options = own[key];
    if (typeof own["strategy"] === "string" && isRecord(options)) return { ...own, [key]: placedOptions({ strategy: own["strategy"], options }) };
  }
  const member = own["member"];
  if (!isRecord(member) || typeof member["strategy"] !== "string" || !isRecord(member["options"])) return own;
  return { ...own, member: { ...member, options: placedOptions({ strategy: member["strategy"], options: member["options"] }) } };
}

/** This function gives the point of `packSpace` of an entry, or `undefined`. */
function pointOf(entry: Omit<PackChoice, "id">): string | undefined {
  const point = packing.configOfStrategy(entry.strategy, placedOptions(entry));
  return point.ok ? configId(enginePack, point.config as never) : undefined;
}

describe("the pack forms", () => {
  it("names each entry of the benchmark in the pack space, also the order searches and the entry pack", () => {
    const named = Object.keys(space.named ?? {});
    for (const id of ["anneal-maxrects-bl-k16", "anneal-skyline-k16", "genetic-maxrects-bl-k16", "tabu-maxrects-bl-k16", "pack"]) expect(named).toContain(id);
    for (const e of entries) expect(checkConfig(space, space.named![e.id]!), e.id).toEqual([]);
  });

  it("gives from the config of each entry a pack entry with the same point of packSpace", () => {
    const wrong = entries.filter((e) => {
      const back = packOfConfig(space, packConfig(space, e, controls), controls);
      return pointOf(e) === undefined || pointOf(back) !== pointOf(e);
    });
    expect(wrong.map((e) => e.id)).toEqual([]);
  });

  it("gives from the config of each entry the same pack of a small input", () => {
    const spec = jointSpecs(SET_V2)[0]!;
    const { input } = jointInput(spec, spec.seeds[0]!, SET_V2);
    const hash = (e: Omit<PackChoice, "id">): string => {
      try {
        const boxes = input.boxes.slice(0, 8).map((b) => ({ id: b.id, w: b.w, h: b.h }));
        return packing.outputHash(packing.packWith(e.strategy, { id: "small", items: boxes, container: { w: 400, h: 400 } } as never, e.options, 7));
      } catch (error) {
        return error instanceof Error ? error.name : String(error);
      }
    };
    let packed = 0;
    for (const e of entries) {
      const want = hash(e);
      if (!/Error|Unsupported/.test(want)) packed++;
      expect(hash(packOfConfig(space, packConfig(space, e, controls), controls)), e.id).toBe(want);
    }
    expect(packed).toBeGreaterThan(20);
  });

  it("gives an entry of a form the id of its named config", () => {
    const route = configOfState(catalog.route, ROUTE_STAGE, { option: catalog.routers[0]!, params: {} });
    for (const e of PACK_ENTRIES) expect(pairOfConfigs(catalog, roundTrip(stateOfConfig(space.named![e.id]!, PACK_STAGE)), route).pack.id).toBe(e.id);
  });
});

describe("the member form", () => {
  it("wraps one strategy for each strategy of packing with one member", () => {
    const one = new Set(packing.packSpace.stages.find((s) => s.name === "combine")!.options.filter((o) => o.members?.max === 1).map((o) => `combine.${o.id}.members`));
    const places = Object.entries(packing.PACK_SPACE_OPTIONS as Record<string, Record<string, string | null>>);
    const wraps = places.filter(([, options]) => Object.values(options).some((place) => place !== null && one.has(place))).map(([id]) => id);
    // The pack space has a stage for `compact`, so its member is the other stages of the config and not a member of an option.
    expect([...metas].sort()).toEqual([...wraps, "compact"].sort());
  });

  it("gives `compact` its member and the options of the member", () => {
    const entry = coverEntries().find((e) => e.strategy === "compact")!;
    expect(entry.options).toEqual({ strategy: "maxrects", options: { rule: "bl" } });
    const back = packOfConfig(space, space.named![entry.id]!, controls);
    expect(back.options).toMatchObject({ strategy: "maxrects", options: { rule: "bl" } });
    const other = packOfConfig(space, roundTrip({ option: "compact", params: { direction: "left" }, member: { option: "skyline", params: {} } }), controls);
    expect(other).toMatchObject({ strategy: "compact", options: { direction: "left", strategy: "skyline" } });
  });

  it("starts at the default member of the engine", () => {
    // `compact` does not run without a strategy, and its member is not in `members` of the point.
    for (const id of metas.filter((x) => x !== "compact")) {
      const point = packing.configOfStrategy(id, {});
      if (!point.ok) throw new Error(point.reason);
      const member = Object.values(point.config.stages).find((c) => c?.members !== undefined)!.members![0]!;
      // `aspect-fit` does not run without a strategy, so it has no default member. The cover gives it this member.
      if (id !== "aspect-fit") expect(configId(enginePack, member as never), id).toBe(pointOf(DEFAULT_MEMBER));
      expect(configOfState(space, PACK_STAGE, { option: id, params: {} }).stages[PACK_STAGE]!.members, id).toEqual([configOfState(space, PACK_STAGE, { option: "maxrects", params: { rule: "bl" } })]);
    }
  });

  it("sets each member of an order search", () => {
    for (const member of ["rows", "skyline", "guillotine"]) {
      const { strategy, options } = packOfConfig(space, roundTrip({ option: "tabu", params: { iterations: 4 }, member: { option: member, params: {} } }), controls);
      expect(strategy).toBe("tabu");
      expect(options).toMatchObject({ iterations: 4, member: { id: member, strategy: member } });
    }
  });

  it("draws the form of the member with the params of its strategy", () => {
    const html = formHtml(space, PACK_STAGE, { option: "genetic", params: {}, member: { option: "skyline", params: {} } }, { controls: controls.filter((c) => c.engine === "packing"), about: {} }, "p.");
    expect(html).toContain('data-option="p.m."');
    expect(html).toContain('data-form="p.m." data-of="skyline"');
    expect(html).toContain('id="p.m.skyline.wasteMap"');
  });
});

describe("the options from packSpace", () => {
  it("gives each name of a value the value that the engine gives this name", () => {
    let seen = 0;
    for (const c of controls.filter((x) => x.engine === "packing" && x.values !== undefined))
      for (const [name, value] of Object.entries(c.values!)) {
        const members = c.option === "portfolio" ? { members: ["rows", "skyline"] } : {};
        const point = packing.configOfStrategy(c.option, { ...members, [c.key]: value });
        expect(point.ok, `${c.option}.${c.key} ${name}`).toBe(true);
        const params = point.ok ? Object.values(point.config.stages).flatMap((s) => Object.values(s?.params ?? {})) : [];
        expect(params, `${c.option}.${c.key}`).toContain(name);
        seen++;
      }
    expect(seen).toBe(9);
  });

  it("gives a param or a fixed control to each option that packSpace places, and shows no option of another strategy", () => {
    const missing: string[] = [];
    for (const { id } of packing.allStrategies)
      for (const [key, place] of Object.entries((packing.PACK_SPACE_OPTIONS as Record<string, Record<string, string | null>>)[id]!))
        if (place !== null && !controls.some((c) => c.engine === "packing" && c.option === id && c.key === key)) missing.push(`${id}.${key}`);
    expect(missing).toEqual([]);
    expect(controls.some((c) => c.option === "rows" && c.key === "fit")).toBe(false);
  });

  it("lists only values and ranges of packSpace", () => {
    const outside: string[] = [];
    for (const option of space.stages[0]!.options)
      for (const p of option.params) {
        if (p.kind !== "enum" || p.name.endsWith(".mode")) continue;
        for (const v of p.values ?? []) {
          if (v === OMIT) continue;
          // The place `null` tells that `packSpace` leaves the option out, with its reason.
          if ((packing.PACK_SPACE_OPTIONS as Record<string, Record<string, string | null>>)[option.id]![p.name] === null) continue;
          const c = controls.find((x) => x.engine === "packing" && x.option === option.id && x.key === p.name)!;
          const base = option.id === "portfolio" && p.name !== "k" ? { members: ["rows", "skyline"], budgetWork: undefined } : option.id === "treemap" ? { method: "pivot-split" } : option.id === "compact" ? { strategy: "maxrects" } : {};
          const on = p.name === "budgetWork" ? undefined : packing.configOfStrategy(option.id, { ...base, [p.name]: c.values?.[String(v)] ?? v });
          if (on !== undefined && !on.ok) outside.push(`${option.id}.${p.name}=${v}: ${on.reason}`);
        }
      }
    expect(outside).toEqual([]);
  });

  it("does not set an option at its default choice, and reads the value of a number after the switch", () => {
    expect(packOfConfig(space, configOfState(space, PACK_STAGE, { option: "select", params: {} }), controls)).toEqual({ strategy: "select", options: {} });
    const limited = packOfConfig(space, configOfState(space, PACK_STAGE, { option: "portfolio", params: { "maxMembers.mode": "value", maxMembers: 2 } }), controls);
    expect(limited).toEqual({ strategy: "portfolio", options: { maxMembers: 2 } });
    const pivot = (method: string) => packOfConfig(space, configOfState(space, PACK_STAGE, { option: "treemap", params: { method, pivot: "size" } }), controls).options;
    expect(pivot("pivot-split")).toEqual({ method: "pivot-split", pivot: "size" });
    expect(pivot("strip")).toEqual({ method: "strip" });
    expect(canonicalConfig(space, space.named!["pack"]!).stages[PACK_STAGE]!.params).toEqual({ table: "pack" });
  });
});
