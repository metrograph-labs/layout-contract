// The efficacy maps of an epoch (`docs/SWEEP.md`, "Efficacy maps", roadmap item L36).
//
//   node scripts/efficacy.ts <state.json> <summary.json> <corpus.json> <out dir> [stability.json]
//
// <state.json> and <summary.json> are the files of one epoch of the branch `sweep-data`. <corpus.json> is the manifest of the corpus of that epoch.
// <stability.json> is a stability read of `scripts/stability.ts`. A read of another epoch gives no value.
// The script writes <out>/efficacy.json, the map `efficacy-map/1`, and <out>/efficacy.md, the report of `efficacyMarkdown`.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { efficacyMap, efficacyMarkdown, summaryRows, type JointManifest, type StabilityRead, type SummaryTable, type SweepState } from "../src/index.ts";

const [stateFile, summaryFile, manifestFile, out, stabilityFile] = process.argv.slice(2);
if (!stateFile || !summaryFile || !manifestFile || !out) throw new Error("Usage: node scripts/efficacy.ts <state.json> <summary.json> <corpus.json> <out dir> [stability.json]");
const read = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));

const start = performance.now();
const map = efficacyMap({
  state: read(stateFile) as SweepState,
  summary: summaryRows(read(summaryFile) as SummaryTable),
  manifest: read(manifestFile) as JointManifest,
  ...(stabilityFile === undefined ? {} : { stability: read(stabilityFile) as StabilityRead }),
});
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "efficacy.json"), JSON.stringify(map) + "\n");
writeFileSync(join(out, "efficacy.md"), efficacyMarkdown(map));
const wins = map.regions.flatMap((r) => r.versus.filter((v) => v.verdict === "win").map((v) => v.reference));
console.log(`${map.configs} configs, ${map.specs} specs, ${map.tests} tests: ${wins.filter((w) => w === "best").length} wins over the best single config, and ${wins.filter((w) => w === "incumbent").length} over the incumbent.`);
console.log(`The maps took ${((performance.now() - start) / 1000).toFixed(1)} s.`);
