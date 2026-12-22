import { type LayoutRecord, objectiveProblems, surveyEntries } from "@mark1russell7/layout-contract";
import { beforeAll, describe, expect, it } from "vitest";
import manifestText from "../../joint/corpus/joint-v2/corpus.json?raw";
import { buildCatalog } from "./build-catalog.ts";
import { PRESETS, refOf } from "./inputs.ts";
import { operate } from "./jobs.ts";
import { BENCHMARK, choiceOf, DEFAULT_SPACING, neatLeaders, OBJECTIVE_CHOICES, objectiveOf, rankViews, registryOf, SPACING_RANGE, spacingOf } from "./objectives.ts";
import type { RankView } from "./protocol.ts";

const catalog = buildCatalog(manifestText, { packing: "test", highways: "test", contract: "test" });

describe("the objectives of the compare page", () => {
  it("reads only measures that the survey of the engines has", () => {
    const registry = surveyEntries(catalog.measures);
    for (const c of OBJECTIVE_CHOICES) for (const spacing of [SPACING_RANGE.min, SPACING_RANGE.max]) {
      const o = objectiveOf(c, spacing);
      expect(o === undefined, c.id).toBe(c.id === BENCHMARK);
      if (o !== undefined) expect(objectiveProblems(o, registry), c.id).toEqual([]);
    }
  });

  it("gives the default for an address that it does not know", () => {
    expect([choiceOf(null).id, choiceOf("nope").id, choiceOf("neat").id]).toEqual([BENCHMARK, BENCHMARK, "neat"]);
    expect([null, "", "x", "25", "0", "999"].map(spacingOf)).toEqual([DEFAULT_SPACING, DEFAULT_SPACING, DEFAULT_SPACING, 24, SPACING_RANGE.min, SPACING_RANGE.max]);
  });
});

describe("the ranks of real pairs", () => {
  const records = new Map<string, LayoutRecord>();
  let ranks: readonly RankView[] = [];
  beforeAll(() => {
    const routers = catalog.routers.slice(0, 5).map((r) => ({ id: r, router: r, options: {} }));
    // A lane pair takes the same way as a pair without lanes, so the objective also ranks the lanes.
    const lanes = catalog.jointPairs.flatMap((j) => (j.lane === undefined ? [] : [j.lane])).slice(0, 2);
    operate({ type: "run", job: 1, input: refOf(catalog, { kind: "preset", id: PRESETS[0]!.id })!, packs: catalog.benchPacks.slice(0, 6), routers, lanes }, (m) => {
      if (m.type !== "pair") return;
      records.set(m.view.pair, m.record);
      ranks = m.ranks;
    });
  });
  const by = (id: string, spacing = DEFAULT_SPACING): readonly RankView[] => rankViews(ranks, records, objectiveOf(choiceOf(id), spacing), catalog.measures);
  /** This function gives the values of a measure in the order of the ranks, for the pairs with the lowest hard count. */
  const top = (views: readonly RankView[], measure: string): number[] => {
    const least = Math.min(...views.filter((v) => v.rank !== undefined).map((v) => v.hard));
    return views.filter((v) => v.rank !== undefined && v.hard === least).map((v) => records.get(v.pair)!.measures[measure]!);
  };

  it("keeps the ranks of the benchmark without an objective", () => {
    expect(by(BENCHMARK)).toBe(ranks);
  });

  it("keeps each pair, lane pairs too, and puts the lowest hard count first for each objective", () => {
    for (const c of OBJECTIVE_CHOICES) {
      const views = by(c.id);
      expect(views.map((v) => v.pair).sort(), c.id).toEqual([...records.keys()].sort());
      const hard = views.filter((v) => v.rank !== undefined).map((v) => v.hard);
      expect(hard[0], c.id).toBe(Math.min(...hard));
    }
    expect([...records.keys()].some((p) => p.startsWith("lanes-"))).toBe(true);
  });

  it("gives the leader of each definition of neat, the same pair as the first card of its objective", () => {
    const leaders = neatLeaders(ranks, records, registryOf(catalog.measures));
    expect(leaders.map((l) => l.choice.id)).toEqual(["neat-ink", "neat-crossings", "neat-clearance"]);
    for (const l of leaders) expect(by(l.choice.id)[0]!.pair, l.choice.id).toBe(l.pair);
    const inks = top(by("neat-ink"), "route.ink");
    expect(inks[0]!).toBeLessThanOrEqual(Math.min(...inks) + 0.02 * (Math.max(...inks) - Math.min(...inks)));
    expect(neatLeaders([], new Map(), registryOf(catalog.measures))).toEqual([]);
  });

  it("gives the rank of each neat leader when the reader presses a box, from the values in that state", () => {
    const views = by("highlight");
    for (const l of neatLeaders(ranks, records, registryOf(catalog.measures))) expect(l.highlight, l.choice.id).toBe(views.find((v) => v.pair === l.pair)!.rank);
    const values = [...records.values()].flatMap((r) => (r.skipped === undefined ? [[r.measures["structure.node.crossings"]!, r.measures["structure.node.crossings@highlight"]!]] : []));
    expect(values.length).toBeGreaterThan(0);
    for (const [all, pressed] of values) expect(pressed!).toBeLessThanOrEqual(all!);
    expect(values.some(([all, pressed]) => pressed! < all!)).toBe(true);
  });

  it("puts the most fill first for the objective densest, with a band of 0.01", () => {
    const fills = top(by("densest"), "joint.fill");
    expect(fills[0]!).toBeGreaterThanOrEqual(Math.max(...fills) - 0.01);
  });

  it("puts the nearest gap first for the objective spacing, and another spacing gives another loss", () => {
    for (const want of [SPACING_RANGE.min, 40]) {
      const loss = top(by("spacing", want), "pack.balance.gapMean").map((g) => Math.abs(g - want) / (Math.abs(g - want) + want));
      expect(loss[0]!).toBeLessThanOrEqual(Math.min(...loss) + 0.05);
    }
  });
});
