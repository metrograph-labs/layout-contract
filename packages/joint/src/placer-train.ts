// The training data of the learned weights of a placer (`docs/CO-OPTIMIZATION.md`, "The learned weights"). A real router gives the cost of each placement.
// It does not use Node, so the site can use it in a Web Worker.
import type { LayoutInput, PackOutput } from "@mark1russell7/layout-contract";
import { deriveSeed, random } from "@mark1russell7/rigor-generators";
import { type CoBase, routedFacts, WIRE_ENERGY } from "./co-arms.ts";
import type { WeightedTerm } from "./energy.ts";
import { SEARCH_STARTS } from "./joint-search.ts";
import { LOCAL_MOVES, optimizePack } from "./optimizer.ts";
import { OBJECTIVE_WEIGHTS, type ObjectiveScore, PLACER_TERMS, placerEnergy, placerFeatures, type PlacerSample, routeCost } from "./placer-weights.ts";
import { PACK_ENTRIES, packedInput, packEntry, packInputOf, readsLinks } from "./runner.ts";

/** The count of the drawn energies for each start of the samples. */
const DRAWN_ENERGIES = 3;

/**
 * This function gives the training samples of an input: some different placements, each with the values of the terms and the cost of its routes.
 *
 * - Each packer of the joint search gives a start. The other placements come from the optimizer, with the energy of `wire` and with three drawn energies.
 * - A packer that does not support the input gives no sample. A layout with more overflow than the best one has fewer edges, so it gives no sample.
 */
export function placerSamples(input: LayoutInput, router: string, steps: number): PlacerSample[] {
  const draw = random(deriveSeed(input.seed ?? 0, `placer samples ${input.id}`));
  const drawn = Array.from({ length: DRAWN_ENERGIES }, () => placerEnergy(Object.fromEntries(PLACER_TERMS.map((t) => [t.id, draw.pick(OBJECTIVE_WEIGHTS)]))));
  const energies: readonly (readonly WeightedTerm[])[] = [WIRE_ENERGY, ...drawn];
  const outputs = SEARCH_STARTS.flatMap((id): PackOutput[] => {
    const entry = PACK_ENTRIES.find((e) => e.id === id)!;
    let start: PackOutput;
    try {
      start = packEntry(entry, packInputOf(input, { links: readsLinks(entry) }), input.seed ?? 0);
    } catch {
      // A packer throws for an input that it does not support. The other starts stay.
      return [];
    }
    return [start, ...energies.map((terms) => optimizePack(input, start, { terms, moves: LOCAL_MOVES, steps }).output)];
  });
  const least = Math.min(...outputs.map((o) => o.overflow.length));
  return outputs
    .filter((o) => o.overflow.length === least)
    .map((output) => ({
      input: input.id,
      family: input.family ?? input.id,
      features: placerFeatures(packedInput(input, output, "placer").input, output.size),
      cost: routeCost(input, routedFacts(input, output, router, "placer")),
    }));
}

/** This function gives the score of the search: the optimizer moves the boxes of the base with the weights. The router of the base then routes the two layouts. */
export function routedScore(base: CoBase, steps: number): ObjectiveScore {
  const starts = new Map<string, { readonly output: PackOutput; readonly cost: number }>();
  return (weights, input) => {
    let start = starts.get(input.id);
    if (start === undefined) {
      const output = packEntry(base.pack, packInputOf(input, { links: readsLinks(base.pack) }), input.seed ?? 0);
      start = { output, cost: routeCost(input, routedFacts(input, output, base.router, "placer")) };
      starts.set(input.id, start);
    }
    const { output } = optimizePack(input, start.output, { terms: placerEnergy(weights), moves: LOCAL_MOVES, steps });
    const cost = routeCost(input, routedFacts(input, output, base.router, "placer"));
    return start.cost > 0 && cost > 0 ? Math.log(cost / start.cost) : 0;
  };
}
