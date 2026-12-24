import { readFileSync } from "node:fs";
import { checkRegistry, checkSurvey, NOISE_KINDS, surveyEntries, surveyFindings, type MeasureSurvey } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import { measureFacts } from "./measure-facts.ts";
import { entryRow, measureSurvey, routeRow, surveyRow, surveyVersion, withFacts } from "./measure-survey.ts";

/**
 * The twins that wait for a release of an engine, each with its reason. A twin that a release cures must leave this list.
 * highways 0.20.0 divides the stability lengths by the unit of the board. The version 0.22.0 divides them by the width W.
 */
const OPEN_TWINS: readonly string[] = ["stability.mean (unit)"];

const file = JSON.parse(readFileSync(new URL("../../../docs/measure-survey.json", import.meta.url), "utf8")) as MeasureSurvey;

describe("docs/measure-survey.json", () => {
  it("is the survey of the installed packages. After an engine update, node scripts/measure-survey.ts <date> writes it again", () => {
    expect(checkSurvey(file)).toEqual([]);
    expect(file).toEqual(measureSurvey(file.date));
  });

  it("has the predictions of L65: 60 or more ids (R1), and a share of twin conflicts under 15 % (R2 does not hold)", () => {
    const f = surveyFindings(file);
    expect(f.ids).toBeGreaterThanOrEqual(60);
    expect(f.conflicts).toEqual([]);
    const twinIds = new Set(f.twins.flatMap((t) => t.values.map((v) => v.id)));
    expect(twinIds.size / f.ids).toBeLessThan(0.15);
  });
});

describe("the one registry of the three packages", () => {
  const entries = surveyEntries(file);

  it("accepts each measure of the contract, of packing and of highways", () => {
    expect(checkRegistry(entries)).toEqual([]);
    expect(entries.length).toBe(surveyFindings(file).ids);
  });

  it("has a noise and a cost for each measure. A new measure of an engine needs a row in measure-facts.ts", () => {
    expect(surveyFindings(file).noCost).toEqual([]);
    expect(file.sources.flatMap((s) => s.measures.filter((m) => m.noise === undefined).map((m) => m.id))).toEqual([]);
    for (const kind of NOISE_KINDS) expect(entries.some((e) => e.noise === kind)).toBe(true);
  });

  it("marks each time of the machine as timed, so an objective refuses it", () => {
    expect(entries.filter((e) => e.noise === "timed").map((e) => e.id).sort()).toEqual(["joint.ms", "pack.search.ms"]);
    expect(entries.filter((e) => e.unit === "milliseconds").every((e) => e.noise === "timed")).toBe(true);
  });

  it("has no twin with another unit or direction, other than the twins that wait for a release", () => {
    expect(surveyFindings(file).twins.map((t) => `${t.name} (${t.field})`)).toEqual(OPEN_TWINS);
  });

  it("keeps the unit text of the source next to the word of the registry", () => {
    const m = file.sources.flatMap((s) => s.measures).find((x) => x.id === "route.overlap.share")!;
    expect(m).toMatchObject({ unit: "share", min: 0, max: 1 });
    for (const x of file.sources.flatMap((s) => s.measures)) expect(x.declaredUnit).not.toBe(x.unit);
  });
});

describe("measureFacts", () => {
  it("gives the facts of an id before the facts of its family", () => {
    expect(measureFacts("@mark1russell7/highways", "route.crossings", "R1")!.noise).toBe("sampled");
    expect(measureFacts("@mark1russell7/highways", "route.ink", "R1")!.noise).toBe("exact");
  });

  it("gives no facts for a family or a package without a row, and the row stays without them", () => {
    expect(measureFacts("@mark1russell7/highways", "route.new", "Q9")).toBeUndefined();
    expect(measureFacts("other", "route.crossings", "R1")).toBeUndefined();
    const row = { id: "route.new", unit: "count", direction: "lower", family: "Q9" } as const;
    expect(withFacts("@mark1russell7/highways", row)).toBe(row);
  });
});

describe("entryRow", () => {
  const spec = { id: "a.b", unit: "count", direction: "lower", min: 0, max: Infinity, source: "a", noise: "exact" } as const;

  it("keeps a scale and a reason of its own, and leaves out the default rule", () => {
    const scale = { kind: "scale", half: 1, reason: "One has the loss 0.5." } as const;
    expect(entryRow({ ...spec, normalize: scale }).normalize).toEqual(scale);
    expect(entryRow({ ...spec, min: 0, max: 1, normalize: { kind: "range" } })).not.toHaveProperty("normalize");
  });
});

describe("surveyVersion", () => {
  it("records a package of the same workspace as workspace, so a Version PR does not make the file stale", () => {
    expect(surveyVersion("workspace:*", "0.12.1")).toBe("workspace");
    expect(surveyVersion("workspace:*", "0.13.0")).toBe("workspace");
  });

  it("records the installed version of a package from npm", () => {
    expect(surveyVersion("^0.20.0", "0.20.0")).toBe("0.20.0");
    expect(surveyVersion(undefined, "1.0.0")).toBe("1.0.0");
  });
});

describe("surveyRow", () => {
  it("writes an open upper limit as null", () => {
    expect(surveyRow({ id: "a.b", unit: "count", direction: "lower", min: 0, max: Infinity })).toEqual({ id: "a.b", unit: "count", direction: "lower", min: 0, max: null });
  });
});

describe("routeRow", () => {
  const row = { id: "R1", name: "route.share", unit: "share", better: "lower" } as const;
  const entryOf = (m: ReturnType<typeof routeRow>) => surveyEntries({ schema: "measure-survey/1", date: "2026-12-22", sources: [{ package: "highways", version: "1.0.0", measures: [m] }] })[0]!;

  it("keeps the range of a row, so an objective can normalize the measure", () => {
    const m = routeRow({ ...row, min: 0, max: 1 });
    expect(m).toEqual({ id: "route.share", unit: "share", direction: "lower", family: "R1", min: 0, max: 1 });
    expect(entryOf(m).normalize).toEqual({ kind: "range" });
  });

  it("writes an open limit in the form of JSON, and the entry gets the limit back", () => {
    const m = routeRow({ ...row, unit: "no unit", min: -Infinity, max: Infinity });
    expect(m).toEqual({ id: "route.share", unit: "no unit", direction: "lower", family: "R1", max: null });
    expect(entryOf(JSON.parse(JSON.stringify(m)) as typeof m)).toMatchObject({ min: -Infinity, max: Infinity, normalize: { kind: "none" } });
  });

  it("reads the range from a unit text that names it, and the range of the row wins", () => {
    expect(routeRow({ ...row, unit: "-1 to 1" })).toMatchObject({ unit: "no unit", declaredUnit: "-1 to 1", min: -1, max: 1 });
    expect(routeRow({ ...row, unit: "0 or 1", min: 0, max: 1 })).toMatchObject({ unit: "share", declaredUnit: "0 or 1", min: 0, max: 1 });
    expect(routeRow({ ...row, unit: "units of the board" })).toMatchObject({ unit: "units of the board" });
  });

  it("gives no range for a row of a version without ranges", () => {
    expect(routeRow(row)).toEqual({ id: "route.share", unit: "share", direction: "lower", family: "R1" });
  });
});
