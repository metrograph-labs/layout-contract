import { readFileSync } from "node:fs";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checkRegistry } from "./measure-registry.ts";
import { type MeasureSurvey, surveyEntries } from "./measure-survey.ts";
import { objectiveProblems, rankByObjective } from "./objective.ts";
import { bundlePurity, CLARITY_OBJECTIVE, HIGHLIGHT_OBJECTIVE, type Drawing, type DrawnBox, drawingOf, type DrawnEdge, groupSilhouette, neighborsKept, nodeReadings, STRUCTURE_MEASURES } from "./structure.ts";
import { highlightMeasures, structureMeasures } from "./drawing-measures.ts";

const SEED = 730;
/** This function gives a box of size 2 with its center at the point. */
const box = (id: string, x: number, y: number, group?: string): DrawnBox => ({ id, x: x - 1, y: y - 1, w: 2, h: 2, ...(group === undefined ? {} : { group }) });
/** This function gives a line through points, each as `[x, y]`. */
const line = (id: string, source: string, target: string, ...points: readonly (readonly [number, number])[]): DrawnEdge => ({ id, source, target, points: points.map(([x, y]) => ({ x, y })) });

describe("drawingOf", () => {
  const input = {
    boxes: [
      { id: "a", x: 0, y: 0, w: 2, h: 2, group: "g" },
      { id: "b", x: 10, y: 0, w: 4, h: 4 },
      { id: "out", w: 1, h: 1 },
    ],
    edges: [
      { id: "e", source: "a", target: "b" },
      { id: "f", source: "a", target: "out" },
    ],
  };

  it("draws straight lines between the centers without routes, and leaves out a box without a position", () => {
    expect(drawingOf(input)).toEqual({ boxes: [{ id: "a", x: 0, y: 0, w: 2, h: 2, group: "g" }, { id: "b", x: 10, y: 0, w: 4, h: 4 }], edges: [line("e", "a", "b", [1, 1], [12, 2])] });
  });

  it("draws the routes, and leaves out an edge without a route", () => {
    expect(drawingOf(input, [{ edge: "e", points: [{ x: 2, y: 1 }, { x: 10, y: 1 }] }]).edges).toEqual([line("e", "a", "b", [2, 1], [10, 1])]);
    expect(drawingOf(input, []).edges).toEqual([]);
  });
});

describe("groupSilhouette", () => {
  it("is near 1 for tight groups that are far apart, and below 0 for mixed groups", () => {
    expect(groupSilhouette([box("a", 0, 0, "g"), box("b", 1, 0, "g"), box("c", 100, 0, "h"), box("d", 101, 0, "h")])).toBeCloseTo(0.99, 2);
    expect(groupSilhouette([box("a", 0, 0, "g"), box("b", 100, 0, "g"), box("c", 1, 0, "h"), box("d", 101, 0, "h")])!).toBeLessThan(-0.4);
  });

  it("counts a box alone in its group as 0, and has no value for fewer than 2 groups", () => {
    expect(groupSilhouette([box("a", 0, 0, "g"), box("b", 5, 0, "h")])).toBe(0);
    expect(groupSilhouette([box("a", 0, 0, "g"), box("b", 5, 0, "g"), box("c", 9, 0)])).toBeUndefined();
  });
});

describe("neighborsKept", () => {
  const chain = (order: readonly string[]): Drawing => ({
    boxes: order.map((id, i) => box(id, i * 10, 0)),
    edges: [line("e", "a", "b", [0, 0], [1, 1]), line("f", "b", "c", [0, 0], [1, 1])],
  });

  it("is 1 when each neighbour is a nearest box, and falls when a stranger is between two neighbours", () => {
    expect(neighborsKept(chain(["a", "b", "c", "x"]))).toBe(1);
    expect(neighborsKept(chain(["a", "x", "b", "c"]))!).toBeLessThan(1);
    expect(neighborsKept({ boxes: [box("a", 0, 0)], edges: [] })).toBeUndefined();
  });

  it("compares equal counts: one common box of two gives 1 / 3", () => {
    // The nearest two boxes of `b` are `x` and `c`, and its neighbours are `a` and `c`. `a` has the nearest box `x`, and `c` has the nearest box `b`.
    expect(neighborsKept(chain(["a", "x", "b", "c"]))).toBeCloseTo((0 + 1 / 3 + 1) / 3, 12);
  });
});

