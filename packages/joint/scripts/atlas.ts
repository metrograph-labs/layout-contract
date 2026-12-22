// The atlas of an epoch (`docs/ATLAS.md`).
//
//   node scripts/atlas.ts <state.json> <out file> [atlas.json of the night before]
//   node scripts/atlas.ts --reads <out file> [ref]
//
// The first form makes the atlas of one state. The second form reads each night of the branch `sweep-data` from git, and writes the leader of each region on each night.
// `data/atlas-reads.json` is that file. The first atlas of the sweep starts from it.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { addReads, type AtlasReads, atlasTheory, earlierReads, type JointAtlas, jointAtlas, jointCorpus, type JointManifest, readsOfAtlas, regionLeaders, type SweepState } from "../src/index.ts";

const read = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));
const manifests = new Map<string, JointManifest>();
const manifestOf = (corpus: string): JointManifest => {
  let manifest = manifests.get(corpus);
  if (manifest === undefined) manifests.set(corpus, (manifest = jointCorpus(corpus as Parameters<typeof jointCorpus>[0], {}).manifest));
  return manifest;
};

const args = process.argv.slice(2);
if (args[0] === "--reads") {
  const [, out, ref = "origin/sweep-data"] = args;
  if (out === undefined) throw new Error("Usage: node scripts/atlas.ts --reads <out file> [ref]");
  const git = (...argv: string[]): string => execFileSync("git", argv, { encoding: "utf8", maxBuffer: 1 << 30 });
  let reads: AtlasReads = {};
  const commits = git("log", "--reverse", "--format=%h", ref).trim().split("\n");
  for (const commit of commits) {
    try {
      const { latest } = JSON.parse(git("show", `${commit}:index.json`)) as { latest: string };
      const state = JSON.parse(git("show", `${commit}:epochs/${latest}/state.json`)) as SweepState;
      const night = state.nights.at(-1)!.date;
      const leaders = regionLeaders(state, manifestOf(state.corpus));
      reads = addReads(reads, night, leaders);
      console.log(`${night} ${latest}: ${Object.keys(leaders).length} regions, all: ${leaders["all=all"] ?? "no leader"}`);
    } catch (error) {
      console.log(`${commit}: no read. ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
    }
  }
  writeFileSync(out, JSON.stringify({ schema: "joint-atlas-reads/1", reads }) + "\n");
} else {
  const [stateFile, out, before] = args;
  if (stateFile === undefined || out === undefined) throw new Error("Usage: node scripts/atlas.ts <state.json> <out file> [atlas.json of the night before]");
  const state = read(stateFile) as SweepState;
  const corpus = jointCorpus(state.corpus as Parameters<typeof jointCorpus>[0], {});
  const reads = before === undefined ? earlierReads("", []) : readsOfAtlas(read(before) as JointAtlas);
  const start = performance.now();
  const atlas = jointAtlas({ state, manifest: corpus.manifest, inputs: corpus.inputs, theory: atlasTheory(), reads });
  writeFileSync(out, JSON.stringify(atlas) + "\n");
  console.log(`${atlas.solved.regions} of ${atlas.regions.length} regions are solved, ${(100 * atlas.solved.share).toFixed(1)} % of ${atlas.specs} specs. ${atlas.brokenBounds} broken bounds. ${((performance.now() - start) / 1000).toFixed(1)} s.`);
}
