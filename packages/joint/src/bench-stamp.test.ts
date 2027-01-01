import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { BENCH_ENGINE_PACKAGES, benchStamp, benchStampLine } from "./bench-stamp.ts";

const FACTS = { corpus: "joint-v2", space: "bench-3" };

/** The lock file of the small checkout. `collections` is a package that the engine `packing` pulls in. */
const lockText = (packing: string, collections: string): string => `lockfileVersion: '9.0'

importers:

  packages/joint:
    dependencies:
      '@mark1russell7/highways':
        specifier: ^0.20.0
        version: 0.20.0
      '@mark1russell7/packing':
        specifier: ^0.20.0
        version: ${packing}

packages:

  '@mark1russell7/collections@${collections}':
    resolution: {integrity: sha512-collections-${collections}}

  '@mark1russell7/highways@0.20.0':
    resolution: {integrity: sha512-highways}

  '@mark1russell7/packing@${packing}':
    resolution: {integrity: sha512-packing-${packing}}

snapshots:

  '@mark1russell7/collections@${collections}': {}

  '@mark1russell7/highways@0.20.0': {}

  '@mark1russell7/packing@${packing}':
    dependencies:
      '@mark1russell7/collections': ${collections}
`;

const CONTRACT = "packages/layout-contract/src/index.ts";
const MANIFEST = "packages/layout-contract/package.json";
const START: Readonly<Record<string, string>> = {
  "pnpm-lock.yaml": lockText("0.20.0", "0.12.4"),
  [MANIFEST]: '{ "name": "@mark1russell7/layout-contract", "version": "0.13.0", "type": "module", "main": "./src/index.ts" }',
  [CONTRACT]: "/** The area. */\nexport const area = (w: number, h: number): number => w * h;\n",
  "packages/joint/src/runner.ts": 'import { pack } from "@mark1russell7/packing";\nimport { area } from "@mark1russell7/layout-contract";\nexport const run = (): number => pack(area(2, 3));\n',
  "packages/joint/src/cover.ts": 'import { listStrategies } from "@mark1russell7/highways";\nexport const cover = (): number => listStrategies().length;\n',
};

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** This function makes a small checkout with the files of `START` and the changes. The contract is a workspace link, as in the repository. */
function checkout(changes: Readonly<Record<string, string>> = {}): string {
  const root = mkdtempSync(join(tmpdir(), "bench-stamp-"));
  roots.push(root);
  for (const [file, text] of Object.entries({ ...START, ...changes })) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  const scope = join(root, "packages/joint/node_modules/@mark1russell7");
  mkdirSync(scope, { recursive: true });
  symlinkSync(join(root, "packages/layout-contract"), join(scope, "layout-contract"));
  return root;
}
const stampOf = async (changes?: Readonly<Record<string, string>>): Promise<string> => (await benchStamp(checkout(changes), FACTS)).stamp;

describe("the stamp of a run of the bench", () => {
  it("keeps the stamp for a release of the contract that changes only its version", async () => {
    expect(await stampOf({ [MANIFEST]: START[MANIFEST]!.replace("0.13.0", "0.14.0") })).toBe(await stampOf());
  });

  it("keeps the stamp for a new comment, a new type and a new export that the runner does not reach", async () => {
    const text = `${START[CONTRACT]!.replace("The area.", "The area of a box.")}export interface Box { readonly w: number }\nexport const other = 1;\n`;
    expect(await stampOf({ [CONTRACT]: text })).toBe(await stampOf());
  });

  it("gives a new stamp for a change of the reached code of the runner, the cover or the contract", async () => {
    const start = await stampOf();
    for (const [file, from, to] of [
      [CONTRACT, "w * h", "w + h"],
      ["packages/joint/src/runner.ts", "area(2, 3)", "area(2, 4)"],
      ["packages/joint/src/cover.ts", ".length", ".length + 1"],
    ] as const)
      expect(await stampOf({ [file]: START[file]!.replace(from, to) }), file).not.toBe(start);
  });

  it("gives a new stamp for a new engine and for a new version of a package that an engine pulls in", async () => {
    const start = await stampOf();
    expect(await stampOf({ "pnpm-lock.yaml": lockText("0.20.1", "0.12.4") })).not.toBe(start);
    expect(await stampOf({ "pnpm-lock.yaml": lockText("0.20.0", "0.12.5") })).not.toBe(start);
  });

  it("gives a new stamp for another corpus, space or pair budget", async () => {
    const root = checkout();
    const stamps = await Promise.all([FACTS, { ...FACTS, corpus: "joint-v3" }, { ...FACTS, space: "bench-4" }, { ...FACTS, pairBudget: "5" }, { ...FACTS, pairBudget: "6" }].map(async (facts) => (await benchStamp(root, facts)).stamp));
    expect(new Set(stamps).size).toBe(5);
  });

  it("refuses a runner that reads a file, because the stamp cannot see the file", async () => {
    const text = 'import { readFileSync } from "node:fs";\nexport const run = (): string => readFileSync("table.json", "utf8");\n';
    await expect(benchStamp(checkout({ "packages/joint/src/runner.ts": text }), FACTS)).rejects.toThrow("readFileSync");
  });
});

describe("the stamp of this repository", () => {
  const root = fileURLToPath(new URL("../../../", import.meta.url));

  it("holds the code of the contract and of the measures, and the two engines", async () => {
    const result = await benchStamp(root, FACTS);
    expect(result.stamp).toMatch(/^[0-9a-f]{16}$/);
    const files = ["packages/joint/src/runner.ts", "packages/joint/src/cover.ts", "packages/joint/src/joint-measures.ts", "packages/joint/src/lanes.ts", "packages/joint/src/energy.ts", "packages/joint/src/optimizer.ts", "packages/joint/src/pick.ts", "packages/joint/src/skeleton.ts", "packages/layout-contract/src/record.ts"];
    for (const file of files) expect(result.code.inputs).toContain(file);
    // A file that no pair runs, and a test, do not move the stamp.
    for (const file of ["packages/joint/src/promote.ts", "packages/layout-contract/src/contract.test.ts"]) expect(result.code.inputs).not.toContain(file);
    expect(result.code.engines.map((e) => e.name)).toEqual([...BENCH_ENGINE_PACKAGES]);
    expect(result.code.reads).toEqual([]);
    expect(benchStampLine(result)).toContain(`Stamp ${result.stamp}: code `);
  });

  it("is in the script of the bench with no version of the contract", () => {
    const script = readFileSync(join(root, "packages/joint/scripts/bench.ts"), "utf8");
    expect(script).not.toMatch(/contract: version\(/);
    expect(script).toMatch(/benchStamp\(fileURLToPath/);
  });
});
