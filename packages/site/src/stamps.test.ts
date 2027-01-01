import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { DataStamps } from "@mark1russell7/site-pages";
import { describe, expect, it } from "vitest";
import { type JointData, latestFull } from "./data.ts";
import { inFlightFaults, MINORS_NOT_KNOWN, NPM_NOT_READ, npmLine, readStamps, SAMPLE_LIMIT, stampFaults, startOfRun, withDataStamp } from "./stamps.ts";

const data = new URL("../data/", import.meta.url);
const stamps = readStamps(readFileSync(new URL("stamps.json", data), "utf8"));
const jointDir = new URL("joint/", data);
const joints = readdirSync(jointDir).map((name) => JSON.parse(readFileSync(new URL(name, jointDir), "utf8")) as JointData);

const stampOf = (id: string, engines: Readonly<Record<string, string>>): DataStamps => ({
  schema: "data-stamp/1",
  pages: [{ page: "index.html", runs: [{ id, url: `https://example.test/${id}`, date: "2026-10-28T18:14:08Z", engines }] }],
});

const run = { run: "7", date: "2026-10-28", versions: { packing: "0.2.16" } };

describe("the file data/stamps.json", () => {
  it("agrees with the newest full joint run, not with a short run", () => {
    expect(stampFaults(stamps, latestFull(joints)!)).toEqual([]);
  });

  it("stamps the compare page with the runs of the home page, because its tags read the newest run", () => {
    const of = (name: string) => stamps.pages.find((p) => p.page === name);
    expect(of("compare.html")?.runs).toEqual(of("index.html")?.runs);
    expect(of("compare.html")?.inFlight).toEqual(of("index.html")?.inFlight);
  });

  it("has the engines of the run in flight in the joint benchmark, so a raise of an engine waits for the data of the run", () => {
    const joint = createRequire(new URL("../../joint/package.json", import.meta.url));
    const versionOf = (name: string): string => (joint(`${name}/package.json`) as { version: string }).version;
    const installed = Object.fromEntries(["@mark1russell7/packing", "@mark1russell7/highways"].map((name) => [name, versionOf(name)]));
    expect(inFlightFaults(stamps, installed)).toEqual([]);
  });

  it("names only the newest full joint run in the runs of each page", () => {
    // The figures of the page come from the newest run. An older result shows its own date in the list of results, so its stamp does not say that it is current.
    for (const page of stamps.pages) expect(page.runs.map((r) => r.id), page.page).toEqual([latestFull(joints)!.run]);
  });
});

describe("stampFaults", () => {
  it("gives no fault for the same run and the same engines", () => {
    expect(stampFaults(stampOf("7", { "@mark1russell7/packing": "0.2.16" }), run)).toEqual([]);
  });

  it("gives a fault for each stamped page, not only for the home page", () => {
    const home = stampOf("7", { "@mark1russell7/packing": "0.2.16" });
    const old = stampOf("6", { "@mark1russell7/packing": "0.2.16" }).pages.map((p) => ({ ...p, page: "compare.html" }));
    expect(stampFaults({ ...home, pages: [...home.pages, ...old] }, run)).toEqual(["The stamp of compare.html does not name the run 7, the newest joint run."]);
  });

  it("gives a fault for a stamp of an older run", () => {
    expect(stampFaults(stampOf("6", { "@mark1russell7/packing": "0.2.16" }), run)).toEqual(["The stamp of index.html does not name the run 7, the newest joint run."]);
  });

  it("gives a fault for other engines than the data", () => {
    expect(stampFaults(stampOf("7", { "@mark1russell7/packing": "0.7.0" }), run)).toEqual(["The stamp of the run 7 gives packing 0.7.0, and its data gives 0.2.16."]);
  });

  it("gives a fault for an engine that the stamp does not name", () => {
    expect(stampFaults(stampOf("7", { "@mark1russell7/highways": "0.8.1" }), run)).toEqual(["The stamp of the run 7 gives packing undefined, and its data gives 0.2.16."]);
  });

  it("gives a fault for a stamp date after the date of the data", () => {
    const faults = stampFaults(stampOf("7", { "@mark1russell7/packing": "0.2.16" }), { ...run, date: "2026-10-27" });
    expect(faults).toEqual(["The stamp of the run 7 has the date 2026-10-28T18:14:08Z, after the date 2026-10-27 of its data."]);
  });

  it("gives a fault when the home page has no stamp", () => {
    expect(stampFaults({ schema: "data-stamp/1", pages: [] }, run)).toEqual(["The file data/stamps.json has no stamp for index.html."]);
  });
});

