import { leaveOneSeedOut, type LayoutRecord } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import { analyze, bootstrap, cellValues, hardOf, indexRecords, packOf, portfolioPick, rankPacks, reportMarkdown, routerOfPair, throughCounts, type AnalysisInput } from "./analysis.ts";

/** This function makes a fake record of one pair on one input. */
function rec(input: string, strategy: string, measures: Record<string, number>, options: { hard?: Record<string, number>; hash?: string; skipped?: string } = {}): LayoutRecord {
  return {
    schema: "layout-record/1",
    stage: "joint",
    step: "joint",
    strategy,
    options: {},
    corpus: "test",
    input,
    inputHash: "",
    set: "test",
    seed: 1,
    nodes: 3,
    edges: 2,
    measures: { "pack.overflow": 0, "pack.overflow.excessArea": 0, "pack.fill": 0.5, "route.mixed": 0, "route.cap.1.1": 0, "route.cap.1.25": 0, "route.cap.1.5": 0, ...measures },
    hard: { "pack.no-overlap": 0, "route.violations": 0, ...options.hard },
    deterministic: options.skipped === undefined ? true : null,
    ms: 1,
    ...(options.skipped === undefined ? { outputHash: options.hash ?? `${strategy}:${input}` } : { skipped: options.skipped }),
  };
}

/** Two specs with 3 seeds each. */
const inputs: AnalysisInput[] = ["p", "q"].flatMap((spec) =>
  [1, 2, 3].map((seed) => ({ id: `${spec}/s${seed}`, seed, spec, kind: spec === "p" ? "grid" : "ui", cell: { containerSize: spec === "p" ? "fixed" : "freeArea", count: spec === "p" ? "10" : "100" } })),
);

/**
 * The pair `a+r` is best on the spec `p`, and `b+r` is best on the spec `q`. The pair `c+r` gives the same output as `a+r`.
 * On the spec `p`, `a+r` breaks the cap 1.1, so the cell of the cap 1.1 picks `b+r` there.
 */
function records(): LayoutRecord[] {
  const out: LayoutRecord[] = [];
  for (const i of inputs) {
    const p = i.spec === "p";
    out.push(rec(i.id, "a+r", { "joint.fill": p ? 0.8 : 0.6, "route.cap.1.1": p ? 1 : 0 }, { hash: `A:${i.id}` }));
    out.push(rec(i.id, "b+r", { "joint.fill": p ? 0.6 : 0.9 }));
    out.push(rec(i.id, "c+r", { "joint.fill": p ? 0.8 : 0.6, "route.cap.1.1": p ? 1 : 0 }, { hash: `A:${i.id}` }));
  }
  return out;
}

