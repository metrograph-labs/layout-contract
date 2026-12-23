// One search over the placement and the route together (`docs/CO-OPTIMIZATION.md`). Each try packs, moves the boxes, routes them, and gets the joint measures of the drawn layout.
// The genetic search is `evolve` of `@mark1russell7/strategy-search`. This module gives its space, its evaluation and its pick. It does not use Node.
import type { LayoutInput, PackOutput, StrategyConfig, StrategySpace } from "@mark1russell7/layout-contract";
import { inputGraph } from "@mark1russell7/highways";
import { evolve } from "@mark1russell7/strategy-search";
import { type LayoutFacts, layoutFacts } from "./compact-run.ts";
import { DEMAND_TERM, PORTS_TERM, WIRE_TERM } from "./co-terms.ts";
import { CROSSINGS_TERM, OVERLAP_TERM, type WeightedTerm } from "./energy.ts";
import { LOCAL_MOVES, optimizePack } from "./optimizer.ts";
import { HEADLINE, lexicographic, PICK_LEVELS, pickValues } from "./pick.ts";
import { PACK_ENTRIES, packedInput, packEntry, packInputOf, readsLinks, routerEntryOf, routerOf } from "./runner.ts";

/** The name of the space of the search. */
export const SEARCH_ENGINE = "joint-search";

/** The pack entries that can give the start of a try. */
export const SEARCH_STARTS: readonly string[] = Object.freeze(["rows", "maxrects-cp", "maxrects-bl-graph-bfs", "select"]);

/** The weights that a try can give to a term. */
const WEIGHTS: readonly number[] = Object.freeze([0, 0.1, 0.3, 1, 3]);

/** The terms of the moves with their param names. The overlap has a fixed weight, because it is a rule and not a wish. */
const SEARCH_TERMS = Object.freeze([
  { name: "wire", term: WIRE_TERM, first: 1 },
  { name: "ports", term: PORTS_TERM, first: 0 },
  { name: "crossings", term: CROSSINGS_TERM, first: 0.3 },
  { name: "demand", term: DEMAND_TERM, first: 0 },
]);

/** This function gives the space of the search for a list of routers. A try chooses the packer of the start, the moves of the boxes and the router. */
export function searchSpace(routers: readonly string[]): StrategySpace {
  return {
    schema: "strategy-space/1",
    engine: SEARCH_ENGINE,
    version: "1",
    stages: [
      { name: "start", options: SEARCH_STARTS.map((id) => ({ id, params: [] })) },
      {
        name: "move",
        options: [
          { id: "none", params: [], identity: true },
          { id: "anneal", params: [...SEARCH_TERMS.map((t) => ({ name: t.name, kind: "enum" as const, values: WEIGHTS, default: t.first })), { name: "seed", kind: "int" as const, min: 1, max: 1000, default: 1 }] },
        ],
      },
      { name: "router", options: routers.map((id) => ({ id, params: [] })) },
    ],
  };
}

/** The options of `searchJoint`. */
export interface JointSearchOptions {
  /** The layout of the sequential pair. The search does not give a worse layout. */
  readonly start: PackOutput;
  /** The routers that a try can choose. The first one is the router of the sequential pair. */
  readonly routers: readonly string[];
  /** The most tries of the run. A try is one pack, one run of the moves and one route. The default is 40. */
  readonly evaluations?: number;
  /** The tries of the moves in one try of the search. The default is 1000. */
  readonly steps?: number;
  /** The seed of the search. The default is the seed of the input. */
  readonly seed?: number;
  /** The time budget. After `limitMs`, no more try starts, so the result then depends on the speed of the computer. The count of the tries is the exact budget. */
  readonly limitMs?: number;
  /** The clock of the time budget, in milliseconds. The default is `performance.now`. */
  readonly now?: () => number;
}

/** The result of `searchJoint`. */
export interface JointSearch {
  readonly facts: LayoutFacts;
  /** The config of the best try, or `undefined` when the sequential pair stays the best. */
  readonly config?: StrategyConfig;
  /** The count of the tries that gave a layout, and the count of the tries that did not start because the time was over. */
  readonly evaluated: number;
  readonly late: number;
}

