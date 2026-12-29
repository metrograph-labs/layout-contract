// The refresh of the stored measure vectors: the choice of the run, the check of its file, and the script with a false `gh`.
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { VectorFile } from "@layout-contract/joint/browser";
import type { MeasureSurvey } from "@mark1russell7/layout-contract";
import { afterEach, describe, expect, it } from "vitest";
import survey from "../../../docs/measure-survey.json" with { type: "json" };
import { objectiveSurvey, registryOf } from "./objectives.ts";
import { newerVectorRuns, vectorCheck, vectorCount } from "./vector-data.ts";
import type { WeeklyRun } from "./weekly-data.ts";

const NAME = "joint-v2.json";
const site = fileURLToPath(new URL("../", import.meta.url));
const shown = JSON.parse(readFileSync(join(site, "data", "vectors", NAME), "utf8")) as VectorFile;
const registry = registryOf(objectiveSurvey(survey as unknown as MeasureSurvey));

/** This function gives a day some days after the day of the shown file. */
const after = (days: number): string => new Date(Date.parse(shown.date) + days * 86_400_000).toISOString();
const run = (databaseId: number, createdAt: string): WeeklyRun => ({ databaseId, createdAt, headSha: "a".repeat(40), url: `https://example.test/${databaseId}` });

/** This function keeps the pairs and the inputs whose places pass, and it can change the ids. */
function cut(file: VectorFile, pair: (c: number) => boolean, input: (i: number) => boolean = () => true): VectorFile {
  const table = <T>(rows: readonly (readonly T[])[]): T[][] => rows.filter((_, c) => pair(c)).map((row) => row.filter((_x, i) => input(i)));
  return { ...file, configs: file.configs.filter((_, c) => pair(c)), inputs: file.inputs.filter((_, i) => input(i)), hard: table(file.hard), values: file.values.map(table) };
}

/** The shown file with one more pair: a copy of the first pair. */
const larger: VectorFile = {
  ...shown,
  date: after(2).slice(0, 10),
  configs: [...shown.configs, "extra+corners"],
  hard: [...shown.hard, shown.hard[0]!],
  values: shown.values.map((table) => [...table, table[0]!]),
};

describe("newerVectorRuns", () => {
  it("gives the runs of a later day than the file, the newest first", () => {
    const runs = [run(1, after(-1)), run(2, after(0.5)), run(3, after(1)), run(4, after(3))];
    expect(newerVectorRuns(runs, shown).map((r) => r.databaseId)).toEqual([4, 3]);
  });
});

describe("vectorCheck", () => {
  it("takes a file with more pairs, and gives the count of the page", () => {
    const check = vectorCheck(shown, larger, registry);
    expect(check).toMatchObject({ file: larger });
    expect(check).toHaveProperty("count", expect.stringMatching(/^The prediction beats one pair for all inputs in \d+ of 10 named objectives\./));
  });

  it.each([
    ["is not a file of vectors", {}, "The schema is not measure-vectors/1."],
    ["is of another corpus", { ...larger, corpus: "joint-v3" }, "Its corpus is joint-v3, not joint-v2."],
    ["has fewer pairs", cut(shown, (c) => c > 0), `It does not have 1 of the ${shown.configs.length} pairs of the shown file, for example ${shown.configs[0]}.`],
    ["has fewer inputs", cut(shown, () => true, (i) => i > 1), `It does not have 2 of the ${shown.inputs.length} inputs of the shown file, for example ${shown.inputs[0]!.id}.`],
    ["has fewer measures", { ...shown, measures: shown.measures.slice(1), values: shown.values.slice(1) }, `It does not have 1 of the ${shown.measures.length} measures of the shown file, for example ${shown.measures[0]}.`],
  ])("refuses a file that %s", (_, value, fault) => {
    expect(vectorCheck(shown, value, registry)).toEqual({ faults: [fault] });
  });

  it("refuses a file that the page cannot answer from", () => {
    const fill = shown.measures.indexOf("joint.fill");
    const outside = { ...shown, values: shown.values.map((table, m) => (m === fill ? table.map((row) => row.map(() => 2)) : table)) };
    expect(vectorCheck(shown, outside, registry)).toHaveProperty("faults", [expect.stringMatching(/^The page cannot answer from it\. .*joint\.fill/)]);
    const empty = { ...shown, hard: shown.hard.map((row) => row.map((v, i) => (i === 0 ? null : v))) };
    expect(vectorCheck(shown, empty, registry)).toHaveProperty("faults", [expect.stringContaining("No pair has a layout for each input")]);
  });
});

// The false `gh` gives the list of the runs from a file, and the artifact of a run from the folder of its id. A missing file is a failed read.
const FALSE_GH = `#!/usr/bin/env node
const { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const args = process.argv.slice(2);
const home = process.env.FALSE_GH;
appendFileSync(join(home, "calls.txt"), args.join(" ") + "\\n");
const file = args[1] === "list" ? join(home, "list.json") : join(home, args[2], "${NAME}");
if (!existsSync(file)) { console.error("HTTP 403: Resource not accessible by integration"); process.exit(1); }
if (args[1] === "list") process.stdout.write(readFileSync(file));
else { const to = args[args.indexOf("-D") + 1]; mkdirSync(to, { recursive: true }); copyFileSync(file, join(to, "${NAME}")); }
`;