describe("inFlightFaults", () => {
  const engines = { "@mark1russell7/packing": "0.20.0", "@mark1russell7/highways": "0.20.0" };
  const inFlight = { id: "9", url: "https://example.test/9", date: "2026-12-06T14:02:26Z", engines };
  const page = stampOf("7", engines).pages[0]!;
  const flying: DataStamps = { schema: "data-stamp/1", pages: [{ ...page, inFlight }, { ...page, page: "compare.html", inFlight }] };

  it("gives no fault for the engines of the run, or with no run in flight", () => {
    expect(inFlightFaults(flying, engines)).toEqual([]);
    expect(inFlightFaults(stampOf("7", engines), { ...engines, "@mark1russell7/packing": "0.21.0" })).toEqual([]);
  });

  it("gives one fault for a changed engine, also when two pages name the run", () => {
    expect(inFlightFaults(flying, { ...engines, "@mark1russell7/packing": "0.20.1" })).toEqual([
      "The run 9 is in flight on @mark1russell7/packing 0.20.0, and the repository has 0.20.1. Change the engine after the data of the run lands, or put a new run in inFlight.",
    ]);
  });

  it("gives a fault for an engine that the run does not name", () => {
    const other = { ...flying, pages: [{ ...page, inFlight: { ...inFlight, engines: { "@mark1russell7/packing": "0.20.0" } } }] };
    expect(inFlightFaults(other, engines)).toHaveLength(1);
  });
});

describe("npmLine", () => {
  const packing = { engine: "packing", used: "0.7.0", latest: "0.8.0", behind: 1, minors: 1 };
  const highways = { engine: "highways", used: "0.14.0", latest: "0.14.0", behind: 0, minors: 0 };
  const read = { schema: "staleness-verdict/1", run: "7", engines: { packing: "0.8.0" }, at: "2026-12-20T10:00:00Z", outcome: "same", cases: 300, compared: 292, moved: 0, measuresOnly: 0, over: 8 } as const;

  it("gives the result of a staleness read of this run on the newest minor version, with the limit of the sample", () => {
    const same = npmLine({ engines: [packing] }, read, "7");
    expect(same).toContain(`On 2026-12-20, a staleness read ran a fixed sample of 300 pairs on packing 0.8.0. Each of the 292 compared pairs has the same result as this run. ${SAMPLE_LIMIT}`);
    expect(same).not.toContain(MINORS_NOT_KNOWN);
    expect(npmLine({ engines: [packing] }, { ...read, outcome: "changed", moved: 12, measuresOnly: 3 }, "7")).toContain(`12 of the 292 compared pairs have another result than this run, and 3 of them have the same boxes and routes. ${SAMPLE_LIMIT}`);
  });

  it("does not use a staleness read of another run, of an older minor version or with no verdict", () => {
    expect(npmLine({ engines: [packing] }, read, "8")).toBe(npmLine({ engines: [packing] }));
    expect(npmLine({ engines: [{ ...packing, latest: "0.9.0" }] }, read, "7")).toBe(npmLine({ engines: [{ ...packing, latest: "0.9.0" }] }));
    expect(npmLine({ engines: [{ ...packing, latest: "0.8.3" }] }, read, "7")).not.toContain(MINORS_NOT_KNOWN);
    expect(npmLine({ engines: [packing] }, { ...read, outcome: "no read" }, "7")).toContain(`It gave no verdict. ${MINORS_NOT_KNOWN}`);
    expect(npmLine({ engines: [highways] }, read, "7")).not.toContain("staleness read");
  });

  it("names the versions of the run and of npm, and the run that closes the gap", () => {
    expect(npmLine({ engines: [highways, packing] })).toBe(
      `<p class="data-stamp">The engines of this data: highways 0.14.0, npm 0.14.0. packing 0.7.0, npm 0.8.0, 1 release behind. A run on packing 0.8.0 closes the gap. packing is 1 minor version behind now. ${MINORS_NOT_KNOWN}</p>`,
    );
  });

  it("does not read 1 and 6 releases behind as the same", () => {
    expect(npmLine({ engines: [{ ...packing, behind: 6 }] })).toContain("6 releases behind");
  });

  it("tells in words that the build did not read npm", () => {
    expect(npmLine(undefined)).toBe('<p class="data-stamp">npm not read at this build, so the gap is unknown.</p>');
  });

  it("tells when each engine is current", () => {
    expect(npmLine({ engines: [highways] })).toContain("Each engine has the newest version on npm.");
  });

  it("tells that the page does not know the effect of the minor versions, only when an engine is behind", () => {
    expect(npmLine({ engines: [{ ...packing, minors: 2 }] })).toContain(`packing is 2 minor versions behind now. ${MINORS_NOT_KNOWN}`);
    expect(npmLine({ engines: [{ ...packing, minors: Number.POSITIVE_INFINITY }] })).toContain("packing is a major version behind now.");
    expect(npmLine({ engines: [{ ...packing, latest: "0.7.1", minors: 0 }] })).not.toContain(MINORS_NOT_KNOWN);
  });

  it("tells that the engines were current at the start of the run", () => {
    const start = { at: "2026-11-22T06:10:50Z", engines: [{ engine: "packing", used: "0.7.0", latest: "0.7.2" }], within: 1 };
    expect(npmLine({ engines: [packing], start })).toContain("At the start of the run on 2026-11-22, npm had packing 0.7.2: 1 of 1 engines were at most 1 minor version behind.");
    expect(npmLine({ engines: [packing] })).not.toContain("At the start of the run");
  });
});