describe("bundlePurity", () => {
  const boxes = [box("a", 0, 0, "g"), box("b", 0, 5, "g"), box("c", 50, 0, "h"), box("d", 50, 5, "h"), box("p", 0, 20, "i"), box("q", 50, 20, "j")];
  const trunk = [[10, 10], [40, 10]] as const;

  it("is 1 for a trunk of lines between the same groups, and 0 for a trunk of lines with no common group", () => {
    expect(bundlePurity({ boxes, edges: [line("e", "a", "c", ...trunk), line("f", "b", "d", ...trunk)] })).toBe(1);
    expect(bundlePurity({ boxes, edges: [line("e", "a", "c", ...trunk), line("f", "p", "q", ...trunk)] })).toBe(0);
  });

  it("is the share of the related pairs over the shared length", () => {
    // Three lines share 30 units: one pair of three is related. Then two unrelated lines share 10 more units.
    const edges = [line("e", "a", "c", ...trunk), line("f", "b", "d", ...trunk), line("x", "p", "q", ...trunk)];
    expect(bundlePurity({ boxes, edges })).toBeCloseTo(1 / 3, 12);
    const longer = [line("e", "a", "c", [10, 10], [50, 10]), edges[1]!, line("x", "p", "q", [50, 10], [10, 10])];
    expect(bundlePurity({ boxes, edges: longer })).toBeCloseTo((30 / 3 + 0) / 40, 12);
  });

  it("uses the box as the group when no group is declared, and is 1 without a shared stretch", () => {
    const plain = ["a", "b", "c", "d"].map((id, i) => box(id, i * 10, 0));
    expect(bundlePurity({ boxes: plain, edges: [line("e", "a", "b", ...trunk), line("f", "a", "c", ...trunk)] })).toBe(1);
    expect(bundlePurity({ boxes: plain, edges: [line("e", "a", "b", ...trunk), line("f", "c", "d", ...trunk)] })).toBe(0);
    expect(bundlePurity({ boxes: plain, edges: [line("e", "a", "b", ...trunk), line("f", "c", "d", [10, 11], [40, 11])] })).toBe(1);
  });
});

