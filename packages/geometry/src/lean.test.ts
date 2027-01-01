import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";

// A project installs this package for a few functions. So the package has one small dependency, and a bundle has only the imported code.

/** This function bundles the exports `names` of the root, and gives the code and the packages with code in the bundle. */
async function bundleOf(names: readonly string[]): Promise<{ code: string; packages: string[] }> {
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
  });
  const inputs = Object.values(out.metafile.outputs).flatMap((output) => Object.entries(output.inputs));
  const packages = inputs.flatMap(([file, { bytesInOutput }]) => bytesInOutput === 0 ? [] : /.*node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(file)?.[1] ?? []);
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

  // With no bundler, a page loads each file that an entry imports. A page that draws in the plane does not need the 3D boxes.
  it("keeps the 3D boxes and the curves out of the files of the entry `/plane`", { timeout: 30_000 }, async () => {
    const entry = fileURLToPath(new URL("./plane-entry.ts", import.meta.url));
    const out = await build({ entryPoints: [entry], bundle: true, treeShaking: false, ignoreAnnotations: true, format: "esm", platform: "neutral", mainFields: ["module", "main"], write: false, metafile: true, logLevel: "silent" });
    const files = Object.keys(out.metafile.inputs).filter((file) => !file.includes("node_modules")).map((file) => file.split("/").at(-1));
    expect(files.sort()).toEqual(["geometry.ts", "path.ts", "plane-entry.ts", "plane.ts"]);
  });

  it("gives a bundle of a few bytes for one constant", { timeout: 30_000 }, async () => {
    const { code } = await bundleOf(["CURVE_MAX_SIDE"]);
    expect(code.length).toBeLessThan(200);
  });
});
