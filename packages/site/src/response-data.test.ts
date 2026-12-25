// The tests of the data file of the response explorer: its check, its words, and its link in each page.
import { readFileSync } from "node:fs";
import { type JointManifest, jointResponseFile } from "@layout-contract/joint";
import { describe, expect, it } from "vitest";
import { checkResponse, checkResponseFile, explorerShown, firstView, newestResponse, REPORT_SCHEMA, RESPONSE_LINK_MARK, RESPONSE_MAX_LENGTH, type ResponseFile, responseFile, sampleText, withResponseLink } from "./response-data.ts";
import { report } from "../test/response-report.ts";

const pages = import.meta.glob<string>("../*.html", { eager: true, query: "?raw", import: "default" });
const files = import.meta.glob<string>("../data/response/*.json", { eager: true, query: "?raw", import: "default" });

const facts = { run: "12", date: "2026-12-06", versions: { highways: "1.0.0", packing: "2.0.0" } };

describe("the data file of the explorer", () => {
  it("comes from the response.json of a report, and it passes its check", () => {
    const file = responseFile(report(), facts);
    expect(checkResponse(file)).toEqual([]);
    expect(checkResponseFile("12.json", JSON.stringify(file))).toEqual([]);
  });

  it.each(Object.entries(files))("%s passes its check", (path, text) => {
    expect(checkResponseFile(path.replace(/^.*\//, ""), text)).toEqual([]);
  });

  it("fills the page and the measure explorer-live from the newest committed file", () => {
    const newest = newestResponse(Object.keys(files));
    expect(newest).toBeDefined();
    expect(explorerShown(JSON.parse(files[newest!]!) as ResponseFile)).toBe(true);
  });

  it("refuses a wrong name, a long file and a text that is not JSON", () => {
    const text = JSON.stringify(responseFile(report(), facts));
    expect(checkResponseFile("13.json", text).join()).toContain("file name");
    expect(checkResponseFile("12.json", "{").join()).toContain("not valid JSON");
    expect(checkResponseFile("12.json", " ".repeat(RESPONSE_MAX_LENGTH + 1)).join()).toContain("the limit");
  });

  it("refuses a report that gives a long file, so the refresh keeps the site without it", () => {
    expect(() => responseFile({ ...report(), corpus: "x".repeat(RESPONSE_MAX_LENGTH) }, facts)).toThrow(/the limit is 6000000/);
  });

  it("holds the full sample of a weekly run in half of the limit", () => {
    const manifest = JSON.parse(readFileSync(new URL("../../joint/corpus/joint-v2/corpus.json", import.meta.url), "utf8")) as JointManifest;
    const names = (kind: string): string[] => Array.from({ length: 6 }, (_, i) => `${kind}-with-a-long-name-${i}`);
    const first = [...new Map(manifest.inputs.map(({ id }) => [id.replace(/\/s\d+$/, ""), id] as const).reverse()).values()];
    const value = (at: number): number => ((at * 7919) % 104729) / 104729;
    const rows = first.flatMap((input, i) =>
      names("packer").flatMap((pack, p) =>
        names("router").map((router, r) => {
          const at = 36 * i + 6 * p + r + 1;
          const crossings = Math.round(1e6 * value(at));
          return { strategy: `${pack}+${router}`, input, options: { pack, router }, measures: { "joint.fill": value(at), "joint.spill": value(at + 1), "route.crossings": crossings, "route.crossings.pairs": crossings, "route.overlap.peak": 1 + (at % 90), "route.detour.mean": 1 + value(at + 2), "joint.ms": 900 * value(at + 3) } };
        }),
      ),
    );
    const file = jointResponseFile(rows, manifest);
    expect(file.sample).toMatchObject({ specs: 101, points: 3636 });
    expect(JSON.stringify(responseFile(JSON.parse(JSON.stringify(file)), facts)).length).toBeLessThan(RESPONSE_MAX_LENGTH / 2);
  }, 60_000);

  it("refuses a sample that does not agree with its record", () => {
    const file = responseFile(report(), facts);
    expect(checkResponse({ ...file, sample: { ...file.sample, points: 11 } }).join()).toContain("the record has 12");
    expect(checkResponse({ ...file, sample: { ...file.sample, of: 3 } }).join()).toContain("more points");
    expect(checkResponse({ ...file, sample: { seed: 1 } })).toHaveLength(5);
  });

  it("names each bad field and each fault of the record", () => {
    expect(checkResponse(3)).toEqual(["the file is not an object"]);
    const text = checkResponse({ schema: "x", run: "a", date: "today", corpus: "", versions: {}, sample: null, record: {} }).join("\n");
    for (const part of ["schema", "run", "date", "corpus", "versions", "sample", "record"]) expect(text).toContain(part);
  });

  it("refuses a report with another schema or a bad record", () => {
    expect(() => responseFile({ schema: "x" }, facts)).toThrow(REPORT_SCHEMA);
    expect(() => responseFile({ ...report(), record: {} }, facts)).toThrow(/not good/);
  });
});

describe("the words of the explorer", () => {
  it("state the sample, the run and the engines", () => {
    const file = responseFile(report(), facts);
    expect(sampleText(file)).toBe("This view shows a sample of 12 of the 480 records of the run 12 on c, from 2026-12-06. The sample has 2 packers, each with 1 router, on the first measured input of each of the 6 specs. These arms have the most records. The engines are highways 1.0.0 and packing 2.0.0.");
  });

  it("take the newest run by its number, not by its text", () => {
    expect(newestResponse(["../data/response/9.json", "../data/response/10.json"])).toBe("../data/response/10.json");
    expect(newestResponse([])).toBeUndefined();
  });
});

describe("the first view", () => {
  it("shows the fill over the packers, and holds the values of the first point with a fill", () => {
    const { record } = responseFile(report(1), facts) as unknown as { record: { points: { values: Record<string, string | number>; measures: Record<string, number | null> }[] } };
    expect(record.points[0]!.measures["joint.fill"]).toBeNull();
    const view = firstView(record)!;
    expect(view).toEqual({ measure: "joint.fill", x: "pack", hold: record.points[1]!.values });
    const shown = record.points.filter((p) => Object.entries(view.hold).every(([id, value]) => id === "pack" || p.values[id] === value));
    expect(shown.map((p) => p.values["pack"])).toEqual(["rows", "shelf"]);
  });

  it("is absent for a bad record", () => {
    expect(firstView({})).toBeUndefined();
  });
});

describe("the live explorer", () => {
  const file = responseFile(report(), facts);
  const record = file.record as { models: unknown[]; folds: { errors: Record<string, unknown> }[] };

  it("shows points, a fit and its held-out error for a run with a response.json", () => {
    expect(explorerShown(file)).toBe(true);
  });

  it("is not live before the first file, without a fit, or without a held-out error", () => {
    expect(explorerShown(undefined)).toBe(false);
    expect(explorerShown({ record: { ...record, models: [] } })).toBe(false);
    expect(explorerShown({ record: { ...record, folds: record.folds.map((f) => ({ ...f, errors: {} })) } })).toBe(false);
  });
});

describe("the link of the explorer", () => {
  it("is in the navigation of each page when a data file exists, and in no page before", () => {
    expect(Object.keys(pages).length).toBe(5);
    for (const [path, html] of Object.entries(pages)) {
      const page = path.replace(/^\.\.\//, "");
      const nav = html.slice(html.indexOf("<nav"), html.indexOf("</nav>"));
      expect(nav, page).toContain(RESPONSE_LINK_MARK);
      expect(withResponseLink(html, page, true), page).toContain('href="response.html"');
      expect(withResponseLink(html, page, false), page).not.toContain('href="response.html"');
    }
    expect(withResponseLink(RESPONSE_LINK_MARK, "/site/response.html", true)).toContain('aria-current="page"');
    expect(withResponseLink(RESPONSE_LINK_MARK, "/site/index.html", true)).not.toContain("aria-current");
  });

  it("refuses a page with no mark", () => {
    expect(() => withResponseLink("<nav></nav>", "x.html", true)).toThrow(/0 marks/);
  });
});
