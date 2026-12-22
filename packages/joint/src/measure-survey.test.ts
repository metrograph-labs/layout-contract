import { readFileSync } from "node:fs";
import { checkSurvey, surveyEntries, surveyFindings, type MeasureSurvey } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import { measureSurvey, routeRow, surveyRow, surveyVersion } from "./measure-survey.ts";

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

  it("gives no range for a row of a version without ranges", () => {
    expect(routeRow(row)).toEqual({ id: "route.share", unit: "share", direction: "lower", family: "R1" });
  });
});
