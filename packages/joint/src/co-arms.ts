// The co-optimization arms against the sequential baseline (`docs/CO-OPTIMIZATION.md`). An arm changes the boxes of a packed input before the route, and the same router then routes both.
// It does not use Node, so the site can use it in a Web Worker.
import { EPS, type LayoutInput, type PackOutput } from "@mark1russell7/layout-contract";
import { inputGraph } from "@mark1russell7/highways";
import { bootstrap, holm, mean, signTest } from "@mark1russell7/rigor-statistics";
import placerWeights from "../data/placer-weights.json" with { type: "json" };
import { type LayoutFacts, layoutFacts } from "./compact-run.ts";
import { ALIGN_MOVE, ALIGN_TERM, DEMAND_TERM, PORTS_TERM, WIRE_TERM } from "./co-terms.ts";
import { CROSSINGS_TERM, OVERLAP_TERM, type WeightedTerm } from "./energy.ts";
import { LOCAL_MOVES, optimizePack } from "./optimizer.ts";
import { plainMiss } from "./plain-input.ts";
import { repackMove } from "./optimizer-starts.ts";
import { searchJoint } from "./joint-search.ts";
import { HEADLINE, lexicographic, PICK_LEVELS, pickValues } from "./pick.ts";
import { PHYSICS_METHODS, physicsLayout, STRESS_METHOD } from "./physics.ts";
import { PACK_ENTRIES, type PackEntry, packedInput, packEntry, packInputOf, readsLinks, routerEntryOf, routerOf } from "./runner.ts";
import { type PlacerModel, placerEnergy, weightsFor } from "./placer-weights.ts";
import { refineFacts } from "./refine.ts";
import { turnPass } from "./turn-pass.ts";

/** The schema of the file of a co-optimization read. */
export const CO_SCHEMA = "joint-co/1";

/** One sequential pair: the packer gives the start of each arm, and the router routes each arm. */
export interface CoBase {
  readonly id: string;
  readonly pack: PackEntry;
  readonly router: string;
}

/** The facts that an arm gets. */
export interface CoStart {
  readonly input: LayoutInput;
  /** The layout of the packer of the base. */
  readonly start: PackOutput;
  /** The packer of the base, for an arm that packs again with a rule more. */
  readonly pack: PackEntry;
  readonly router: string;
  /** The count of the tries for each run of the optimizer. */
  readonly steps: number;
  /** The facts of the sequential pair, for an arm that starts after the route. */
  readonly routed: LayoutFacts;
}

/** What an arm gives: a new layout of the boxes, or the facts of a layout that it routed itself. */
export type CoGive = { readonly output: PackOutput } | { readonly facts: LayoutFacts };

/** One arm of the read. */
export interface CoArm {
  readonly id: string;
  /** What the arm does, in one sentence. */
  readonly does: string;
  /** The input of the arm, for an arm that permits more than the input of the base. The measures and the hard rules then read this input. */
  readonly inputOf?: (input: LayoutInput) => LayoutInput;
  readonly run: (from: CoStart) => CoGive;
}

/** The measures of a row, by their ids in the records. */
export const CO_MEASURES: readonly string[] = Object.freeze(["joint.fill", "joint.spill", "joint.route.length", "route.crossings.pairs", "joint.straight.crossings", "joint.straight.length", "route.turn.mean", "pack.balance.gapCv"]);

/** One layout of the read: one arm of one base on one input. The arm `base` is the sequential pair. */
export interface CoRow {
  readonly input: string;
  /** The family of the input. The seeds of one family are not independent, so a family is the unit of the statistics. */
  readonly family: string;
  readonly base: string;
  readonly arm: string;
  /** The hard breaks in the headline cell, with the edges above the cap. */
  readonly hard: number;
  readonly measures: Readonly<Record<string, number>>;
  /** The result against the base by the levels of the pick rule. The base has none. */
  readonly verdict?: "better" | "worse" | "tie";
  readonly hash: string;
}

/** The id of the row of the sequential pair. */
export const BASE_ARM = "base";

