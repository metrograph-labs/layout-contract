// The gate of the list PACK_NEEDS: the shape run takes its packers from this list, so the list must follow the pinned `packing`.
import { cellMiss, coverEntries, jointInput, jointRegistry, jointSpecs, PACK_ENTRIES, packEntry, type PackEntry, packInputOf, pairId, fullCoverPairs, SET_V2 } from "@layout-contract/joint/browser";
import { describe, expect, it } from "vitest";
import { PACK_NEEDS } from "./catalog.ts";
import { SHAPE_CORPUS, SHAPE_ROUTERS } from "./shape-run.ts";

/** This function gives the strategies that pack no input of a corpus. The smallest inputs come first, and each strategy stops at its first result. */
function withNoInput(set: NonNullable<Parameters<typeof jointSpecs>[0]>): string[] {
  const registry = jointRegistry(set);
  const inputs = jointSpecs(set)
    .flatMap((spec) => spec.seeds.map((seed) => ({ seed, ...jointInput(spec, seed, set, registry) })))
    .sort((a, b) => a.input.boxes.length - b.input.boxes.length);
  const packs = (entry: PackEntry): boolean =>
    inputs.some(({ input, entry: { cell }, seed }) => {
      if (cellMiss(entry, cell) !== undefined) return false;
      try {
        packEntry(entry, packInputOf(input), seed);
        return true;
      } catch {
        // A strategy refuses an input that it cannot pack. The bench gives such an input a skipped record.
        return false;
      }
    });
  const entries = [...PACK_ENTRIES, ...coverEntries()];
  const running = new Set(entries.filter(packs).map((entry) => entry.strategy));
  return [...new Set(entries.map((entry) => entry.strategy))].filter((id) => !running.has(id)).sort();
}

describe("the packers of the shape run", () => {
  it("are the strategies of the pinned packing that pack no input of the weekly corpus", () => {
    expect(withNoInput(SET_V2)).toEqual(Object.keys(PACK_NEEDS).sort());
  }, 60_000);

  it("each pack an input of the corpus of the shape run, so no strategy stays with no result", () => {
    expect(withNoInput(SHAPE_CORPUS)).toEqual([]);
  }, 60_000);

  it("are entries of the bench with the routers of the shape run", () => {
    const known = new Set(fullCoverPairs());
    expect(Object.keys(PACK_NEEDS).flatMap((pack) => SHAPE_ROUTERS.map((router) => pairId(pack, router))).filter((pair) => !known.has(pair))).toEqual([]);
  });
});