describe("startOfRun", () => {
  it("gives the start of a stamped run, and undefined for another run", () => {
    expect(startOfRun(stampOf("7", {}), "7")).toBe("2026-10-28T18:14:08Z");
    expect(startOfRun(stampOf("7", {}), "8")).toBeUndefined();
  });

  it("finds the newest full joint run in the stamps of the site", () => {
    expect(startOfRun(stamps, latestFull(joints)!.run)).toMatch(/^\d{4}-\d\d-\d\dT/);
  });
});

describe("the age limit of each measured page", () => {
  it("states its arithmetic, and the parts add up to the limit", () => {
    for (const { page, limit } of stamps.pages) {
      const parts = [...(limit?.reason ?? "").matchAll(/(\d+) days/g)].map((m) => Number(m[1]));
      expect(parts.length, page).toBeGreaterThan(2);
      expect(parts.at(-1), page).toBe(limit?.days);
      expect(parts.slice(0, -1).reduce((a, b) => a + b, 0), page).toBe(limit?.days);
    }
  });
});

describe("withDataStamp", () => {
  const page = "<div><!-- data-stamp --></div>";
  const one = stampOf("7", { "@mark1russell7/packing": "0.2.16" });

  it("adds the line of npm when the build has a read of npm", () => {
    const html = withDataStamp(page, "/site/index.html", one, { engines: [{ engine: "packing", used: "0.2.16", latest: "0.8.0", behind: 2, minors: 6 }] });
    expect(html).toContain("The data comes from");
    expect(html).toContain("packing 0.2.16, npm 0.8.0, 2 releases behind");
  });

  it("keeps the stamp line and tells that the gap is unknown without a read of npm", () => {
    const html = withDataStamp(page, "/site/index.html", one);
    expect(html).toContain("The data comes from");
    expect(html).toContain(NPM_NOT_READ);
  });

  it("puts the line of the run at the mark", () => {
    const html = withDataStamp(page, "C:\\site\\index.html", one);
    expect(html).toContain('class="data-stamp"');
    expect(html).toContain("packing 0.2.16");
    expect(html).not.toContain("<!-- data-stamp -->");
  });

  it("leaves a page with no stamp and no mark", () => {
    expect(withDataStamp("<div></div>", "/site/compare.html", one)).toBe("<div></div>");
  });

  it("stops the build on a mark with no stamp", () => {
    expect(() => withDataStamp(page, "/site/compare.html", one)).toThrow("has no stamp for it");
  });

  it("stops the build on a stamp with no mark", () => {
    expect(() => withDataStamp("<div></div>", "/site/index.html", one)).toThrow("the page has no mark");
  });
});
