import { type AttractRule, CLARITY_OBJECTIVE, edgeStep, ghostLinks, type LayoutInput, type MeasureSurvey, NEAT_OBJECTIVES, type Objective, OBJECTIVE_SCHEMA, type PackOutput, stepRandom, surveyEntries, withEdgeGroups } from "@mark1russell7/layout-contract";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ablateBundleRule, ablateTerm, drawingMeasures, GROUP_ROUTERS, groupedRouter, ruleTerms } from "./ablation.ts";
import { energyProblem, LENGTH_TERM, placesOf } from "./energy.ts";
import { type PackEntry, packEntry, packInputOf } from "./runner.ts";

const ROWS: PackEntry = { id: "rows", strategy: "rows", options: {} };
const GROUP: AttractRule = { id: "group", same: "group", weight: 1 };
const registry = surveyEntries(JSON.parse(readFileSync(new URL("../../../docs/measure-survey.json", import.meta.url), "utf8")) as MeasureSurvey);

/** This function gives an input of 15 boxes in 3 declared groups. The edges are random, so they do not follow the groups. */
function grouped(seed: number): LayoutInput {
  const random = stepRandom(seed, "ablation-test");
  const boxes = Array.from({ length: 15 }, (_, i) => ({ id: `b${i}`, w: 40 + Math.floor(random() * 30), h: 30, margin: 8 }));
  const input = edgeStep({ schema: "layout-input/1", id: `t${seed}`, seed, container: { fixed: "none" }, boxes }, { edgeDensity: "sparse", edgeShape: "random" }, seed);
  return { ...input, boxes: input.boxes.map((b, i) => ({ ...b, group: `g${i % 3}` })) };
}

describe("ruleTerms", () => {
  it("give the mean distance of the ghost edges, one term for each rule", () => {
    const boxes = [{ id: "a", x: 0, y: 0, w: 10, h: 10, group: "g" }, { id: "b", x: 30, y: 0, w: 10, h: 10, group: "g" }, { id: "c", x: 90, y: 0, w: 10, h: 10 }];
    const problem = energyProblem({ schema: "layout-input/1", id: "x", boxes }, { w: 100, h: 10 });
    const terms = ruleTerms([{ ...GROUP, weight: 3 }, { id: "uses", pairs: [{ a: "a", b: "c" }], weight: 2 }]);
    expect(terms.map((t) => [t.term.id, t.weight, t.term.prepare(problem)(placesOf(problem))])).toEqual([["ghost:group", 3, 3], ["ghost:uses", 2, 9]]);
  });
});

describe("ablateTerm", () => {
  const inputs = Array.from({ length: 14 }, (_, i) => grouped(i + 1));

  it("tells that a group rule pays on the silhouette, and not on the clarity when the edges do not follow the groups", () => {
    const near: Objective = { schema: OBJECTIVE_SCHEMA, id: "groups-near", tiers: [{ terms: [{ measure: "structure.groups.silhouette" }] }] };
    const options = { pack: ROWS, router: "straight", registry, steps: 1500, objectives: [near, CLARITY_OBJECTIVE, ...NEAT_OBJECTIVES] };
    const result = ablateTerm(inputs, ruleTerms([GROUP])[0]!, options);
    expect(result.inputs).toBe(14);
    expect(result.term).toBe("ghost:group");
    expect(result.change["structure.groups.silhouette"]!).toBeGreaterThan(0.1);
    expect(result.votes.map((v) => v.objective)).toEqual(["groups-near", "clarity", "neat-ink", "neat-crossings", "neat-clearance"]);
    for (const v of result.votes) expect(v.better + v.worse + v.equal).toBe(14);
    expect(result.change["structure.neighbors.kept"]!).toBeLessThan(0);
    expect(result.votes[0]!.p).toBeLessThan(0.05);
    expect(result.pays).toBe(true);
    expect(ablateTerm(inputs, ruleTerms([GROUP])[0]!, { ...options, decide: "clarity" }).pays).toBe(false);
  });

  it("tells that a term with no effect does not pay", () => {
    const near: Objective = { schema: OBJECTIVE_SCHEMA, id: "near", tiers: [{ terms: [{ measure: "structure.groups.silhouette" }] }] };
    // Three inputs cannot give a sign test below the level, also when each one is better.
    expect(ablateTerm(inputs.slice(0, 3), ruleTerms([GROUP])[0]!, { pack: ROWS, router: "straight", registry, objectives: [near] })).toMatchObject({ votes: [{ better: 3, worse: 0 }], pays: false });
    const none = { term: { ...LENGTH_TERM, id: "none", prepare: () => () => 0 }, weight: 1 };
    const result = ablateTerm(inputs.slice(0, 3), none, { pack: ROWS, router: "straight", registry, steps: 200 });
    expect(result.votes.every((v) => v.equal === 3 && v.p === 1)).toBe(true);
    expect(result.pays).toBe(false);
    expect(Object.values(result.change).every((c) => c === 0)).toBe(true);
  });

  it("does not count an input that the optimizer cannot read, and refuses an unknown objective", () => {
    const odd: LayoutInput = { ...inputs[0]!, boxes: inputs[0]!.boxes.map((b, i) => (i === 0 ? { ...b, parent: "b1" } : b)) };
    const options = { pack: ROWS, router: "straight", registry, steps: 50 };
    expect(ablateTerm([odd], ruleTerms([GROUP])[0]!, options)).toMatchObject({ inputs: 0, pays: false, change: {} });
    expect(() => ablateTerm([], ruleTerms([GROUP])[0]!, { ...options, decide: "x" })).toThrow(RangeError);
  });

  it("reads the overflow and the routes of a pack", () => {
    const measures = drawingMeasures(inputs[0]!, packEntry(ROWS, packInputOf(inputs[0]!), 1), "straight");
    expect(measures["pack.overflow"]).toBe(0);
    expect(measures["route.ink"]!).toBeGreaterThan(0);
    expect(measures["structure.groups.silhouette"]).toBeDefined();
  });
});