const entryOf = (id: string): PackEntry => {
  const entry = PACK_ENTRIES.find((e) => e.id === id);
  if (entry === undefined) throw new RangeError(`There is no pack entry "${id}".`);
  return entry;
};

/** The two sequential pairs of the read: the default pair of the bench, and the best named pair of its first run. */
export const CO_BASES: readonly CoBase[] = Object.freeze([
  { id: "rows+portfolio", pack: entryOf("rows"), router: "portfolio" },
  { id: "maxrects-cp+corners", pack: entryOf("maxrects-cp"), router: "corners" },
]);

/** The energy of the arm `wire`: the estimate of the route length and the crossings, and no overlap. */
export const WIRE_ENERGY: readonly WeightedTerm[] = Object.freeze([
  { term: WIRE_TERM, weight: 1 },
  { term: CROSSINGS_TERM, weight: 0.5 },
  { term: OVERLAP_TERM, weight: 10 },
]);

/** The energy of the arm `ports`: the same as `wire`, with the way between the ports as the estimate. */
export const PORTS_ENERGY: readonly WeightedTerm[] = Object.freeze([
  { term: PORTS_TERM, weight: 1 },
  { term: CROSSINGS_TERM, weight: 0.5 },
  { term: OVERLAP_TERM, weight: 10 },
]);

/** The energy of the arm `demand`: the energy of `wire`, and the demand map. The weight of the map is small, because its value is larger than the value of `wire`. */
export const DEMAND_ENERGY: readonly WeightedTerm[] = Object.freeze([...WIRE_ENERGY, { term: DEMAND_TERM, weight: 0.1 }]);

/** The energy of the arm `align`: the energy of `wire`, and the alignment of the linked boxes. */
export const ALIGN_ENERGY: readonly WeightedTerm[] = Object.freeze([...WIRE_ENERGY, { term: ALIGN_TERM, weight: 3 }]);

/**
 * This function places the boxes of a packer for their ports. It turns the boxes, moves them with the energy of the ports, and turns them again at their new places.
 * An input without a turnable box gets only the moves.
 */
export function placeForPorts(input: LayoutInput, start: PackOutput, steps: number): PackOutput {
  const turned = turnPass(input, start, PORTS_TERM).output;
  const moved = optimizePack(input, turned, { terms: PORTS_ENERGY, moves: LOCAL_MOVES, steps }).output;
  return turnPass(input, moved, PORTS_TERM).output;
}

/** The packer of the arm `wire-order`. It places the boxes in the order that it gets. */
export const ORDER_PACK: PackEntry = Object.freeze({ id: "maxrects-cp-input", strategy: "maxrects", options: Object.freeze({ rule: "cp", sortOrder: "input" }) });

/** The share of the tries that an order search gets. One try packs all the boxes again, so it costs more than a local move. */
const ORDER_SHARE = 0.1;

/** The tries of the arms with the router in the loop. One try has a route, so it costs more than a try of the moves. */
export const SEARCH_TRIES = 40;

/**
 * This function packs an input again with the packer `pack`. Then it moves the boxes along their free space toward the boxes that they link to.
 * It is the strategy `relax` of `packing` with the pull 1 and no spread. That strategy needs a fixed side, so a container with two free sides gets the width of the layout `start`.
 * The start comes back when the packer then gives a different frame or a different overflow.
 */
export function pullAfterPack(input: LayoutInput, start: PackOutput, pack: PackEntry): PackOutput {
  const { id, strategy, options } = pack;
  const entry: PackEntry = { id: `${id}+pull`, strategy: "relax", options: { member: { id, strategy, options }, strength: 0, pull: 1 } };
  const { aspect: _aspect, aspectWeight: _weight, ...container } = input.container ?? { fixed: "none" as const };
  const framed: LayoutInput = container.fixed === "none" ? { ...input, container: { ...container, fixed: "width", w: start.size.w } } : input;
  const output = packEntry(entry, packInputOf(framed, { links: true }), input.seed ?? 0);
  const same = output.size.w <= start.size.w + EPS && output.size.h <= start.size.h + EPS && output.overflow.length <= start.overflow.length;
  return same ? { ...output, size: start.size } : start;
}

