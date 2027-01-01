import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build, type Metafile } from "esbuild";
import { build as buildPackage } from "tsdown";
import { describe, expect, it } from "vitest";

// A page loads an entry in one of two ways. With a bundler, it gets the code that it uses. With no bundler (an import map, or a
// server that sends each file of a package), it gets each file that the entry imports, also through other packages.
// Before 0.14, one `mean` in the balance module gave each page of the root all 56 files of the statistics package.

const STATISTICS = "@mark1russell7/rigor-statistics";

/** What a page can get from an entry. */
interface EntryLimit {
  /** The other packages whose files a page loads with no bundler. */
  readonly packages: readonly string[];
  /** The largest size of a minified bundle with all the exports of the entry, in bytes after gzip. The value is the size of 2026-12-25 and approximately 8%. */
  readonly gzip: number;
  /** A package that an entry gets only through a module of another package. The key is the module, and the value is the package. The fix is in the repository of the module. */
  readonly through?: Readonly<Record<string, string>>;
}

/** The limit of each entry of `package.json`. A new entry needs a row. */
const ENTRIES: Readonly<Record<string, EntryLimit>> = {
  ".": {
    packages: ["@mark1russell7/optional", "@mark1russell7/predicates", "@mark1russell7/rigor-generators", "@mark1russell7/strategy-space"],
    gzip: 81_000,
    // The one entry of strategy-space has its race of configs, and the race takes tests from the statistics package.
    through: { "@mark1russell7/strategy-space/build/race.js": STATISTICS },
  },
  "./records": { packages: ["@mark1russell7/optional", "@mark1russell7/predicates"], gzip: 27_000 },
  "./text": { packages: ["@mark1russell7/typeset"], gzip: 16_200 },
  "./drawing-measures": { packages: ["@mark1russell7/optional", "@mark1russell7/predicates", "@mark1russell7/rigor-generators", STATISTICS], gzip: 6_500 },
  "./verdict": { packages: ["@mark1russell7/optional", "@mark1russell7/predicates", "@mark1russell7/rigor-generators", STATISTICS], gzip: 6_400 },
  "./preference": { packages: ["@mark1russell7/optional", "@mark1russell7/predicates", "@mark1russell7/rigor-generators", STATISTICS], gzip: 8_200 },
  "./structure": { packages: ["@mark1russell7/optional", "@mark1russell7/predicates"], gzip: 6_300 },
  "./grid-walk": { packages: ["@mark1russell7/algebra", "@mark1russell7/collections", "@mark1russell7/optional", "@mark1russell7/rigor-generators", STATISTICS], gzip: 3_200 },
};

/** The entries that a page can load. They have no statistics. The other entries name the statistics package in their row. */
const PAGE_ENTRIES = [".", "./records", "./text"];

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { exports: Record<string, string> };
const sources = Object.entries(pkg.exports).filter(([name]) => name !== "./package.json");
const sourceOf = (entry: string): string => fileURLToPath(new URL(`../${pkg.exports[entry]!}`, import.meta.url));

/** This function gives the module of a package from a path of the bundler: `@scope/name/build/x.js`. A path outside `node_modules` gives `undefined`. */
const moduleOf = (path: string): string | undefined => /.*node_modules\/((?:@[^/]+\/)?[^/]+\/.+)$/.exec(path)?.[1];

/** This function gives the package of a module: `@scope/name/build/x.js` gives `@scope/name`. */
const packageOf = (module: string): string => module.split("/").slice(0, module.startsWith("@") ? 2 : 1).join("/");

/** This function gives the graph of all the static imports of a module text, also of the imports that a bundler can remove. */
async function graphOf(contents: string): Promise<Metafile["inputs"]> {
  const out = await build({ stdin: { contents, resolveDir: fileURLToPath(new URL("..", import.meta.url)), loader: "ts" }, bundle: true, treeShaking: false, ignoreAnnotations: true, format: "esm", platform: "neutral", mainFields: ["module", "main"], write: false, metafile: true, logLevel: "silent" });
  return out.metafile.inputs;
}

