// The named strategies as a move and as the starts of the optimizer (`docs/OPTIMIZER.md`). They need the runner, and `optimizer.ts` does not.
import { type LayoutInput, randomInt } from "@mark1russell7/layout-contract";
import { type EnergyMove, optimizePack, type Optimized, type OptimizeOptions } from "./optimizer.ts";
import { type PackEntry, packEntry, packInputOf, readsLinks } from "./runner.ts";

/**
 * This function gives a move that packs again with a named strategy. The boxes go to the packer in their reading order, with two of them changed.
 * The entry must pack in the order of the input, so its option `sortOrder` is `input`. A pack that turns or drops a box gives no try.
 */
export function repackMove(entry: PackEntry): EnergyMove {
  if (entry.options["sortOrder"] !== "input") throw new RangeError(`The pack entry "${entry.id}" does not pack in the order of the input, so the changed order has no effect.`);
  return {
    id: `repack-${entry.id}`,
    prepare: ({ boxes }, input) => {
      const index = new Map(boxes.map((b, i) => [b.id, i]));
      return (p, random) => {
        if (boxes.length < 2) return undefined;
        const order = boxes.map((_, i) => i).sort((a, b) => p.y[a]! - p.y[b]! || p.x[a]! - p.x[b]! || a - b);
        const a = randomInt(random, 0, order.length - 1);
        const b = randomInt(random, 0, order.length - 1);
        [order[a], order[b]] = [order[b]!, order[a]!];
        const free = order.map((i) => {
          const { x: _x, y: _y, turnable: _turnable, ...box } = boxes[i]!;
          return boxes[i]!.locked === true ? boxes[i]! : box;
        });
        const output = packEntry(entry, packInputOf({ ...input, boxes: free }), input.seed ?? 0);
        if (output.overflow.length > 0 || output.placements.length !== boxes.length) return undefined;
        const items = output.placements.map((q) => index.get(q.id)!);
        return { items, to: output.placements.map((q) => ({ x: q.x, y: q.y })) };
      };
    },
  };
}

/** The best result over some named strategies. */
export interface OptimizedStart extends Optimized {
  /** The id of the pack entry that gave the start. */
  readonly from: string;
}

/**
 * This function packs an input with each entry, improves each layout and gives the one with the lowest energy. Equal energies keep the order of the entries.
 * A layout with fewer boxes has less energy without a gain, so the count of the boxes in the overflow compares first.
 */
export function optimizeFrom(input: LayoutInput, starts: readonly PackEntry[], options: OptimizeOptions = {}): OptimizedStart | undefined {
  let best: OptimizedStart | undefined;
  for (const entry of starts) {
    const start = packEntry(entry, packInputOf(input, { links: readsLinks(entry) }), input.seed ?? 0);
    const next = { ...optimizePack(input, start, options), from: entry.id };
    const fewer = best === undefined ? 0 : next.output.overflow.length - best.output.overflow.length;
    if (best === undefined || fewer < 0 || (fewer === 0 && next.end.total < best.end.total)) best = next;
  }
  return best;
}
