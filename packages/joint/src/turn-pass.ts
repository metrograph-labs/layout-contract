// The turn of the boxes toward their links (`docs/CO-OPTIMIZATION.md`). The optimizer moves a box and does not turn it, so this pass does the turns.
// It does not use Node, so the site can use it in a Web Worker.
import { applyPack, type LayoutInput, packHard, type PackOutput, type Placement } from "@mark1russell7/layout-contract";
import { type EnergyTerm, energyProblem, placesOf } from "./energy.ts";

/** The result of `turnPass`. */
export interface Turned {
  readonly output: PackOutput;
  /** The count of the boxes with another turn than in the start. */
  readonly turned: number;
}

/** This function gives a term of a layout. */
export function energyOfPack(input: LayoutInput, output: PackOutput, term: EnergyTerm): number {
  const applied = applyPack(input, output);
  const placed = new Set(output.placements.map((p) => p.id));
  const problem = energyProblem({ ...applied, boxes: applied.boxes.filter((b) => placed.has(b.id)) }, output.size);
  return term.prepare(problem)(placesOf(problem));
}

/**
 * This function turns boxes around their centers when the turn makes a term lower. The boxes go in the order of the placements, and each round tries each box one time.
 *
 * - Only a box with `turnable` turns. A locked box and a box with a new size or a new shape stay.
 * - A turn with more breaks of a hard rule than the layout before it does not count.
 * - The pass stops when no turn helps, or after `rounds` rounds. The same arguments give the same output.
 */
export function turnPass(input: LayoutInput, start: PackOutput, term: EnergyTerm, rounds = 4): Turned {
  const boxes = new Map(input.boxes.map((b) => [b.id, b]));
  const breaksOf = (o: PackOutput): number => Object.values(packHard(input, o)).reduce((s, v) => s + v, 0);
  const free = start.placements.flatMap((p, i) => {
    const b = boxes.get(p.id);
    return b?.turnable === true && b.locked !== true && p.w === undefined && p.h === undefined && p.shape === undefined ? [i] : [];
  });
  let output = start;
  if (free.length === 0) return { output, turned: 0 };
  let energy = energyOfPack(input, output, term);
  let breaks = breaksOf(output);
  for (let round = 0; round < rounds; round++) {
    let better = false;
    for (const i of free) {
      const p = output.placements[i]!;
      const b = boxes.get(p.id)!;
      const [w, h] = p.turn === 90 ? [b.h, b.w] : [b.w, b.h];
      const next: Placement = { ...p, x: p.x + (w - h) / 2, y: p.y + (h - w) / 2, turn: p.turn === 90 ? 0 : 90 };
      const tried: PackOutput = { ...output, placements: output.placements.with(i, next) };
      const value = energyOfPack(input, tried, term);
      if (!(value < energy)) continue;
      const count = breaksOf(tried);
      if (count > breaks) continue;
      [output, energy, breaks, better] = [tried, value, count, true];
    }
    if (!better) break;
  }
  const first = new Map(start.placements.map((p) => [p.id, p.turn ?? 0]));
  return { output, turned: output.placements.filter((p) => (p.turn ?? 0) !== first.get(p.id)).length };
}
