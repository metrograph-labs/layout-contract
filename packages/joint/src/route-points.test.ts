// The routers of the joint runner as points of `routeSpace` (roadmap item L34). Each point has the routes of its router on a small set of inputs of `joint-v1`.
import { readFileSync } from "node:fs";
import { configOfMember, inputGraph, MEMBER_FORMS, MEMBER_MISFITS, OPT_IN_STRATEGIES, type Result, ROUTE_SPACE_MISFITS, routeConfig, routeSpace } from "@mark1russell7/highways";
import { applyPack, checkConfig, type LayoutInput, type StrategyConfig, type StrategySpace } from "@mark1russell7/layout-contract";
import { packWith, UnsupportedCell } from "@mark1russell7/packing";
import { describe, expect, it } from "vitest";
import { jointInput, jointSpecs, SET } from "./corpus.ts";
import { coverRouters } from "./cover.ts";
import { PACK_ENTRIES, packInputOf, PORTFOLIO_ROUTER, routeHash, routerEntryOf, routerOf, ROUTERS } from "./runner.ts";

/** The strategy space of `highways`, with the type of `layout-contract`. */
const SPACE = routeSpace as unknown as StrategySpace;

/**
 * The router entries of `KEYED_STRATEGIES` that `routeSpace` of `highways` 0.24.0 does not name (L129, L163).
 * The cover races them, but this test cannot compare a point with them. `ROUTE_SPACE_MISFITS` of `highways` gives the reason of each one.
 * Since `highways` 0.15.1, `BASELINE_STRATEGIES` has the routers `one-trunk` and `perimeter`. `routeSpace` does not name them.
 */
const UNNAMED_ROUTERS: readonly string[] = ["angle-cross", "border-walk", "branched", "colonies", "drainage", "image", "one-trunk", "perimeter", "rip-up", "stress", "vascular"];

/** The largest count of boxes of an input of the set. */
const MAX_BOXES = 30;

/** The graph type of `highways`, as `inputGraph` gives it. */
type Graph = ReturnType<typeof inputGraph>;

/** This function gives the first input of each container kind and obstacle case, with at most `MAX_BOXES` boxes. Each input is the first seed of its spec. */
function testInputs(): LayoutInput[] {
  const picks = new Map<string, LayoutInput>();
  for (const spec of jointSpecs(SET)) {
    const { input } = jointInput(spec, spec.seeds[0]!, SET);
    if (input.boxes.length > MAX_BOXES) continue;
    const pack = packInputOf(input);
    const key = `${pack.container.fixed}/${(pack.obstacles?.length ?? 0) > 0}`;
    if (!picks.has(key)) picks.set(key, input);
  }
  return [...picks.values()];
}

/** This function packs an input with the first pack entry that supports it, and gives the graph of the placed boxes. */
function graphOf(input: LayoutInput): Graph {
  const pack = packInputOf(input);
  for (const entry of PACK_ENTRIES) {
    try {
      const packed = applyPack(input, packWith(entry.strategy, pack, entry.options, input.seed ?? 0));
      return inputGraph(packed as unknown as Parameters<typeof inputGraph>[0]);
    } catch (error) {
      if (!(error instanceof UnsupportedCell)) throw error;
    }
  }
  throw new RangeError(`No pack entry supports the input ${input.id}.`);
}

/** This function gives the hash of the routes of a run, or the message of its error. A point and its router have one of them. */
function hashOf(run: () => Result): string {
  try {
    return routeHash(run());
  } catch (error) {
    return `error: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/** This function gives the point of a router of the cover: its named point, or the point of its member form. A router with no point gives `undefined`. */
function pointOfRouter(id: string): StrategyConfig | undefined {
  const named = SPACE.named?.[id];
  if (named !== undefined) return named;
  if (MEMBER_FORMS[id] === undefined) return undefined;
  const member = configOfMember(id);
  return member.ok ? member.config : undefined;
}

describe("the routers of the cover as points of routeSpace", () => {
  const all = [...ROUTERS, ...coverRouters()];
  const routers = all.filter((id) => SPACE.named?.[id] !== undefined);
  const members = all.filter((id) => SPACE.named?.[id] === undefined && pointOfRouter(id) !== undefined);
  const inputs = testInputs();

  it("has a point for each router, apart from the closed list of routers with no point", () => {
    // `configOfMember` of `highways` gives the point of a member form. `docs/STRATEGY-SPACE.md` gives the gap of the other routers.
    const others = all.filter((id) => pointOfRouter(id) === undefined);
    // When `highways` names a router of the closed list, remove it from the list. The router `portfolio` is a named point since `highways` 0.23.2.
    expect(others.sort()).toEqual([...UNNAMED_ROUTERS].sort());
    expect(routers).toContain(PORTFOLIO_ROUTER);
    // The cover has each name of the space, so each named router gets a comparison of its routes.
    expect(Object.keys(SPACE.named ?? {}).filter((id) => !routers.includes(id))).toEqual([]);
    expect(MEMBER_MISFITS).toEqual({});
    expect([routers.length, members.length, others.length]).toEqual([96, 74, 11]);
  });

  it("has a point of configOfMember for each opt-in router, and the cover races each one", () => {
    // The list comes from the export of `highways`, so a new opt-in router with no point fails here.
    const optIn = OPT_IN_STRATEGIES.map((s) => s.name).filter((name) => name !== PORTFOLIO_ROUTER);
    expect(optIn.length).toBeGreaterThan(10);
    expect(optIn.filter((name) => !configOfMember(name).ok)).toEqual([]);
    expect(optIn.filter((name) => !routers.includes(name))).toEqual([]);
  });

  it("has a reason of the engine for each router with no point, and the table of the docs has a row for each one", () => {
    expect(Object.keys(ROUTE_SPACE_MISFITS).sort()).toEqual([...UNNAMED_ROUTERS].sort());
    const rows = readFileSync(new URL("../../../docs/STRATEGY-SPACE.md", import.meta.url), "utf8").split("\n").filter((line) => line.startsWith("|"));
    for (const [id, reason] of Object.entries(ROUTE_SPACE_MISFITS)) {
      expect(rows.filter((row) => row.includes(`\`${id}\``) && row.includes(reason.split(".")[0]!)), id).toHaveLength(1);
    }
  });

  it("gives points that pass the checks of routeSpace", () => {
    for (const id of [...routers, ...members]) expect(checkConfig(SPACE, pointOfRouter(id)!), id).toEqual([]);
  });

  it("has an input of each container kind, with and without obstacles", () => {
    expect(inputs).toHaveLength(8);
  });

  it("gives with routeConfig the routes of the router on each input", () => {
    const graphs = inputs.map((input) => ({ id: input.id, graph: graphOf(input) }));
    const routed = new Map<string, number>();
    for (const { id: input, graph } of graphs) {
      for (const id of [...routers, ...members]) {
        const point = pointOfRouter(id)!;
        const want = hashOf(() => routerOf(routerEntryOf(id)).route(graph));
        expect(hashOf(() => routeConfig(graph, point)), `${id} ${input}`).toBe(want);
        if (!want.startsWith("error:")) routed.set(id, (routed.get(id) ?? 0) + 1);
      }
    }
    // A router with an error on each input has no comparison of a hash.
    expect(routers.filter((id) => !routed.has(id))).toEqual([]);
  }, 300_000);
});