const made: string[] = [];
afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** This function makes a folder with the shown file, and a false GitHub with these runs and their files. */
function falseGitHub(runs: readonly { readonly run: WeeklyRun; readonly file?: unknown }[] | undefined): { readonly start: () => string; readonly now: () => VectorFile; readonly calls: () => string } {
  const root = mkdtempSync(join(tmpdir(), "vector-data-test-"));
  made.push(root);
  const [bin, data, home] = ["bin", "data", "home"].map((d) => join(root, d)) as [string, string, string];
  for (const d of [bin, data, home]) mkdirSync(d);
  copyFileSync(join(site, "data", "vectors", NAME), join(data, NAME));
  writeFileSync(join(bin, "package.json"), `{ "type": "commonjs" }`);
  writeFileSync(join(bin, "gh"), FALSE_GH);
  chmodSync(join(bin, "gh"), 0o755);
  if (runs !== undefined) writeFileSync(join(home, "list.json"), JSON.stringify(runs.map((r) => r.run)));
  for (const { run: r, file } of runs ?? []) {
    if (file === undefined) continue;
    mkdirSync(join(home, String(r.databaseId)));
    writeFileSync(join(home, String(r.databaseId), NAME), JSON.stringify(file));
  }
  const start = (): string => {
    const env = { ...process.env, PATH: `${bin}${delimiter}${dirname(process.execPath)}${delimiter}${process.env["PATH"] ?? ""}`, FALSE_GH: home, GITHUB_ACTIONS: "true" };
    const r = spawnSync(process.execPath, [join(site, "scripts", "vector-data.ts"), "--data", data], { encoding: "utf8", env });
    expect(r.status, r.stderr).toBe(0);
    return r.stdout;
  };
  return { start, now: () => JSON.parse(readFileSync(join(data, NAME), "utf8")) as VectorFile, calls: () => readFileSync(join(home, "calls.txt"), "utf8") };
}

describe.skipIf(process.platform === "win32")("the script vector-data.ts", () => {
  it("writes the file of the newest run with the count of the page, and does nothing at the second start", () => {
    const { start, now, calls } = falseGitHub([{ run: run(7, after(2)), file: larger }]);
    const out = start();
    expect(out).toContain(`the page has the vectors of run 7 of ${after(2)}: ${larger.configs.length} pairs on ${larger.inputs.length} inputs.`);
    expect(out).toContain(vectorCount(larger, registry));
    expect(now()).toEqual(larger);
    expect(calls()).toContain("--workflow vectors.yml --branch main --event workflow_dispatch --status success");
    expect(start()).toContain(`the page keeps the vectors of ${larger.date}`);
  });

  it("takes the run before a run whose file is poorer, with a warning", () => {
    const { start, now } = falseGitHub([
      { run: run(8, after(3)), file: cut(shown, (c) => c > 0) },
      { run: run(7, after(2)), file: larger },
    ]);
    expect(start()).toMatch(/^::warning::The run 8 gives the page no vectors\. It does not have 1 of the \d+ pairs/m);
    expect(now()).toEqual(larger);
  });

  it("warns when the file of the run is near its end on GitHub", () => {
    const old = JSON.stringify(shown).replace(shown.date, "2026-01-01");
    const { start } = falseGitHub([{ run: run(7, after(0)), file: larger }]);
    // The shown file has a day in the past, so the run is newer and also older than 60 days.
    writeFileSync(join(made.at(-1)!, "data", NAME), old);
    writeFileSync(join(made.at(-1)!, "home", "list.json"), JSON.stringify([run(7, "2026-02-01T00:00:00Z")]));
    expect(start()).toMatch(/^::warning::The run 7 of the vectors is more than 60 days old/m);
  });

  it.each([
    ["the list", undefined, /^::warning::The runs of the vectors are not known.*HTTP 403/m],
    ["the file of a run", [{ run: run(7, after(2)) }], /^::warning::The run 7 gives the page no vectors\..*HTTP 403/m],
  ])("keeps the shown file with a warning when it cannot read %s", (_, runs, message) => {
    const { start, now } = falseGitHub(runs);
    const out = start();
    expect(out).toMatch(message);
    expect(out).toContain(`the page keeps the vectors of ${shown.date}`);
    expect(now()).toEqual(shown);
  });
});

describe("the build of the site", () => {
  it("starts the refresh before the build of the pages", () => {
    const { build } = JSON.parse(readFileSync(join(site, "..", "..", ".github", "site.json"), "utf8")) as { readonly build: string };
    const steps = build.split(" && ");
    const at = steps.indexOf("node packages/site/scripts/vector-data.ts");
    expect(at).toBeGreaterThanOrEqual(0);
    expect(at).toBeLessThan(steps.findIndex((step) => step.endsWith("run build")));
  });
});