describe("nodeReadings", () => {
  it("gives the crossings, the ink, the angle and the shared share of each node", () => {
    const drawing: Drawing = {
      boxes: [box("a", 0, 0), box("b", 20, 0), box("c", 0, 20), box("d", 20, 20), box("alone", 90, 90)],
      edges: [line("ad", "a", "d", [0, 0], [20, 20]), line("bc", "b", "c", [20, 0], [0, 20]), line("ab", "a", "b", [0, 0], [20, 0])],
    };
    const [a, b, c, d, ...rest] = nodeReadings(drawing);
    expect(rest).toEqual([]);
    expect(a).toMatchObject({ id: "a", degree: 2, crossings: 1, shared: 0 });
    expect(a!.ink).toBeCloseTo(20 + 20 * Math.SQRT2, 9);
    expect(a!.angle).toBeCloseTo(45 / 180, 9);
    expect(b).toMatchObject({ id: "b", degree: 2, crossings: 1 });
    expect(c!.angle).toBeUndefined();
    expect(d).toMatchObject({ degree: 1, crossings: 1 });
  });

  it("counts a shared stretch one time in the ink, and gives the angle 0 to two lines on one trunk", () => {
    const drawing: Drawing = {
      boxes: [box("a", 0, 0), box("b", 30, 0), box("c", 20, 10), box("z", 0, 40), box("y", 9, 40)],
      edges: [line("ab", "a", "b", [1, 0], [30, 0]), line("ac", "a", "c", [1, 0], [20, 0], [20, 10]), line("zy", "z", "y", [5, 0], [15, 0])],
    };
    const [a, b] = nodeReadings(drawing);
    expect(a!.ink).toBeCloseTo(29 + 10, 9);
    expect(a!.angle).toBe(0);
    expect(a!.shared).toBeCloseTo(10 / 39, 9);
    expect(b!.shared).toBeCloseTo(19 / 29, 9);
  });

  it("finds a shared diagonal of two lines that go in opposite directions", () => {
    const drawing: Drawing = { boxes: [box("a", 0, 0), box("b", 30, 30), box("c", 10, 50), box("d", 50, 10)], edges: [line("ab", "a", "b", [0, 0], [30, 30]), line("dc", "d", "c", [50, 10], [20, 20], [10, 10], [10, 50])] };
    expect(nodeReadings(drawing)[0]!.shared).toBeCloseTo(1 / 3, 9);
  });

  it("measures the angle across the direction from which the angles count", () => {
    const at = (deg: number): readonly [number, number] => [Math.cos((deg * Math.PI) / 180) * 50, Math.sin((deg * Math.PI) / 180) * 50];
    const ends = [at(170), at(-170), at(0)];
    const drawing: Drawing = { boxes: [box("hub", 0, 0), ...ends.map(([x, y], i) => box(`s${i}`, x, y))], edges: ends.map((p, i) => line(`e${i}`, "hub", `s${i}`, [0, 0], p)) };
    expect(nodeReadings(drawing)[0]!.angle).toBeCloseTo(20 / 120, 9);
  });

  it("gives an even star the ideal angle 1", () => {
    const star = [0, 1, 2, 3, 4].map((i) => [Math.cos((i * 2 * Math.PI) / 5) * 50, Math.sin((i * 2 * Math.PI) / 5) * 50] as const);
    const drawing: Drawing = { boxes: [box("hub", 0, 0), ...star.map(([x, y], i) => box(`s${i}`, x, y))], edges: star.map((p, i) => line(`e${i}`, "hub", `s${i}`, [0, 0], p)) };
    expect(nodeReadings(drawing)[0]!.angle).toBeCloseTo(1, 9);
  });

  // A brute-force count on unit steps of a grid is the second definition of the ink, the shared share and the purity.
  it("agrees with a count of the unit steps for lines on a grid", async () => {
    const point = fc.tuple(fc.integer({ min: 0, max: 6 }), fc.integer({ min: 0, max: 6 }));
    const edge = fc.record({ s: fc.integer({ min: 0, max: 4 }), t: fc.integer({ min: 0, max: 4 }), from: point, to: point });
    const groups = fc.array(fc.option(fc.constantFrom("g", "h"), { nil: undefined }), { minLength: 5, maxLength: 5 });
    await fc.assert(
      fc.property(fc.array(edge, { minLength: 1, maxLength: 7 }), groups, (list, names) => {
        const boxes = names.map((g, i) => box(`b${i}`, i * 3, 0, g));
        const edges = list.map((e, i) => line(`e${i}`, `b${e.s}`, `b${e.t}`, e.from, [e.to[0], e.from[1]], e.to)).filter((e) => e.points[0]!.x !== e.points[2]!.x || e.points[0]!.y !== e.points[2]!.y);
        const steps = new Map<string, Set<number>>();
        for (const [i, e] of edges.entries())
          for (let k = 1; k < 3; k++) {
            const [a, b] = [e.points[k - 1]!, e.points[k]!];
            const n = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
            for (let u = 0; u < n; u++) {
              const key = `${a.x + ((b.x - a.x) * (u + 0.5)) / n}:${a.y + ((b.y - a.y) * (u + 0.5)) / n}`;
              steps.set(key, (steps.get(key) ?? new Set()).add(i));
            }
          }
        const tag = (id: string): string => boxes.find((b) => b.id === id)!.group ?? id;
        const related = (a: DrawnEdge, b: DrawnEdge): boolean => [a.source, a.target].some((x) => [b.source, b.target].some((y) => tag(x) === tag(y)));
        let sharedSteps = 0;
        let pure = 0;
        for (const on of steps.values()) {
          const ids = [...on];
          const pairs = ids.flatMap((a, i) => ids.slice(i + 1).map((b) => related(edges[a]!, edges[b]!)));
          if (pairs.length === 0) continue;
          sharedSteps++;
          pure += pairs.filter(Boolean).length / pairs.length;
        }
        const drawing = { boxes, edges };
        expect(bundlePurity(drawing)).toBeCloseTo(sharedSteps === 0 ? 1 : pure / sharedSteps, 9);
        for (const r of nodeReadings(drawing)) {
          const own = [...steps.values()].filter((on) => [...on].some((i) => edges[i]!.source === r.id || edges[i]!.target === r.id));
          const foreign = own.filter((on) => [...on].some((i) => edges[i]!.source !== r.id && edges[i]!.target !== r.id));
          expect(r.ink).toBeCloseTo(own.length, 9);
          expect(r.shared).toBeCloseTo(own.length === 0 ? 0 : foreign.length / own.length, 9);
        }
      }),
      { seed: SEED, numRuns: 300 },
    );
  });
});