describe("analyze", () => {
  const report = analyze(records(), inputs, { resamples: 200 });

  it("counts the pairs and the output groups", () => {
    expect(report.pairs).toBe(3);
    expect(report.groups).toBe(2);
    expect(report.cells).toHaveLength(6);
  });

  it("finds the best single pair and the oracle", () => {
    const cell = report.cells.find((c) => c.rule === "all" && c.cap === 1.25)!;
    expect(cell.best.pair).toBe("b+r");
    expect(cell.best.score).toBeCloseTo(0.75, 9);
    expect(cell.oracle.score).toBeCloseTo(0.85, 9);
    expect(cell.oracle.gain.mean).toBeCloseTo(0.1, 9);
    expect(cell.oracle.wins).toBe(3);
    expect(cell.oracle.byCount["10"]!.mean).toBeCloseTo(0.2, 9);
    expect(cell.oracle.byCount["100"]!.mean).toBeCloseTo(0, 9);
    expect(cell.oracle.byCount["100"]!.open).toBe(true);
  });

  it("counts a route above the cap as a hard break", () => {
    const tight = report.cells.find((c) => c.rule === "all" && c.cap === 1.1)!;
    expect(tight.oracle.score).toBeCloseTo(0.75, 9);
    expect(tight.oracle.gain.mean).toBeCloseTo(0, 9);
    expect(tight.oracle.gain.open).toBe(true);
  });

  it("builds greedy portfolios that reach the oracle with both groups", () => {
    const cell = report.cells.find((c) => c.rule === "all" && c.cap === 1.5)!;
    const k3 = cell.portfolios.find((p) => p.k === 3)!;
    expect(k3.folds).toHaveLength(3);
    for (const f of k3.folds) expect([...f.members].sort()).toEqual(["a+r", "b+r"]);
    expect(k3.share.mean).toBeCloseTo(1, 9);
  });

  it("splits the picks by overflow", () => {
    const cell = report.cells[0]!;
    expect(cell.split.oracle.clean.inputs).toBe(6);
    expect(cell.split.oracle.overflow.inputs).toBe(0);
  });

  it("lists the thin board kinds", () => {
    expect(report.thinKinds).toEqual([
      { kind: "grid", inputs: 3 },
      { kind: "ui", inputs: 3 },
    ]);
  });

  it("writes the report as Markdown", () => {
    const md = reportMarkdown(report);
    expect(md).toContain("### The cells");
    expect(md).toContain("b+r");
    expect(report.predictions.map((p) => p.id)).toEqual(["P1", "P2", "P2b", "P3", "P3b", "P4", "P5"]);
  });

  it("counts a pair that ended its process apart from a pair over the budget", () => {
    const over = (strategy: string, facts: object): LayoutRecord => ({ ...rec("p/s1", strategy, {}, { skipped: "over budget" }), options: { budget: { budget: "5", stage: "route", ...facts } } });
    const r = analyze([...records(), over("d+r", {}), over("e+r", { cause: "process ended" })], inputs, { resamples: 50 });
    expect(r.skipped).toEqual({ "over budget": 1, "process ended": 1 });
  });

  it("ignores skipped records in the picks", () => {
    const list = [...records(), rec("p/s1", "d+r", {}, { skipped: "error: no" })];
    const r = analyze(list, inputs, { resamples: 50 });
    expect(r.skipped).toEqual({ "error: no": 1 });
    expect(r.pairs).toBe(4);
  });

  it("refuses two records of one input and pair, in each order", () => {
    const later = rec("p/s1", "a+r", { "joint.fill": 0.4, "pack.overflow.excessArea": 0.3 });
    const message = "2 records or more of the pair a+r on the input p/s1";
    expect(() => analyze([...records(), later], inputs, { resamples: 1 })).toThrow(message);
    expect(() => analyze([later, ...records()], inputs, { resamples: 1 })).toThrow(RangeError);
    expect(() => indexRecords([later, later])).toThrow(message);
    // A skipped record holds no measures, so it does not count.
    expect(() => indexRecords([later, rec("p/s1", "a+r", {}, { skipped: "error: no" })])).not.toThrow();
  });
});