/** This function gives the packages that a page loads with no bundler, and the routes of `through` that the walk found and did not follow. */
function loadedPackages(graph: Metafile["inputs"], through: Readonly<Record<string, string>> = {}): { readonly packages: string[]; readonly routes: string[] } {
  const packages = new Set<string>();
  const routes = new Set<string>();
  const seen = new Set<string>(["<stdin>"]);
  const todo = ["<stdin>"];
  while (todo.length > 0) {
    const from = todo.pop()!;
    const fromModule = moduleOf(from);
    if (fromModule !== undefined) packages.add(packageOf(fromModule));
    for (const { path } of graph[from]?.imports ?? []) {
      const module = moduleOf(path);
      if (fromModule !== undefined && module !== undefined && through[fromModule] === packageOf(module)) {
        routes.add(fromModule);
        continue;
      }
      if (seen.has(path)) continue;
      seen.add(path);
      todo.push(path);
    }
  }
  return { packages: [...packages].sort(), routes: [...routes].sort() };
}

/** This function gives the minified bundle of all the exports of an entry, and the packages with code in it. */
async function bundleOf(entry: string): Promise<{ readonly gzip: number; readonly packages: string[] }> {
  const out = await build({ entryPoints: [sourceOf(entry)], bundle: true, minify: true, format: "esm", platform: "neutral", mainFields: ["module", "main"], write: false, metafile: true, logLevel: "silent" });
  const inputs = Object.values(out.metafile.outputs)[0]!.inputs;
  const modules = Object.entries(inputs).flatMap(([path, i]) => (i.bytesInOutput > 0 ? [moduleOf(path)] : []));
  return { gzip: gzipSync(out.outputFiles[0]!.contents).length, packages: [...new Set(modules.flatMap((m) => (m === undefined ? [] : [packageOf(m)])))].sort() };
}

describe("the entries of the package", () => {
  it("have a limit each", () => {
    expect(Object.keys(ENTRIES).sort()).toEqual(sources.map(([name]) => name).sort());
    for (const entry of PAGE_ENTRIES) expect(ENTRIES[entry]!.packages, entry).not.toContain(STATISTICS);
  });

  it.each(Object.keys(ENTRIES))("%s loads only the packages of its row with no bundler", { timeout: 30_000 }, async (entry) => {
    const { packages, through } = ENTRIES[entry]!;
    const loaded = loadedPackages(await graphOf(`export * from ${JSON.stringify(sourceOf(entry))};`), through);
    expect(loaded.packages).toEqual([...packages].sort());
    // A route that is gone must leave the row, so the limit stays as low as it can be.
    expect(loaded.routes).toEqual(Object.keys(through ?? {}).sort());
  });

  it.each(PAGE_ENTRIES)("%s has no code of the statistics package in its bundle", { timeout: 30_000 }, async (entry) => {
    expect((await bundleOf(entry)).packages).not.toContain(STATISTICS);
  });

  it.each(Object.keys(ENTRIES))("%s stays below its size", { timeout: 30_000 }, async (entry) => {
    const { gzip } = await bundleOf(entry);
    expect(gzip).toBeLessThanOrEqual(ENTRIES[entry]!.gzip);
    // A limit far above the size does not see a new package. Lower it when the entry gets smaller.
    expect(gzip).toBeGreaterThan(ENTRIES[entry]!.gzip * 0.8);
  });

  it("finds the statistics package behind one import", { timeout: 30_000 }, async () => {
    const one = `export * from ${JSON.stringify(sourceOf("./records"))}; export { mean } from "${STATISTICS}";`;
    expect(loadedPackages(await graphOf(one)).packages).toContain(STATISTICS);
  });

  // The builder puts a shared module in a chunk. A chunk of a page entry must not hold a module that imports the statistics package.
  it("keep the statistics package out of the chunks of the page entries in the npm build", { timeout: 60_000 }, async () => {
    const { bundles } = await buildPackage({ config: false, cwd: fileURLToPath(new URL("..", import.meta.url)), entry: Object.fromEntries(sources.map(([name, file]) => [name === "." ? "index" : name.slice(2), file])), format: "esm", platform: "neutral", dts: false, write: false, clean: false, publint: false, attw: false, logLevel: "silent" });
    const chunks = new Map(bundles.flatMap((b) => b.chunks).flatMap((c) => (c.type === "chunk" ? [[c.fileName, c] as const] : [])));
    const importsOf = (start: string): Set<string> => {
      const seen = new Set<string>();
      const todo = [start];
      while (todo.length > 0) {
        for (const next of chunks.get(todo.pop()!)?.imports ?? []) {
          if (seen.has(next)) continue;
          seen.add(next);
          todo.push(next);
        }
      }
      return seen;
    };
    expect(importsOf("verdict.js")).toContain(STATISTICS);
    for (const file of ["index.js", "records.js", "text.js"]) {
      expect(chunks.has(file), file).toBe(true);
      expect(importsOf(file), file).not.toContain(STATISTICS);
    }
  });
});