describe("structureMeasures", () => {
  const drawing: Drawing = {
    boxes: [{ ...box("a", 0, 0, "g"), orbit: 1 }, box("b", 5, 0, "g"), box("c", 50, 0, "h"), box("d", 55, 0, "h")],
    edges: [line("ab", "a", "b", [1, 0], [4, 0]), line("cd", "c", "d", [51, 0], [54, 0]), line("ac", "a", "c", [0, 1], [0, 9], [50, 9], [50, 1])],
  };

  it("gives a value in the range of its entry for each measure, and the entries are good", () => {
    expect(checkRegistry(STRUCTURE_MEASURES)).toEqual([]);
    const m = structureMeasures(drawing);
    expect(Object.keys(m).sort()).toEqual(STRUCTURE_MEASURES.map((e) => e.id).sort());
    for (const e of STRUCTURE_MEASURES) {
      expect(m[e.id]!, e.id).toBeGreaterThanOrEqual(e.min);
      expect(m[e.id]!, e.id).toBeLessThanOrEqual(e.max);
    }
  });

  it("reads the hard nodes: P95 of the ink and P05 of the angle", () => {
    // Ten separate pairs of lines: each middle node has a wider angle and a longer line than the one before it.
    const boxes: DrawnBox[] = [];
    const edges: DrawnEdge[] = [];
    for (let i = 0; i < 10; i++) {
      const [y, r, turn] = [i * 1000, 20 + i * 10, ((i + 1) * Math.PI) / 11];
      const end = [Math.cos(turn) * r, y + Math.sin(turn) * r] as const;
      boxes.push(box(`m${i}`, 0, y), box(`p${i}`, r, y), box(`q${i}`, ...end));
      edges.push(line(`p${i}`, `m${i}`, `p${i}`, [0, y], [r, y]), line(`q${i}`, `m${i}`, `q${i}`, [0, y], end));
    }
    const m = structureMeasures({ boxes, edges });
    expect(m["structure.node.ink"]!).toBeGreaterThan(180);
    expect(m["structure.node.angle"]!).toBeLessThan(0.2);
  });

  it("gives no value that the drawing cannot have", () => {
    expect(structureMeasures({ boxes: [], edges: [] })).toEqual({});
    expect(Object.keys(structureMeasures({ boxes: [box("a", 0, 0), box("b", 9, 0)], edges: [line("e", "a", "b", [1, 0], [8, 0])] }))).not.toContain("structure.groups.silhouette");
  });

  it("does not change with a move of the drawing or the order of its parts", async () => {
    await fc.assert(
      fc.property(fc.array(fc.tuple(fc.integer({ min: 0, max: 40 }), fc.integer({ min: 0, max: 40 }), fc.constantFrom("g", "h", "i")), { minLength: 3, maxLength: 9 }), fc.integer({ min: -100, max: 100 }), (list, d) => {
        const boxes = list.map(([x, y, g], i) => box(`b${i}`, x * 7, y * 5 + i, g));
        const edges = boxes.slice(1).map((b, i) => ({ id: `e${i}`, source: boxes[i]!.id, target: b.id }));
        const base = structureMeasures(drawingOf({ boxes, edges }));
        const moved = structureMeasures(drawingOf({ boxes: boxes.map((b) => ({ ...b, x: b.x + d, y: b.y - d })), edges: [...edges].reverse() }));
        for (const [id, v] of Object.entries(base)) expect(moved[id as keyof typeof moved], id).toBeCloseTo(v, 6);
      }),
      { seed: SEED, numRuns: 100 },
    );
  });
});