/** The room of the arm `physics-room`, as a share of each free side of the packed layout. */
export const PHYSICS_ROOM = 1.25;

/** The learned weights of the arms `proxy` and `objective`, from the script `scripts/placer-weights.ts`. */
export const PLACER_MODELS: { readonly proxy: PlacerModel; readonly objective: PlacerModel } = { proxy: placerWeights.proxy, objective: placerWeights.objective };

/** This function gives an arm that moves the boxes with learned weights. An input of the training gets the weights that did not see its family. */
const learnedArm = (id: keyof typeof PLACER_MODELS, does: string): CoArm => ({
  id,
  does,
  run: ({ input, start, steps }) => ({ output: optimizePack(input, start, { terms: placerEnergy(weightsFor(PLACER_MODELS[id], input.family ?? input.id)), moves: LOCAL_MOVES, steps }).output }),
});

/** The arms of the read, in their order. */
export const CO_ARMS: readonly CoArm[] = Object.freeze([
  {
    id: "wire",
    does: "It moves the boxes of the packer, so the estimated edges are short and have few crossings.",
    run: ({ input, start, steps }) => ({ output: optimizePack(input, start, { terms: WIRE_ENERGY, moves: LOCAL_MOVES, steps }).output }),
  },
  {
    id: "wire-order",
    does: "It changes the order of the boxes of a packer, so the packed layout has short estimated edges with few crossings.",
    run: ({ input, start, steps }) => ({ output: optimizePack(input, start, { terms: WIRE_ENERGY, moves: [repackMove(ORDER_PACK)], steps: Math.max(1, Math.round(steps * ORDER_SHARE)) }).output }),
  },
  {
    id: "ports",
    does: "It moves and turns the boxes of the packer, so the ports face the boxes of their edges.",
    run: ({ input, start, steps }) => ({ output: placeForPorts(input, start, steps) }),
  },
  {
    id: "ports-turn",
    does: "It is the arm `ports` on an input where each box can turn.",
    inputOf: (input) => ({ ...input, boxes: input.boxes.map((b) => ({ ...b, turnable: true })) }),
    run: ({ input, start, steps }) => ({ output: placeForPorts(input, start, steps) }),
  },
  {
    id: "demand",
    does: "It is the arm `wire` with a route demand map, so the edges and the boxes stay out of the areas with much wire.",
    run: ({ input, start, steps }) => ({ output: optimizePack(input, start, { terms: DEMAND_ENERGY, moves: LOCAL_MOVES, steps }).output }),
  },
  {
    id: "align",
    does: "It is the arm `wire` with the alignment of the linked boxes, so an edge can be one straight line.",
    run: ({ input, start, steps }) => ({ output: optimizePack(input, start, { terms: ALIGN_ENERGY, moves: [...LOCAL_MOVES, ALIGN_MOVE], steps }).output }),
  },
  learnedArm("proxy", "It is the arm `wire` with a model of the route cost as its energy. The model learned the cost from the routes of many placements."),
  learnedArm("objective", "It is the arm `wire` with the weights of a search. The search scored each objective by the real routes of its layouts."),
  {
    id: "search",
    does: "It searches the packer, the moves and their weights with the router in the loop, and scores each try with the joint measures.",
    run: ({ input, start, router, steps }) => ({ facts: searchJoint(input, { start, routers: [router], evaluations: SEARCH_TRIES, steps: Math.ceil(steps / 4) }).facts }),
  },
  {
    id: "search-routers",
    does: "It is the arm `search` with the choice between three routers.",
    run: ({ input, start, router, steps }) => ({ facts: searchJoint(input, { start, routers: [...new Set([router, "corners", "streets"])], evaluations: SEARCH_TRIES, steps: Math.ceil(steps / 4) }).facts }),
  },
  {
    id: "refine",
    does: "It moves the boxes and the bend points of the routed pair in one pass, so the routes are shorter and their crossings stay.",
    run: ({ input, routed }) => ({ facts: refineFacts(input, routed) }),
  },
  {
    id: "pull",
    does: "It packs with the packer of the base, and then moves each box along its free space toward the boxes that it links to.",
    run: ({ input, start, pack }) => ({ output: pullAfterPack(input, start, pack) }),
  },
  ...PHYSICS_METHODS.map((method): CoArm => ({
    id: `physics-${method.id}`,
    does: `It places the boxes by the edges in the frame of the packer. ${method.does}`,
    run: ({ input, start, steps }) => ({ output: physicsLayout(input, start, method, { steps }).output }),
  })),
  {
    id: "physics-room",
    does: "It is the arm `physics-stress` in a frame where each free side is longer by a quarter.",
    run: ({ input, start, steps }) => ({ output: physicsLayout(input, start, STRESS_METHOD, { steps, room: PHYSICS_ROOM }).output }),
  },
] satisfies CoArm[]);