describe("the record count check and the subset headline", () => {
  it("counts the inputs from the records, and lists the missing inputs", () => {
    const list = records().filter((r) => r.input !== "q/s3");
    const r = analyze(list, inputs, { resamples: 50 });
    expect(r.count).toMatchObject({ manifest: 6, recorded: 5, missing: ["q/s3"], allowed: [], ok: false });
    const md = reportMarkdown(r);
    expect(md).toContain("Inputs: 5 with records, of 6 in the manifest.");
    expect(md).toContain("### The missing inputs");
    expect(md).toContain("| q/s3 | no |");
    expect(analyze(list, inputs, { resamples: 50, allowMissing: ["q/s3"] }).count.ok).toBe(true);
    expect(analyze(records(), inputs, { resamples: 50 }).count).toMatchObject({ recorded: 6, missing: [], ok: true });
  });

  it("fails on the missing pairs of an input, and names them and each shard with missing pairs", () => {
    const list = records().filter((r) => !(r.input === "q/s3" && r.strategy === "b+r"));
    const shardEnds = { shards: 2, open: [{ shard: 1, reason: "deadline", pairsDone: 7, pairsMissing: 1 }] } as const;
    const r = analyze(list, inputs, { resamples: 50, shardEnds });
    expect(r.count).toMatchObject({ recorded: 6, missing: [], holes: [{ input: "q/s3", pair: "b+r" }], ok: false });
    const md = reportMarkdown(r);
    expect(md).toContain("| q/s3 | 1 | b+r |");
    expect(md).toContain("| 1 | deadline | 7 | 1 |");
    expect(analyze(list, inputs, { resamples: 50, allowPartial: true }).count.ok).toBe(true);
    expect(reportMarkdown(analyze(records(), inputs, { resamples: 50 }))).not.toContain("missing pairs");
  });

  it("counts the check same twice over all records, also an excluded pack, and states it in the report", () => {
    const r = analyze(records(), inputs, { resamples: 50 });
    expect(r.sameTwice).toMatchObject({ twice: 18, differ: 0 });
    expect(reportMarkdown(r)).toContain("Same twice: 18 records, 0 differ,");
    // Flip: a record of an excluded pack with two different hashes still makes the check fail.
    const list = records().map((x) => (x.strategy === "c+r" && x.input === "q/s2" ? { ...x, deterministic: false } : x));
    const bad = analyze(list, inputs, { resamples: 50, excludePacks: ["c"] });
    expect(bad.sameTwice).toMatchObject({ twice: 17, differ: 1, differs: [{ strategy: "c+r", input: "q/s2" }] });
    expect(reportMarkdown(bad)).toContain("The check fails. The first pairs that differ: c+r on q/s2.");
  });

  it("gives the headline cell on the subset next to the full headline cell", () => {
    const r = analyze(records(), inputs, { resamples: 50, subset: ["p/s1", "p/s2", "p/s3", "x/s1"] });
    expect(r.subset).toMatchObject({ ids: 4, inputs: 3 });
    // On the spec p alone, the group of a+r is best.
    expect(r.subset!.cell!.best.pair).toBe("a+r");
    expect(r.subset!.cell!.oracle.gain.mean).toBeCloseTo(0, 9);
    const md = reportMarkdown(r);
    expect(md).toContain("### The headline cell on the subset (3 of 6 inputs)");
    expect(md).toContain("| all (6) | b+r |");
    expect(md).toContain("| subset (3) | a+r |");
    expect(analyze(records(), inputs, { resamples: 50 }).subset).toBeUndefined();
  });
});

describe("the pick of a portfolio", () => {
  // The excess of b+r ties with a+r, and the excess of c+r ties with b+r, but c+r is worse than a+r. A scan of pairs ends at c+r, off the floor.
  const drift = (input: string): LayoutRecord[] => [
    rec(input, "a+r", { "pack.overflow.excessArea": 0, "joint.fill": 0.5 }),
    rec(input, "b+r", { "pack.overflow.excessArea": 0.004, "joint.fill": 0.6 }),
    rec(input, "c+r", { "pack.overflow.excessArea": 0.008, "joint.fill": 0.7 }),
  ];
  const orders = [["a+r", "b+r", "c+r"], ["a+r", "c+r", "b+r"], ["b+r", "a+r", "c+r"], ["b+r", "c+r", "a+r"], ["c+r", "a+r", "b+r"], ["c+r", "b+r", "a+r"]];

  it("gives the same pick on the floor for each order of the members", () => {
    const cell = cellValues(indexRecords(drift("p/s1")), inputs.slice(0, 1), "all", 1.25);
    expect([...cell.floor.get("p/s1")!].sort()).toEqual(["a+r", "b+r"]);
    for (const members of orders) expect(portfolioPick(cell, "p/s1", members), members.join()).toBe("b+r");
  });

  it("gives no pick without a record, and leaves out a member without a record", () => {
    const cell = cellValues(indexRecords(drift("p/s1")), inputs.slice(0, 2), "all", 1.25);
    expect(portfolioPick(cell, "p/s2", ["a+r"])).toBeUndefined();
    expect(portfolioPick(cell, "p/s1", ["none+r", "a+r"])).toBe("a+r");
    expect(portfolioPick(cell, "p/s1", [])).toBeUndefined();
  });

  it("does not make a larger portfolio miss the floor of its smaller part", () => {
    const report = analyze(inputs.flatMap((i) => drift(i.id)), inputs, { resamples: 50, baseline: "a+r" });
    const cell = report.cells.find((c) => c.rule === "all" && c.cap === 1.25)!;
    for (const p of cell.baseline!.portfolios) expect(p).toMatchObject({ misses: 0, score: expect.closeTo(0.6, 9) });
  });
});

