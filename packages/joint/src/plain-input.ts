// The check of the methods that read only rectangles in a plain container. The optimizer reads each kind of input (`docs/OPTIMIZER.md`), and these methods do not.
import type { LayoutInput } from "@mark1russell7/layout-contract";

/**
 * This function gives the reason that an input needs more than rectangles in a plain container, or `undefined`.
 * The co-optimization arms and the physical methods use it. They move the boxes with their own code, which has no rule for these kinds.
 */
export function plainMiss(input: LayoutInput): string | undefined {
  if (input.container?.shape !== undefined) return "The container has a shape.";
  if ((input.obstacles ?? []).length > 0) return "The input has obstacles.";
  if ((input.pairGaps ?? []).length > 0) return "The input has gaps for some pairs.";
  if (input.boxes.some((b) => b.anchor !== undefined)) return "A box has an anchor.";
  if (input.boxes.some((b) => b.parent !== undefined)) return "A box has a parent.";
  return undefined;
}
