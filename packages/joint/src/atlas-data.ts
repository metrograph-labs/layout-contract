// The files that an atlas of the joint space reads: the theory of the strategies, and the leaders of the earlier nights (`docs/ATLAS.md`).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { JointAtlas, TheoryRow } from "./atlas-file.ts";
import { type AtlasReads, readsOfAtlas } from "./atlas.ts";

const DATA = join(import.meta.dirname, "..", "data");
const read = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));

/** This function gives the path of the atlas of an epoch in a tree of the branch `sweep-data`. */
export function atlasPath(tree: string, epoch: string): string {
  return join(tree, "epochs", epoch, "atlas.json");
}

/** This function gives the theory of each strategy from `data/theory.json`. */
export function atlasTheory(): readonly TheoryRow[] {
  return (read(join(DATA, "theory.json")) as { readonly strategies: readonly TheoryRow[] }).strategies;
}

/**
 * This function gives the leaders of the earlier nights from a tree of the branch `sweep-data`.
 * They come from the atlas of the first epoch of `epochs` that has one. With no atlas, they come from `data/atlas-reads.json`.
 */
export function earlierReads(tree: string, epochs: readonly (string | undefined)[]): AtlasReads {
  const file = epochs.flatMap((epoch) => (epoch === undefined ? [] : [atlasPath(tree, epoch)])).find((path) => existsSync(path));
  return file === undefined ? (read(join(DATA, "atlas-reads.json")) as { readonly reads: AtlasReads }).reads : readsOfAtlas(read(file) as JointAtlas);
}