describe("ghostLinks", () => {
  it("change the graph order of a packer, so a rule works without the optimizer", () => {
    const input = grouped(1);
    const bfs: PackEntry = { id: "rows-graph-bfs", strategy: "rows", options: { sortOrder: "graph-bfs" } };
    const pack = { ...packInputOf(input), links: ghostLinks(input, [{ ...GROUP, weight: 20 }]) };
    const silhouette = (p: typeof pack): number => drawingMeasures(input, packEntry(bfs, p, 1), "straight")["structure.groups.silhouette"]!;
    expect(silhouette(pack)).toBeGreaterThan(silhouette({ ...pack, links: ghostLinks(input, []) }));
  });
});

/** Six near parallel edges from the left to the right: three between boxes of the group `p`, then three between boxes of the group `q`. Three more edges of `p` go down, far from them. */
const lines: LayoutInput = {
  schema: "layout-input/1",
  id: "lines",
  boxes: [
    ...[0, 1, 2, 3, 4, 5].flatMap((i) => ["l", "r"].map((side) => ({ id: `${side}${i}`, w: 40, h: 20, group: i < 3 ? "p" : "q" }))),
    ...[0, 1, 2].flatMap((i) => ["u", "d"].map((side) => ({ id: `${side}${i}`, w: 40, h: 20, group: "p" }))),
  ],
  edges: [...[0, 1, 2, 3, 4, 5].map((i) => ({ id: `e${i}`, source: `l${i}`, target: `r${i}` })), ...[0, 1, 2].map((i) => ({ id: `v${i}`, source: `u${i}`, target: `d${i}` }))],
};
const placed: PackOutput = {
  placements: [
    ...[0, 1, 2, 3, 4, 5].flatMap((i) => [{ id: `l${i}`, x: 0, y: 30 * i, w: 40, h: 20 }, { id: `r${i}`, x: 600, y: 30 * i, w: 40, h: 20 }]),
    ...[0, 1, 2].flatMap((i) => [{ id: `u${i}`, x: 1200 + 60 * i, y: 0, w: 40, h: 20 }, { id: `d${i}`, x: 1200 + 60 * i, y: 600, w: 40, h: 20 }]),
  ],
  overflow: [],
  size: { w: 1360, h: 620 },
  moved: [],
};

describe("a rule in the bundles", () => {
  it("is for the four bundling routers and one form of the portfolio", () => {
    expect(GROUP_ROUTERS).toEqual(["hdbscan", "fdeb", "spectral", "resistance", "w3c:hdbscan+stretch"]);
  });

  it.each(["hdbscan", "fdeb", "spectral", "resistance"])("splits the mixed bundle of %s, and the purity goes to 1", (name) => {
    // With three edges in a group, the core distance of `hdbscan` reads the second neighbour.
    const router = { id: name, router: name, options: name === "hdbscan" ? { minSamples: 2 } : {} };
    const input = withEdgeGroups(lines, GROUP);
    const [without, withRule] = [drawingMeasures(input, placed, router), drawingMeasures(input, placed, groupedRouter(router, { ...GROUP, weight: 99 }))];
    expect(without["structure.bundle.purity"]!).toBeLessThan(0.75);
    expect(withRule["structure.bundle.purity"]).toBe(1);
    // The rule needs the groups on the edges. Without them, the bundle stays.
    expect(drawingMeasures(lines, placed, groupedRouter(router, { ...GROUP, weight: 99 }))).toEqual(drawingMeasures(lines, placed, router));
  });

  it("gives the weight of the rule to the option of the router, and keeps the other options", () => {
    expect(groupedRouter({ id: "f", router: "fdeb", options: { cycles: 3 } }, { ...GROUP, weight: 3 })).toEqual({ id: "f~group", router: "fdeb", options: { cycles: 3, groupWeight: 0.75 } });
    expect(() => groupedRouter("corners", GROUP)).toThrow(/no group term/);
    for (const weight of [0, -1, Number.NaN, Infinity]) expect(() => groupedRouter("fdeb", { ...GROUP, weight })).toThrow(RangeError);
  });

  it("does not pay when the inputs have no mixed bundle, and counts each input with routes", () => {
    const inputs = Array.from({ length: 3 }, (_, i) => grouped(i + 1));
    const result = ablateBundleRule(inputs, GROUP, { pack: ROWS, router: "spectral", registry });
    expect(result).toMatchObject({ term: "bundle:group", inputs: 3, pays: false });
    expect(result.votes.map((v) => v.objective)).toEqual(["clarity", "neat-ink", "neat-crossings", "neat-clearance"]);
    expect(() => ablateBundleRule(inputs, GROUP, { pack: ROWS, router: "spectral", registry, decide: "x" })).toThrow(/ablateBundleRule/);
    const alone: LayoutInput = { ...inputs[0]!, edges: [] };
    expect(ablateBundleRule([alone], GROUP, { pack: ROWS, router: "spectral", registry }).inputs).toBe(0);
  });
});