describe("the parts of the analysis", () => {
  it("adds the cap breaks and, under the rule collection, the mixed segments", () => {
    const r = rec("x", "a+r", { "route.cap.1.1": 2, "route.mixed": 3 }, { hard: { "pack.complete": 1, "route.violations": 4, "route.complete": 4 } });
    expect(hardOf(r, "all", 1.1)).toBe(7);
    expect(hardOf(r, "all", 1.25)).toBe(5);
    expect(hardOf(r, "collection", 1.1)).toBe(10);
  });

  it("ranks the pack entries by the excess area, then by the fill of the clean inputs", () => {
    const list: LayoutRecord[] = [];
    for (const i of ["x/s1", "x/s2"]) {
      list.push(rec(i, "p+r", { "pack.fill": 0.7 }));
      list.push(rec(i, "q+r", { "pack.fill": 0.8 }));
      list.push(rec(i, "s+r", { "pack.fill": 0.95, "pack.overflow": 1, "pack.overflow.excessArea": 0.2 }));
    }
    const ranking = rankPacks(indexRecords(list), ["x/s1", "x/s2"], "all");
    expect(ranking.order.map((s) => s.id)).toEqual(["q", "p", "s"]);
    expect(ranking.order[0]!.tied).toEqual(["p", "q"]);
    expect(ranking.order[0]!.cleanShare).toBe(1);
    expect(ranking.order[0]!.thin).toBe(false);
  });

  it("marks a scope thin when few inputs are clean", () => {
    const list: LayoutRecord[] = [];
    for (const [n, i] of ["x/s1", "x/s2", "x/s3", "x/s4"].entries()) {
      list.push(rec(i, "p+r", { "pack.overflow": n === 0 ? 0 : 1 }));
      list.push(rec(i, "q+r", { "pack.overflow": n === 0 ? 0 : 1 }));
    }
    const ranking = rankPacks(indexRecords(list), ["x/s1", "x/s2", "x/s3", "x/s4"], "all");
    expect(ranking.order[0]!.cleanShare).toBe(0.25);
    expect(ranking.order[0]!.thin).toBe(true);
  });

  it("gives a bootstrap interval of the mean and of a ratio", () => {
    const flat = bootstrap([1, 1, 1, 1].map((value, i) => ({ cluster: `c${i}`, value })), 100, 1);
    expect(flat).toEqual({ mean: 1, lo: 1, hi: 1, open: false, n: 4 });
    const spread = bootstrap([-1, 1, -1, 1].map((value, i) => ({ cluster: `c${i}`, value })), 200, 1);
    expect(spread.open).toBe(true);
    const ratio = bootstrap([{ cluster: "a", value: 1, weight: 2 }, { cluster: "b", value: 1, weight: 2 }], 100, 1);
    expect(ratio.mean).toBeCloseTo(0.5, 9);
  });

  it("gives the pack entry of a pair", () => {
    expect(packOf("maxrects-bl+corners")).toBe("maxrects-bl");
  });
});