/** This function gives the reason that the read does not take an input, or `undefined`. */
export function coMiss(input: LayoutInput, maxBoxes = 100): string | undefined {
  if ((input.edges ?? []).length === 0) return "The input has no edges.";
  if (input.boxes.length > maxBoxes) return `The input has more than ${maxBoxes} boxes.`;
  if (input.boxes.some((b) => b.shape !== undefined)) return "A box has a shape.";
  return plainMiss(input);
}

/** This function routes a layout of an input with a router and gives the facts of the runner. The route runs one time. */
export function routedFacts(input: LayoutInput, output: PackOutput, router: string, id: string): LayoutFacts {
  const packed = packedInput(input, output, id);
  const graph = inputGraph(packed.input as unknown as Parameters<typeof inputGraph>[0]);
  return layoutFacts(input, packed, output, routerOf(routerEntryOf(router)).route(graph));
}

/** This function gives the values of the pick levels of the facts of a layout, in the headline cell. */
export function coValues(facts: Pick<LayoutFacts, "measures" | "hard">): Record<string, number> {
  return pickValues(facts as unknown as Parameters<typeof pickValues>[0], HEADLINE.rule, HEADLINE.cap);
}

/** This function runs one base and its arms on one input. The first row is the base. */
export function coRows(input: LayoutInput, base: CoBase, arms: readonly CoArm[], steps: number): CoRow[] {
  const start = packEntry(base.pack, packInputOf(input, { links: readsLinks(base.pack) }), input.seed ?? 0);
  const first = routedFacts(input, start, base.router, BASE_ARM);
  const before = coValues(first);
  const rowOf = (arm: string, facts: LayoutFacts): CoRow => {
    const values = coValues(facts);
    return {
      input: input.id,
      family: input.family ?? input.id,
      base: base.id,
      arm,
      hard: values["hard"]!,
      measures: Object.fromEntries(CO_MEASURES.flatMap((m) => (facts.measures[m] === undefined ? [] : [[m, facts.measures[m]]]))),
      ...(arm === BASE_ARM ? {} : { verdict: lexicographic(values, before, PICK_LEVELS) }),
      hash: facts.hash,
    };
  };
  return [
    rowOf(BASE_ARM, first),
    ...arms.map((arm) => {
      const own = arm.inputOf?.(input) ?? input;
      const give = arm.run({ input: own, start, pack: base.pack, router: base.router, steps, routed: first });
      return rowOf(arm.id, "facts" in give ? give.facts : routedFacts(own, give.output, base.router, arm.id));
    }),
  ];
}

/** The mean of a measure of an arm against its base: the geometric mean ratio over the families, with its 95 % interval. */
export interface CoRatio {
  readonly ratio: number;
  readonly low: number;
  readonly high: number;
  /** The count of the families with a value above 0 in both layouts. */
  readonly families: number;
}

