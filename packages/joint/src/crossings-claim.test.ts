import type { LayoutRecord } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import { analyze, reportMarkdown, type AnalysisInput } from "./analysis.ts";
import { crossingsReport, NO_SHARE_CONTROL, SHARE_CONTROLS, type ClaimInput } from "./crossings-claim.ts";
import { edgeKeyOfCell, jointInput, jointSpecs, SET_V2 } from "./corpus.ts";
import { OPEN_ROUTERS, PACK_ENTRIES, pairRuns, ROUTERS } from "./runner.ts";

/** The crossings, the crossings of pairs and the peak overlap of a router on input `i`. */
type Values = (i: number) => readonly [crossings: number, pairs: number, peak: number];

/**
 * The routers of the fake run. `tidy` really has few crossings. `heap` puts its routes on top of each other, so its few crossings are the trick of the controls.
 * `plain` has more crossings than the controls, and fewer crossings between pairs.
 */
const ROUTER_VALUES: Readonly<Record<string, Values>> = {
  "one-trunk": (i) => [5 + (i % 3), 90 + i, 40],
  perimeter: (i) => [6 + (i % 3), 95 + i, 45],
  straight: (i) => [30 + i, 30 + i, 1],
  tidy: (i) => [1 + (i % 2), 20 + i, 2],
  heap: (i) => [5 + (i % 3), 92 + i, 42],
  plain: (i) => [25 + i, 28 + i, 2],
};

const N = 40;
const inputs: ClaimInput[] = Array.from({ length: N }, (_, i) => ({ id: `in${i}`, cell: { edgeShape: i % 2 === 0 ? "bundled" : "random" } }));

function rec(pack: string, router: string, input: string, [crossings, pairs, peak]: ReturnType<Values>, extra: Partial<LayoutRecord> = {}, measures: Record<string, number> = {}): LayoutRecord {
  return {
    strategy: `${pack}+${router}`,
    options: { pack, router },
    input,
    measures: { "route.crossings": crossings, "route.crossings.estimated": 0, "route.crossings.pairs": pairs, "route.crossings.pairs.estimated": 0, "route.overlap.peak": peak, ...measures },
    hard: {},
    ...extra,
  } as unknown as LayoutRecord;
}

const run = (pack: string, only: readonly string[] = Object.keys(ROUTER_VALUES), count: number = N): LayoutRecord[] =>
  inputs.slice(0, count).flatMap((input, i) => only.map((router) => rec(pack, router, input.id, ROUTER_VALUES[router]!(i))));

describe("crossingsReport", () => {
  const report = crossingsReport(run("rows"), inputs)!;
  const row = (router: string, scope = "all") => report.scopes.find((s) => s.edgeKey === scope)!.rows.find((r) => r.router === router)!;

  it("lets a win count alone only for a router that beats both controls on the crossings", () => {
    expect(row("tidy")).toMatchObject({ alone: true, likeControl: false, inputs: N, peak: 2 });
    expect(row("heap").alone).toBe(false);
    expect(row("plain").alone).toBe(false);
  });

  it("tells a router with the trick of the controls from a router with more crossings and less overlap", () => {
    // The two have no win on the crossings. `heap` reads like a control, and `plain` beats the controls on the partners.
    expect(row("heap").likeControl).toBe(true);
    expect(row("plain").likeControl).toBe(false);
    expect(row("heap").crossings).toBeLessThan(row("plain").crossings);
    expect(row("heap").pairs).toBeGreaterThan(row("plain").pairs);
  });

  it("reads the inputs apart by edge key, and the controls apart from the routers", () => {
    expect(report.scopes.map((s) => [s.edgeKey, s.inputs])).toEqual([["all", N], ["cluster", N / 2], ["random", N / 2]]);
    for (const s of report.scopes) {
      expect(s.rows.map((r) => r.router)).toEqual(["tidy", "heap", "plain"]);
      expect(s.controls.map((c) => c.router)).toEqual([...SHARE_CONTROLS]);
    }
  });

  it("does not read a sample, a skipped record or a record with no value", () => {
    const records = run("rows").map((r, i) => {
      if (r.options["router"] !== "tidy") return r;
      const kind = Math.floor(i / Object.keys(ROUTER_VALUES).length) % 4;
      if (kind === 0) return { ...r, measures: { ...r.measures, "route.crossings.estimated": 1 } };
      if (kind === 1) return { ...r, measures: {}, skipped: "over budget" };
      if (kind === 2) return { ...r, measures: { ...r.measures, "route.crossings": Number.NaN } };
      return r;
    });
    expect(crossingsReport(records, inputs)!.scopes[0]!.rows.find((r) => r.router === "tidy")!.inputs).toBe(N / 4);
    const none = records.map((r) => (r.options["router"] === "tidy" ? { ...r, measures: {}, skipped: "over budget" } : r));
    expect(crossingsReport(none, inputs)!.scopes[0]!.rows.map((r) => r.router)).toEqual(["heap", "plain"]);
  });

  it("uses one pack entry, the one with the most inputs of both controls, and no lane pair", () => {
    const lane = run("rows", ["tidy"]).map((r) => ({ ...r, strategy: "rows+tidy~lanes" }));
    const mixed = [...run("few", undefined, 10), ...run("no-controls", ["tidy", "plain"]), ...run("rows"), ...lane];
    expect(crossingsReport(mixed, inputs)).toEqual(report);
  });

  it("gives no report for a run with no entry that has both controls", () => {
    expect(crossingsReport(run("rows", ["tidy", "one-trunk"]), inputs)).toBeUndefined();
    expect(crossingsReport([], inputs)).toBeUndefined();
  });

  it("gives the key of the edges from the cell, else from the shape", () => {
    expect(edgeKeyOfCell({ edgeKey: "none", edgeShape: "bundled" })).toBe("none");
    expect(edgeKeyOfCell({ edgeShape: "bundled" })).toBe("cluster");
    expect(edgeKeyOfCell({ edgeShape: "tree" })).toBe("random");
  });
});