describe("the stress cell and the breaks by spacing", () => {
  // The inputs of the spec q are stress inputs. Each pair breaks no-pass-through there.
  const marked: AnalysisInput[] = inputs.map((i) => ({ ...i, cell: { ...i.cell, spacing: i.spec === "q" ? "stress" : "gap" }, ...(i.spec === "q" ? { stress: true } : {}) }));
  const list = records().map((r) => {
    const stress = r.input.startsWith("q/");
    const hard = stress ? { ...r.hard, "route.no-pass-through": 3 } : r.hard;
    return { ...r, hard, measures: { ...r.measures, "joint.routes": 2 } };
  });
  const report = analyze(list, marked, { resamples: 100, predictions: "joint-v2" });

  it("keeps the stress inputs out of the headline, and reports them apart", () => {
    expect(report.inputs).toBe(3);
    expect(report.stress?.inputs).toBe(3);
    expect(report.stress?.cells).toHaveLength(6);
    expect(report.cells.find((c) => c.rule === "all" && c.cap === 1.25)!.best.pair).toBe("a+r");
  });

  it("counts the breaks of no-pass-through for each value of spacing and each router", () => {
    expect(throughCounts(list, marked)).toEqual([
      { spacing: "gap", router: "r", routed: 9, broken: 0, breaks: 0, causes: {} },
      { spacing: "stress", router: "r", routed: 9, broken: 9, breaks: 27, causes: { router: 9 } },
    ]);
    expect(report.through).toEqual(throughCounts(list, marked));
    expect(routerOfPair("maxrects-bl+corners")).toBe("corners");
  });

  it("gives the predictions of joint-v2 and writes the new tables", () => {
    expect(report.predictions.map((p) => p.id)).toEqual(["Q1", "Q2", "Q3", "Q4", "Q5", "Q6", "Q7"]);
    expect(report.predictions[0]!.held).toBe(true);
    const md = reportMarkdown(report);
    expect(md).toContain("### The breaks of no-pass-through by spacing");
    expect(md).toContain("### The stress cell (3 inputs)");
  });

  it("gives the predictions of joint-v1 by default", () => {
    expect(analyze(list, marked, { resamples: 50 }).predictions[0]!.id).toBe("P1");
  });
});

describe("the baseline", () => {
  /**
   * The baseline `base+r` has the fill 0.5 on each input. On `q/s1` it breaks the cap 1.25, so it misses the floor there and scores 0.
   * In the cell `all` 1.25: the baseline score is 2.5 / 6. The best pair `b+r` scores 0.6 on `p` and 0.9 on `q`.
   * The oracle scores 0.8 on `p` and 0.9 on `q`. The portfolio with k = 3 gets the oracle on each held-out seed.
   */
  const list = [...records(), ...inputs.map((i) => rec(i.id, "base+r", { "joint.fill": 0.5, "route.cap.1.25": i.id === "q/s1" ? 1 : 0 }))];
  const report = analyze(list, inputs, { resamples: 200, baseline: "base+r" });
  const cell = report.cells.find((c) => c.rule === "all" && c.cap === 1.25)!;

  it("gives the misses and the score of the baseline", () => {
    expect(cell.best.pair).toBe("b+r");
    expect(cell.baseline?.pair).toBe("base+r");
    expect(cell.baseline?.misses).toBe(1);
    expect(cell.baseline?.score).toBeCloseTo(2.5 / 6, 9);
  });

  it("gives the gains of the best pair, of the oracle and of the portfolios over the baseline", () => {
    // The best pair: 0.1 on each input of p, and 0.4, 0.4 and 0.9 on q.
    expect(cell.baseline?.best.mean).toBeCloseTo(2.0 / 6, 9);
    expect(cell.baseline?.best.open).toBe(false);
    // The oracle: 0.3 on each input of p, and 0.4, 0.4 and 0.9 on q.
    expect(cell.baseline?.oracle.mean).toBeCloseTo(2.6 / 6, 9);
    const k3 = cell.baseline!.portfolios.find((p) => p.k === 3)!;
    expect(k3.misses).toBe(0);
    expect(k3.score).toBeCloseTo(0.85, 9);
    expect(k3.gain.mean).toBeCloseTo(2.6 / 6, 9);
    expect(k3.gain.n).toBe(6);
  });

  it("writes the table of the baseline, and has no baseline without the option", () => {
    const md = reportMarkdown(report);
    expect(md).toContain("### The baseline base+r");
    expect(md).toContain("| all (6) | all | 1.25 | 1 | 0.417 | b+r | 0.333 [");
    const plain = analyze(list, inputs, { resamples: 50 });
    expect(plain.cells[0]!.baseline).toBeUndefined();
    expect(reportMarkdown(plain)).not.toContain("### The baseline");
  });

  it("refuses a baseline pair that the records do not have", () => {
    expect(() => analyze(list, inputs, { resamples: 50, baseline: "none+r" })).toThrow(RangeError);
  });
});