/** This function gives the terms of a choice of the stage `move`. */
function termsOf(params: Readonly<Record<string, unknown>>): WeightedTerm[] {
  return [...SEARCH_TERMS.map(({ name, term }) => ({ term, weight: Number(params[name] ?? 0) })), { term: OVERLAP_TERM, weight: 10 }];
}

/**
 * This function searches the placement and the route of one input together, with the joint measures as its objective.
 *
 * - The sequential pair is the first layout. A try replaces the best layout only when it is better by the levels of the pick rule. So the result is not worse at any time.
 * - The genetic search has three objectives: the fewest hard breaks, the largest fill and the shortest routes.
 * - A packer can refuse the input, and a router can refuse the graph. Such a try breaks a rule of the search and gives no layout.
 * - Without `limitMs`, the same arguments give the same result.
 */
export function searchJoint(input: LayoutInput, options: JointSearchOptions): JointSearch {
  const [first] = options.routers;
  if (first === undefined) throw new RangeError("The search needs one router or more.");
  const seed = options.seed ?? input.seed ?? 0;
  const steps = options.steps ?? 1000;
  const now = options.now ?? ((): number => performance.now());
  const begin = now();
  const routed = (output: PackOutput, router: string, id: string): LayoutFacts | undefined => {
    const packed = packedInput(input, output, id);
    const graph = inputGraph(packed.input as unknown as Parameters<typeof inputGraph>[0]);
    const chosen = routerOf(routerEntryOf(router));
    return graph.nodes.length > (chosen.maxNodes ?? Infinity) ? undefined : layoutFacts(input, packed, output, chosen.route(graph));
  };
  const valuesOf = (facts: LayoutFacts): Record<string, number> => pickValues(facts as unknown as Parameters<typeof pickValues>[0], HEADLINE.rule, HEADLINE.cap);
  const base = routed(options.start, first, SEARCH_ENGINE);
  if (base === undefined) throw new RangeError(`The router "${first}" refuses the graph of the input.`);

  const starts = new Map<string, PackOutput | undefined>();
  const startOf = (id: string): PackOutput | undefined => {
    if (!starts.has(id)) {
      const entry = PACK_ENTRIES.find((e) => e.id === id)!;
      let output: PackOutput | undefined;
      try {
        output = packEntry(entry, packInputOf(input, { links: readsLinks(entry) }), input.seed ?? 0);
      } catch {
        // A packer throws for an input that it does not support. The other starts stay.
      }
      starts.set(id, output);
    }
    return starts.get(id);
  };

  let best: { facts: LayoutFacts; values: Record<string, number>; config?: StrategyConfig } = { facts: base, values: valuesOf(base) };
  let evaluated = 0;
  let late = 0;
  const none = (rule: string): { breaks: string[]; values: Record<string, number> } => ({ breaks: [rule], values: {} });
  evolve(searchSpace(options.routers), {
    objectives: [{ name: "hard", goal: "min" }, { name: "fill", goal: "max" }, { name: "length", goal: "min", unit: "units" }],
    evaluations: options.evaluations ?? 40,
    population: 10,
    seed,
    evaluate: (config) => {
      if (options.limitMs !== undefined && now() - begin >= options.limitMs) {
        late++;
        return none("time");
      }
      const start = startOf(config.stages["start"]!.option);
      if (start === undefined) return none("start");
      const move = config.stages["move"]!;
      const params = move.params ?? {};
      const output = move.option === "none" ? start : optimizePack(input, start, { terms: termsOf(params), moves: LOCAL_MOVES, steps, seed: Number(params["seed"] ?? 1) }).output;
      const facts = routed(output, config.stages["router"]!.option, SEARCH_ENGINE);
      if (facts === undefined) return none("router");
      evaluated++;
      const values = valuesOf(facts);
      if (lexicographic(values, best.values, PICK_LEVELS) === "better") best = { facts, values, config };
      return { breaks: [], values: { hard: values["hard"]!, fill: values["joint.fill"]!, length: facts.measures["joint.route.length"] ?? 0 } };
    },
  });
  // Each step is better than the layout before it, but an effect below the least effect can add up. So the result compares with the sequential pair again.
  if (best.config !== undefined && lexicographic(best.values, valuesOf(base), PICK_LEVELS) !== "better") return { facts: base, evaluated, late };
  return { facts: best.facts, ...(best.config === undefined ? {} : { config: best.config }), evaluated, late };
}