describe("the controls of the crossings", () => {
  it("are routers of the bench, and give each measure of the check on a real input", () => {
    for (const name of SHARE_CONTROLS) expect(OPEN_ROUTERS).toContain(name);
    expect(ROUTERS).toContain(NO_SHARE_CONTROL);
    const spec = jointSpecs(SET_V2).find((s) => s.generator === "dashboard")!;
    const { input, entry } = jointInput(spec, 1, SET_V2);
    const records = [...pairRuns(input, entry.cell, { corpus: SET_V2, packs: PACK_ENTRIES.filter((p) => p.id === "rows"), routers: [...SHARE_CONTROLS, NO_SHARE_CONTROL, "corners"], repeat: 1 })].map((r) => r.record);
    const read = crossingsReport(records, [{ id: input.id, cell: entry.cell }])!;
    expect(read.scopes[0]!.rows.map((r) => [r.router, r.inputs])).toEqual([["corners", 1]]);
    expect(read.scopes[0]!.controls).toHaveLength(2);
    // One input is too few for a test, so no win counts alone.
    expect(read.scopes[0]!.rows[0]!.alone).toBe(false);
  });
});

describe("the report section of the crossings", () => {
  const facts: AnalysisInput[] = inputs.map((i, n) => ({ id: i.id, seed: 1 + (n % 3), spec: `s${Math.floor(n / 3)}`, kind: "grid", cell: { edgeShape: String(i.cell["edgeShape"]) } }));
  const records = run("rows").map((r) => ({ ...r, stage: "joint", outputHash: `${r.strategy}:${r.input}`, deterministic: true, ms: 1 }) as LayoutRecord);

  it("shows the partners beside each count, and which wins count alone", () => {
    const crossings = crossingsReport(records, inputs)!;
    const text = reportMarkdown(analyze(records, facts, { resamples: 20, crossings }));
    expect(text).toContain("### The crossings with their partners");
    expect(text).toMatch(/\| tidy \| 40 \| [\d.]+ \| [\d.]+ \| 2 \| yes \| no \|/);
    expect(text).toMatch(/\| heap \| 40 \| [\d.]+ \| [\d.]+ \| 42 \| no \| yes \|/);
    expect(text).toMatch(/\| one-trunk \| 40 \| .* \| control \| control \|/);
    expect(text).toContain("#### The edge key cluster (20 inputs)");
  });

  it("writes no section without the option", () => {
    expect(reportMarkdown(analyze(records, facts, { resamples: 20 }))).not.toContain("The crossings with their partners");
  });
});
