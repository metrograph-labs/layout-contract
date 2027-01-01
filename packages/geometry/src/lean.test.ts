import { readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Plugin } from "esbuild";
import { describe, expect, it } from "vitest";

// A project installs this package for a few functions. So the package has one small dependency, and a bundle has only the imported code.

/**
 * This plugin resolves each source file itself, so the bundler does not read the field `sideEffects` of `package.json`.
 * A chunk of `build/` holds many modules, so that field cannot remove an unused module from it. Only the marks `@__PURE__` remove its code.
 */
const oneFile: Plugin = {
  name: "one-file",
  setup(b) {
    b.onResolve({ filter: /\.ts$/ }, (args) => ({ path: isAbsolute(args.path) ? args.path : resolve(args.resolveDir, args.path) }));
  },
};

/** This function gives the package of a file in `node_modules`. A source file of this package gives `undefined`. */
const packageOf = (file: string): string | undefined => /.*node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(file)?.[1];

/** This function gives the source files and the other packages that a page loads from an entry with no bundler. */
async function loadedFrom(entry: string): Promise<{ files: string[]; packages: string[] }> {
  const out = await build({ entryPoints: [fileURLToPath(new URL(entry, import.meta.url))], bundle: true, treeShaking: false, ignoreAnnotations: true, format: "esm", platform: "neutral", mainFields: ["module", "main"], write: false, metafile: true, logLevel: "silent" });
  const inputs = Object.keys(out.metafile.inputs);
  const files = inputs.filter((file) => packageOf(file) === undefined).map((file) => file.split("/").at(-1)!);
  return { files: files.sort(), packages: [...new Set(inputs.flatMap((file) => packageOf(file) ?? []))].sort() };
}

/** This function bundles the exports `names` of the root, and gives the code and the packages with code in the bundle. */
async function bundleOf(names: readonly string[], plugins: Plugin[] = []): Promise<{ code: string; packages: string[] }> {
  const entry = fileURLToPath(new URL("./index.ts", import.meta.url));
  const out = await build({
    stdin: { contents: `export { ${names.join(", ")} } from ${JSON.stringify(entry)};`, resolveDir: fileURLToPath(new URL(".", import.meta.url)), loader: "ts" },
    bundle: true,
    minify: true,
    format: "esm",
    platform: "neutral",
    mainFields: ["module", "main"],
    write: false,
    metafile: true,
    logLevel: "silent",
    plugins,
  });
  const inputs = Object.values(out.metafile.outputs).flatMap((output) => Object.entries(output.inputs));
  const packages = inputs.flatMap(([file, { bytesInOutput }]) => bytesInOutput === 0 ? [] : packageOf(file) ?? []);
  return { code: out.outputFiles[0]!.text, packages: [...new Set(packages)] };
}

describe("the package stays lean", () => {
  it("has the exact predicates as its only runtime dependency", () => {
    const manifest: { dependencies?: Record<string, string>; peerDependencies?: Record<string, string> } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    expect(Object.keys(manifest.dependencies ?? {})).toEqual(["@mark1russell7/predicates"]);
    expect(manifest.peerDependencies).toBeUndefined();
  });

  it("gives a bundle of less than 1200 bytes, with no other package, for functions that need no exact sign", { timeout: 30_000 }, async () => {
    const { code, packages } = await bundleOf(["chainPolylines", "pointAlongPolyline"]);
    expect(packages).toEqual([]);
    expect(code.length).toBeLessThan(1200);
  });

  // The exact orientation sign of the predicates is about 3 kB of the bundle.
  it("gives a bundle of the polyline functions with the exact predicates and less than 5000 bytes", { timeout: 30_000 }, async () => {
    const { code, packages } = await bundleOf(["chainPolylines", "locateOnPolyline", "pointAlongPolyline"]);
    expect(packages.filter((name) => name !== "@mark1russell7/predicates")).toEqual([]);
    expect(code.length).toBeLessThan(5000);
  });

  // With no bundler, a page loads each file that an entry imports, also a file with no used code.
  it("imports no other package than the exact predicates, in each file of the root", { timeout: 30_000 }, async () => {
    const { files, packages } = await loadedFrom("./index.ts");
    expect(files).toContain("geometry3.ts");
    expect(packages).toEqual(["@mark1russell7/predicates"]);
  });

  // A page that draws in the plane does not need the 3D boxes.
  it("keeps the 3D boxes and the curves out of the files of the entry `/plane`", { timeout: 30_000 }, async () => {
    const { files, packages } = await loadedFrom("./plane-entry.ts");
    expect(files).toEqual(["geometry.ts", "path.ts", "plane-entry.ts", "plane.ts"]);
    expect(packages).toEqual(["@mark1russell7/predicates"]);
  });

  it("gives a bundle of a few bytes for one constant", { timeout: 30_000 }, async () => {
    const { code } = await bundleOf(["CURVE_MAX_SIDE"]);
    expect(code.length).toBeLessThan(200);
  });

  it("gives a bundle of a few bytes for one constant, also with all modules in one file", { timeout: 30_000 }, async () => {
    const { code } = await bundleOf(["CURVE_MAX_SIDE"], [oneFile]);
    expect(code).not.toMatch(/freeze/);
    expect(code.length).toBeLessThan(200);
  });
});
