import { type AttractRule, CLARITY_OBJECTIVE, edgeStep, ghostLinks, type LayoutInput, type MeasureSurvey, NEAT_OBJECTIVES, type Objective, OBJECTIVE_SCHEMA, stepRandom, surveyEntries } from "@mark1russell7/layout-contract";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ablateTerm, drawingMeasures, ruleTerms } from "./ablation.ts";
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