/** The result of one arm of one base. */
export interface CoResult {
  readonly base: string;
  readonly arm: string;
  readonly inputs: number;
  /** The count of the inputs by their verdict. */
  readonly better: number;
  readonly worse: number;
  readonly tie: number;
  /** The families where the arm wins on more inputs than it loses, and the families of the other kind. */
  readonly wins: number;
  readonly losses: number;
  /** The p value of the two-sided sign test on the families, and its value after the correction of Holm over all the results. */
  readonly p: number;
  readonly pHolm: number;
  /** The hard breaks of the base and of the arm over the inputs. */
  readonly hard: readonly [number, number];
  /**
   * The inputs where the gaps of the arm vary less than the gaps of the base (`pack.balance.gapCv`), and where they vary more.
   * This measure has no ratio, because the base is 0 on an even row.
   */
  readonly gaps: readonly [number, number];
  readonly ratios: Readonly<Record<string, CoRatio>>;
}

/** The measures that get a ratio. A ratio of a count has no meaning at 0, so a family with a 0 in one of the two layouts does not count. */
const RATIO_MEASURES = ["joint.fill", "joint.route.length", "route.crossings.pairs", "route.turn.mean"] as const;

/** The smallest change of the variation of the gaps that counts. The variation of an even row is 0, but rounding gives a value near `1e-16`. */
const GAP_CHANGE = 1e-9;

/** This function gives the results of the rows, one for each base and arm, in the order of the rows. `seed` is the seed of the intervals. */
export function coResults(rows: readonly CoRow[], seed = 1): CoResult[] {
  const bases = new Map(rows.filter((r) => r.arm === BASE_ARM).map((r) => [`${r.base}\n${r.input}`, r]));
  const groups = Map.groupBy(rows.filter((r) => r.arm !== BASE_ARM), (r) => `${r.base}\n${r.arm}`);
  const results = [...groups.values()].map((group) => {
    const families = [...Map.groupBy(group, (r) => r.family).values()];
    const lead = families.map((f) => f.filter((r) => r.verdict === "better").length - f.filter((r) => r.verdict === "worse").length);
    const wins = lead.filter((d) => d > 0).length;
    const losses = lead.filter((d) => d < 0).length;
    const count = (v: CoRow["verdict"]): number => group.filter((r) => r.verdict === v).length;
    const baseOf = (r: CoRow): CoRow => bases.get(`${r.base}\n${r.input}`)!;
    const ratios: Record<string, CoRatio> = {};
    for (const measure of RATIO_MEASURES) {
      const logs = families.flatMap((f) => {
        const values = f.flatMap((r) => {
          const [a, b] = [r.measures[measure] ?? 0, baseOf(r).measures[measure] ?? 0];
          return a > 0 && b > 0 ? [Math.log(a / b)] : [];
        });
        return values.length === 0 ? [] : [mean(values)];
      });
      if (logs.length < 2) continue;
      const interval = bootstrap(logs, (sample) => mean(sample), { seed });
      ratios[measure] = { ratio: Math.exp(mean(logs)), low: Math.exp(interval.low), high: Math.exp(interval.high), families: logs.length };
    }
    const gapChange = group.map((r) => (r.measures["pack.balance.gapCv"] ?? 0) - (baseOf(r).measures["pack.balance.gapCv"] ?? 0));
    const sum = (values: readonly number[]): number => values.reduce((s, v) => s + v, 0);
    return {
      base: group[0]!.base,
      arm: group[0]!.arm,
      inputs: group.length,
      better: count("better"),
      worse: count("worse"),
      tie: count("tie"),
      wins,
      losses,
      p: signTest(wins, losses, 2),
      hard: [sum(group.map((r) => baseOf(r).hard)), sum(group.map((r) => r.hard))] as const,
      gaps: [gapChange.filter((d) => d < -GAP_CHANGE).length, gapChange.filter((d) => d > GAP_CHANGE).length] as const,
      ratios,
    };
  });
  const corrected = holm(results.map((r) => r.p));
  return results.map(({ p, ...r }, i) => ({ ...r, p, pHolm: corrected[i]!.adjusted }));
}
