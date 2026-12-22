import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { surveyEntries, type MeasureSurvey } from "./measure-survey.ts";
import { NEAT_OBJECTIVES } from "./neat.ts";
import { objectiveLeaders, objectiveProblems, type ObjectiveCandidate } from "./objective.ts";

const registry = surveyEntries(JSON.parse(readFileSync(new URL("../../../docs/measure-survey.json", import.meta.url), "utf8")) as MeasureSurvey);

/** This function gives a layout with the measures of the neat family. */
const layout = (ink: number, crossings: number, tight: number, hard = 0): ObjectiveCandidate => ({
  hard,
  measures: { "pack.overflow": 0, "route.ink": ink, "route.crossings.pairs": crossings, "route.bends": 1, "route.through": 0, "route.clearance.tight": tight, "route.clearance.mean": 20 },
});

describe("the neat objectives", () => {
  it("read only measures of the survey of the engines", () => {
    for (const o of NEAT_OBJECTIVES) expect(objectiveProblems(o, registry), o.id).toEqual([]);
    expect(new Set(NEAT_OBJECTIVES.map((o) => o.id)).size).toBe(NEAT_OBJECTIVES.length);
  });

  it("have different leaders on one set of layouts, because neat has more than one meaning", () => {
    const set = [layout(100, 9, 0.5), layout(300, 0, 0.6), layout(200, 5, 0)];
    expect(objectiveLeaders(set, NEAT_OBJECTIVES, registry)).toEqual([
      { objective: "neat-ink", index: 0, equal: [0] },
      { objective: "neat-crossings", index: 1, equal: [1] },
      { objective: "neat-clearance", index: 2, equal: [2] },
    ]);
  });

  it("agree on a layout that is best on each measure, and no definition pays for a broken rule", () => {
    const set = [layout(100, 0, 0, 1), layout(200, 4, 0.3), layout(300, 9, 0.6)];
    expect(objectiveLeaders(set, NEAT_OBJECTIVES, registry).map((l) => l.index)).toEqual([1, 1, 1]);
  });

  it("give each layout of the first rank, and no leader without a layout", () => {
    expect(objectiveLeaders([layout(1, 1, 0), layout(1, 1, 0)], NEAT_OBJECTIVES, registry).map((l) => l.equal)).toEqual([[0, 1], [0, 1], [0, 1]]);
    expect(objectiveLeaders([{ measures: {}, skipped: "no result" }], NEAT_OBJECTIVES, registry).map((l) => l.index)).toEqual([undefined, undefined, undefined]);
  });
});