describe("highlightMeasures", () => {
  // Two lines of `a` cross one time and share 10 units. A line of the strangers crosses both of them.
  const drawing: Drawing = {
    boxes: [box("a", 0, 0), box("b", 40, 0), box("c", 20, -20), box("x", 30, -30), box("y", 30, 30)],
    edges: [line("ab", "a", "b", [1, 0], [40, 0]), line("ac", "a", "c", [1, 0], [11, 0], [11, 5], [20, 5], [20, -20]), line("xy", "x", "y", [30, -30], [30, 30])],
  };

  it("counts only the lines of the pressed node", () => {
    const a = nodeReadings(drawing)[0]!;
    expect([a.crossings, a.highlight.crossings]).toEqual([2, 1]);
    expect(a.shared).toBe(0);
    expect(a.highlight.shared).toBeCloseTo(10 / (39 + 5 + 9 + 25), 9);
    expect(highlightMeasures(drawing, "a")).toEqual({ "structure.node.crossings@highlight": 1, "structure.node.shared@highlight": a.highlight.shared });
    expect(highlightMeasures(drawing, "x")).toEqual({ "structure.node.crossings@highlight": 0, "structure.node.shared@highlight": 0 });
    expect(highlightMeasures(drawing, "nobody")).toEqual({});
  });

  it("gives P95 over the nodes without a node", () => {
    const m = highlightMeasures(drawing)["structure.node.crossings@highlight"]!;
    expect(m).toBeGreaterThan(0.5);
    expect(m).toBeLessThanOrEqual(1);
  });
});

describe("HIGHLIGHT_OBJECTIVE", () => {
  const registry = surveyEntries(JSON.parse(readFileSync(new URL("../../../docs/measure-survey.json", import.meta.url), "utf8")) as MeasureSurvey);

  it("prefers a drawing that is clear for one node, also when all of it has more crossings", () => {
    expect(objectiveProblems(HIGHLIGHT_OBJECTIVE, registry)).toEqual([]);
    const at = (all: number, pressed: number): Record<string, number> => ({ "pack.overflow": 0, "structure.node.crossings": all, "structure.node.crossings@highlight": pressed, "structure.node.shared": 0, "structure.node.shared@highlight": 0, "structure.node.angle": 0.5 });
    const list = [{ measures: at(1, 1) }, { measures: at(9, 0) }];
    expect(rankByObjective(list, HIGHLIGHT_OBJECTIVE, registry)[0]!.index).toBe(1);
    expect(rankByObjective(list, { ...CLARITY_OBJECTIVE, tiers: CLARITY_OBJECTIVE.tiers.slice(2) }, registry)[0]!.index).toBe(0);
  });
});

describe("CLARITY_OBJECTIVE", () => {
  const registry = [...surveyEntries(JSON.parse(readFileSync(new URL("../../../docs/measure-survey.json", import.meta.url), "utf8")) as MeasureSurvey)];

  it("reads only measures of the survey, and prefers a drawing that keeps the groups together", () => {
    expect(objectiveProblems(CLARITY_OBJECTIVE, registry)).toEqual([]);
    const at = (order: readonly [string, string][]): Record<string, number> => ({ "pack.overflow": 0, ...structureMeasures(drawingOf({ boxes: order.map(([id, g], i) => box(id, i * 10, 0, g)), edges: [{ id: "e", source: "a", target: "b" }, { id: "f", source: "c", target: "d" }] })) });
    const mixed = at([["a", "g"], ["c", "h"], ["b", "g"], ["d", "h"]]);
    const together = at([["a", "g"], ["b", "g"], ["c", "h"], ["d", "h"]]);
    expect(rankByObjective([{ measures: mixed }, { measures: together }], CLARITY_OBJECTIVE, registry)[0]!.index).toBe(1);
  });
});