describe("the folds of a split file", () => {
  const folds = leaveOneSeedOut([1, 2, 3]);

  it("gives the report of the default folds with the folds of leave-one-seed-out", () => {
    expect(analyze(records(), inputs, { resamples: 200, folds })).toEqual(analyze(records(), inputs, { resamples: 200 }));
  });

  it("gives the report of the default folds on a slice of seed 1", () => {
    const slice = inputs.filter((i) => i.seed === 1);
    const ids = new Set(slice.map((i) => i.id));
    const list = records().filter((r) => ids.has(r.input));
    expect(analyze(list, slice, { resamples: 200, folds })).toEqual(analyze(list, slice, { resamples: 200 }));
  });

  it("gives no portfolio for inputs of one seed, in place of the first groups of the list", () => {
    const slice = inputs.filter((i) => i.seed === 1);
    const list = records().filter((r) => slice.some((i) => i.id === r.input));
    for (const options of [{ folds }, {}]) {
      const report = analyze(list, slice, { resamples: 50, baseline: ["a+r"], ...options });
      for (const c of report.cells) {
        for (const p of c.portfolios) {
          expect(p.folds).toEqual([]);
          expect(p.share).toMatchObject({ mean: Number.NaN, n: 0, open: true });
        }
        for (const p of c.baselines![0]!.portfolios) expect(p.gain).toMatchObject({ mean: Number.NaN, n: 0 });
      }
      const verdict = (id: string): unknown => report.predictions.find((p) => p.id === id);
      expect(verdict("P3")).toMatchObject({ held: false, noRead: true });
      expect(verdict("P3b")).toMatchObject({ held: false, noRead: true });
      expect(verdict("P2")).not.toHaveProperty("noRead");
      expect(reportMarkdown(report)).toContain("| P3 | no read |");
    }
    const v2 = analyze(list, slice, { resamples: 50, folds, predictions: "joint-v2" });
    expect(v2.predictions.find((p) => p.id === "Q5")).toMatchObject({ held: false, noRead: true });
  });

  it("skips only the fold with no training input, and reads the gain on the inputs of the other folds", () => {
    const one = { train: [1], heldOut: [2] };
    const report = analyze(records(), inputs, { resamples: 50, baseline: ["a+r"], folds: [{ train: [9], heldOut: [1] }, one] });
    expect(report).toEqual(analyze(records(), inputs, { resamples: 50, baseline: ["a+r"], folds: [one] }));
    for (const c of report.cells) for (const p of c.baselines![0]!.portfolios) expect(p.gain.n).toBe(2);
    expect(report.predictions.find((p) => p.id === "P3")).not.toHaveProperty("noRead");
  });

  it("uses the seeds of the folds, and lists the held-out seeds of a fold with more than one", () => {
    const report = analyze(records(), inputs, { resamples: 200, folds: [{ train: [1], heldOut: [2, 3] }] });
    const fold = report.cells[0]!.portfolios[0]!.folds;
    expect(fold).toHaveLength(1);
    expect(fold[0]!.test).toBe(2);
    expect(fold[0]!.heldOut).toEqual([2, 3]);
    expect(reportMarkdown(report)).toContain("| 2, 3 |");
  });
});
