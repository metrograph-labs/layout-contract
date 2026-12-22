// The ablation of an energy term: the same inputs with the term and without it, and the measures of the two drawings (`docs/OPTIMIZER.md`).
// It does not use Node, so the site can use it in a Web Worker.
import { inputGraph } from "@mark1russell7/highways";
import { type AttractRule, CLARITY_OBJECTIVE, ghostEdges, type LayoutInput, type MeasureEntry, NEAT_OBJECTIVES, type Objective, type PackOutput, rankByObjective } from "@mark1russell7/layout-contract";
import { holm, median, signTest } from "@mark1russell7/rigor-statistics";
import { pullTerm, type EnergyTerm, type WeightedTerm } from "./energy.ts";
import { DEFAULT_ENERGY, optimizePack, type OptimizeOptions } from "./optimizer.ts";
import { type PackEntry, packedInput, packEntry, packInputOf, readsLinks, type RouterEntry, routerEntryOf, routerOf } from "./runner.ts";
import { readerMeasures } from "./reader-measures.ts";

/**
 * This function gives the energy terms of some rules: one term for each rule, with the id `ghost:` and the id of the rule.
 * A term has the weight of its rule in the energy, and the ghost edges give the parts of each pair. An ablation can thus remove one rule.
 */
export function ruleTerms(rules: readonly AttractRule[]): WeightedTerm[] {
  return rules.map((rule) => {
    const term: EnergyTerm = pullTerm(`ghost:${rule.id}`, ({ boxes }) => {
      const index = new Map(boxes.map((b, i) => [b.id, i]));
      return ghostEdges(boxes, [rule]).map((g) => ({ a: index.get(g.a)!, b: index.get(g.b)!, weight: g.weight }));
    });
    return { term, weight: rule.weight };
  });
}

/** This function routes a pack of an input and gives the measures of the drawing (`readerMeasures`). It adds the count of the boxes in the overflow. */
export function drawingMeasures(input: LayoutInput, output: PackOutput, router: string | RouterEntry): Record<string, number> {
  const packed = packedInput(input, output, "ablation");
  const result = routerOf(routerEntryOf(router)).route(inputGraph(packed.input as unknown as Parameters<typeof inputGraph>[0]));
  return { "pack.overflow": output.overflow.length, ...readerMeasures({ packed, result }) };
}

/** The options of `ablateTerm`. */
export interface AblationOptions extends Omit<OptimizeOptions, "terms"> {
  /** The energy without the tested term. The default is `DEFAULT_ENERGY`. */
  readonly base?: readonly WeightedTerm[];
  /** The pack entry that gives the start. */
  readonly pack: PackEntry;
  readonly router: string | RouterEntry;
  /** The registry entries of the measures that the objectives read. */
  readonly registry: readonly MeasureEntry[];
  /** The objectives that compare the two drawings. The default is the objective `clarity` and the neat objectives. */
  readonly objectives?: readonly Objective[];
  /** The id of the objective that decides if the term stays. The default is the first objective. */
  readonly decide?: string;
}

/** The result of one objective over the inputs. */
export interface AblationVote {
  readonly objective: string;
  /** The count of the inputs where the drawing with the term is better. */
  readonly better: number;
  readonly worse: number;
  readonly equal: number;
  /** The two-sided p of the sign test, after the Holm correction over the objectives. */
  readonly p: number;
}

/** The result of an ablation. */
export interface Ablation {
  readonly term: string;
  readonly votes: readonly AblationVote[];
  /** The median change of each measure over the inputs: the value with the term less the value without it. */
  readonly change: Readonly<Record<string, number>>;
  /** The term pays: the objective that decides is better with the term, and its p is below `ABLATION_LEVEL`. */
  readonly pays: boolean;
  /** The count of the inputs with a drawing. */
  readonly inputs: number;
}

/** The level of the claim that a term pays. */
export const ABLATION_LEVEL = 0.05;

/**
 * This function runs the optimizer on each input with the term and without it, routes the two layouts and compares the two drawings.
 * The two runs of one input have the same start and the same seed. An input that the optimizer cannot read, or with no routes, does not count.
 */
export function ablateTerm(inputs: readonly LayoutInput[], tested: WeightedTerm, options: AblationOptions): Ablation {
  const { base = DEFAULT_ENERGY, pack, router, registry, objectives = [CLARITY_OBJECTIVE, ...NEAT_OBJECTIVES], decide = objectives[0]?.id, ...run } = options;
  if (!objectives.some((o) => o.id === decide)) throw new RangeError(`ablateTerm: no objective has the id "${decide}".`);
  const pairs = inputs.flatMap((input) => {
    const start = packEntry(pack, packInputOf(input, { links: readsLinks(pack) }), input.seed ?? 0);
    const one = (terms: readonly WeightedTerm[]): Record<string, number> | undefined => {
      const { output, skipped } = optimizePack(input, start, { ...run, terms });
      return skipped === undefined ? drawingMeasures(input, output, router) : undefined;
    };
    const without = one(base);
    const withTerm = one([...base, tested]);
    return without === undefined || withTerm === undefined || without["route.ink"] === undefined || withTerm["route.ink"] === undefined ? [] : [{ without, withTerm }];
  });
  const counts = objectives.map((objective) => {
    const count = { objective: objective.id, better: 0, worse: 0, equal: 0 };
    for (const { without, withTerm } of pairs) {
      const ranks = rankByObjective([{ measures: without }, { measures: withTerm }], objective, registry);
      if (ranks[1]!.rank === 1) count.equal++;
      else if (ranks[0]!.index === 1) count.better++;
      else count.worse++;
    }
    return count;
  });
  const corrected = holm(counts.map((c) => signTest(c.better, c.worse, 2)), ABLATION_LEVEL);
  const votes = counts.map((c, i): AblationVote => ({ ...c, p: corrected[i]!.adjusted }));
  const change: Record<string, number> = {};
  for (const id of Object.keys(pairs[0]?.without ?? {})) {
    const steps = pairs.flatMap(({ without, withTerm }) => (without[id] === undefined || withTerm[id] === undefined ? [] : [withTerm[id] - without[id]]));
    if (steps.length === pairs.length) change[id] = median(steps);
  }
  const vote = votes.find((v) => v.objective === decide)!;
  return { term: tested.term.id, votes, change, pays: vote.better > vote.worse && vote.p < ABLATION_LEVEL, inputs: pairs.length };
}
