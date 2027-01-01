import { readFileSync } from "node:fs";
import { candidateOfRecord, type LayoutRecord, type MeasureSurvey, type Objective, OBJECTIVE_SCHEMA, type ObjectiveCandidate, rankByObjective, surveyEntries } from "@mark1russell7/layout-contract";
import { app, type Expr, lit } from "@mark1russell7/vex";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { jointCorpus, runInput, SET_V2 } from "./index.ts";
import { measureRef, type VexTerm, vexTermProblems, vexTerms } from "./vex-terms.ts";

const registry = surveyEntries(JSON.parse(readFileSync(new URL("../../../docs/measure-survey.json", import.meta.url), "utf8")) as MeasureSurvey);
const FILL = "joint.fill";
const TURN = "route.turn.mean";
/** The empty share of the container plus one tenth of the turns, as a formula. The value has no upper limit. */
const formula: Expr = app("add", app("subtract", lit(1), measureRef(FILL)), app("divide", measureRef(TURN), lit(10)));
const plain = (m: Readonly<Record<string, number>>): number => 1 - m[FILL]! + m[TURN]! / 10;
const spec = { id: "custom.wasteAndTurns", unit: "no unit", direction: "lower", min: 0, max: Infinity } as const;
const term: VexTerm = { spec, formula };
const objective = (measure: string): Objective => ({ schema: OBJECTIVE_SCHEMA, id: "mine", tiers: [{ terms: [{ measure }] }] });

/** This function gives the ranks of layouts by the formula, and by the same math as plain code. */
function bothRanks(layouts: readonly ObjectiveCandidate[]): [unknown, unknown] {
  const terms = vexTerms([term], registry);
  const byCode = layouts.map((c) => (c.skipped === undefined ? { ...c, measures: { ...c.measures, [spec.id]: plain(c.measures) } } : c));
  return [rankByObjective(layouts.map(terms.candidate), objective(spec.id), terms.registry), rankByObjective(byCode, objective(spec.id), terms.registry)];
}

describe("vexTerms", () => {
  it("ranks the records of a real run as the same term in plain code", () => {
    const { manifest, inputs } = jointCorpus(SET_V2);
    const order = inputs.map((input, i) => ({ input, cell: manifest.inputs[i]!.cell })).sort((a, b) => a.input.boxes.length - b.input.boxes.length).filter((x) => (x.input.edges?.length ?? 0) > 0);
    let live = 0;
    for (const { input, cell } of order.slice(0, 3)) {
      const records: readonly LayoutRecord[] = runInput(input, cell, { pairs: ["shelf+straight", "maxrects+straight", "skyline+straight"] });
      const layouts = records.map(candidateOfRecord);
      live += layouts.filter((c) => c.skipped === undefined).length;
      const [byFormula, byCode] = bothRanks(layouts);
      expect(byFormula).toEqual(byCode);
    }
    expect(live).toBeGreaterThan(3);
  });

  it("ranks drawn records as the same term in plain code", async () => {
    const layout = fc.record({ measures: fc.record({ [FILL]: fc.double({ min: 0, max: 1, noNaN: true }), [TURN]: fc.double({ min: 0, max: 50, noNaN: true }) }), hard: fc.nat(2) });
    await fc.assert(
      fc.property(fc.array(layout, { minLength: 1, maxLength: 12 }), (layouts) => {
        const [byFormula, byCode] = bothRanks(layouts as readonly ObjectiveCandidate[]);
        expect(byFormula).toEqual(byCode);
      }),
      { seed: 1, numRuns: 200 },
    );
  });

  it("gives no value for a missing measure and for a value that is not finite", () => {
    const { candidate, registry: all } = vexTerms([term, { spec: { ...spec, id: "custom.inverse" }, formula: app("divide", lit(1), measureRef(FILL)) }], registry);
    const got = candidate({ measures: { [FILL]: 0 } });
    expect(got.measures).toEqual({ [FILL]: 0 });
    const [first, second] = rankByObjective([got, candidate({ measures: { [FILL]: 0.5, [TURN]: 1 } })], objective(spec.id), all);
    expect([first!.index, second!.index, second!.missing]).toEqual([1, 0, [spec.id]]);
  });

  it("keeps a skipped layout, and does not change the given layout", () => {
    const { candidate } = vexTerms([term], registry);
    const skipped = { measures: {}, skipped: "no layout" };
    expect(candidate(skipped)).toBe(skipped);
    const given = Object.freeze({ measures: Object.freeze({ [FILL]: 1, [TURN]: 0 }) });
    expect(candidate(given).measures[spec.id]).toBe(0);
    expect(Object.keys(given.measures)).toEqual([FILL, TURN]);
  });

  it("throws for an op that no domain has, and for a value that is not a number", () => {
    const at = (f: Expr) => () => vexTerms([{ spec, formula: f }], registry).candidate({ measures: { [FILL]: 1 } });
    expect(at(app("noSuchOp", measureRef(FILL)))).toThrow(/custom\.wasteAndTurns gave an error/);
    expect(at(app("gt", measureRef(FILL), lit(0)))).toThrow(/of the type boolean/);
  });
});

describe("vexTermProblems", () => {
  const faults = (t: Partial<Omit<VexTerm, "spec">> & { readonly id?: string }): string[] => vexTermProblems([{ spec: { ...spec, id: t.id ?? spec.id }, formula: t.formula ?? formula }], registry);

  it("accepts a term after a write and a read as JSON", () => {
    expect(vexTermProblems([JSON.parse(JSON.stringify(term)) as VexTerm].map((t) => ({ ...t, spec })), registry)).toEqual([]);
  });

  it("names each fault", () => {
    expect(faults({ id: "wasteAndTurns" })[0]).toContain("does not start with custom.");
    expect(vexTermProblems([term, term], registry)).toEqual(['the term "custom.wasteAndTurns" has an id that is in use']);
    expect(faults({ formula: { tag: "nothing" } as unknown as Expr })[0]).toContain("no Vex expression");
    expect(faults({ formula: measureRef("joint.fil") })[0]).toContain("not in the registry");
    expect(faults({ formula: { tag: "ref", path: ["joint", "fill"] } as Expr })[0]).toContain("as 2 fields");
    const timed = [...registry, { ...registry[0]!, id: "stage.ms", noise: "timed" as const }];
    expect(vexTermProblems([{ spec, formula: measureRef("stage.ms") }], timed)[0]).toContain("a time of the machine");
    expect(() => vexTerms([term, term], registry)).toThrow(/in use/);
  });
});
