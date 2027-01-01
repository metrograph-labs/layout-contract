// The joint space of the published spaces of the two engines (roadmap items L34 and L148, `docs/SWEEP.md`): `packSpace` of `packing` and `routeSpace` of `highways`, with the lane options.
// The nights use `JOINT_SPACE` until the switch, and `sweep-space.ts` gives a night the space by its name. This module gives the space and the adapter of the switch, and names each config of the bench that has no point.
import { configId, splitConfig, type StrategyConfig, type StrategySpace } from "@mark1russell7/layout-contract";
import { configOfMember, MEMBER_FORMS, routeDrawSpace, routeSpace } from "@mark1russell7/highways";
import { configOfStrategy, packSpace } from "@mark1russell7/packing";
import { CONFIG_ID_PREFIX, configEntry, PACK_ENTRIES, routeConfigEntry, ROUTERS } from "./runner.ts";
import { JOINT_SPACE, type JointAdapter, jointSpace, PACK_ENGINE, ROUTE_ENGINE, withAdapter } from "./space.ts";

/** The two spaces of the engines, with the type of `layout-contract`. */
const PACK_SPACE = packSpace as unknown as StrategySpace;
const ROUTE_SPACE = routeSpace as unknown as StrategySpace;

/** The part of `routeSpace` that a sample draws from. `ROUTE_SPACE_NOT_DRAWN` of `highways` gives the reason of each router that is left out, for example a control or a router with no time from CI. A config has the same id in the two spaces. */
const ROUTE_DRAW_SPACE = routeDrawSpace as unknown as StrategySpace;

/** The points of the pack entries of the bench in `packSpace`, by the id of the entry. An entry with no point is not in the record. */
export function benchPackPoints(): Readonly<Record<string, StrategyConfig>> {
  return Object.fromEntries(
    PACK_ENTRIES.flatMap((e) => {
      const point = configOfStrategy(e.strategy, e.options);
      return point.ok ? [[e.id, point.config as StrategyConfig]] : [];
    }),
  );
}

/** The points of the routers of the bench in `routeSpace`, by the name of the router. Since `highways` 0.23.2, the router `portfolio` is a point of the stage `combine`. */
export function benchRoutePoints(): Readonly<Record<string, StrategyConfig>> {
  return Object.fromEntries(
    ROUTERS.flatMap((r) => {
      const named = ROUTE_SPACE.named?.[r];
      if (named !== undefined) return [[r, named]];
      const member = MEMBER_FORMS[r] === undefined ? undefined : configOfMember(r);
      return member?.ok === true ? [[r, member.config as StrategyConfig]] : [];
    }),
  );
}

/**
 * This function gives the joint space of the two engine spaces and the lane options.
 * Its routing part is `routeDrawSpace`, so no night draws a control of a screen or a router with no time from CI.
 * Its named configs are the named configs of `JOINT_SPACE` that have a point, with the same names.
 * The space has the adapter `engineAdapter()`, so `configRun` reads its configs with no more argument.
 */
export function engineJointSpace(): StrategySpace {
  return withAdapter(jointSpace({ ...PACK_SPACE, named: benchPackPoints() }, { ...ROUTE_DRAW_SPACE, named: benchRoutePoints() }), engineAdapter());
}

/** This function gives the names of the configs of `JOINT_SPACE` that have no config in the joint space of the engines. A switch runs them as named configs, outside the space. */
export function configsWithNoPoint(space: StrategySpace = engineJointSpace()): readonly string[] {
  return Object.keys(JOINT_SPACE.named ?? {}).filter((name) => space.named?.[name] === undefined);
}

/** This function gives the name of each point by its config id. */
const namesById = (space: StrategySpace, points: Readonly<Record<string, StrategyConfig>>): ReadonlyMap<string, string> => new Map(Object.entries(points).map(([name, c]) => [configId(space, c), name]));

/**
 * This function gives the adapter from the joint space of the engines to the runner.
 *
 * - A config of a bench entry or of a bench router keeps the name of the bench, so its records keep their pair ids.
 * - Each other config gets the id `cfg-<config id>` and an entry with the config (`configEntry` and `routeConfigEntry`).
 */
export function engineAdapter(): JointAdapter {
  const packs = namesById(PACK_SPACE, benchPackPoints());
  const routers = namesById(ROUTE_SPACE, benchRoutePoints());
  const partOf = (config: StrategyConfig, engine: string): StrategyConfig => splitConfig(config, engine);
  const nameOf = (config: StrategyConfig, engine: string, space: StrategySpace, names: ReadonlyMap<string, string>): string => {
    const id = configId(space, partOf(config, engine));
    return names.get(id) ?? `${CONFIG_ID_PREFIX}${id}`;
  };
  const pack = (config: StrategyConfig): string => nameOf(config, PACK_ENGINE, PACK_SPACE, packs);
  const router = (config: StrategyConfig): string => nameOf(config, ROUTE_ENGINE, ROUTE_SPACE, routers);
  return {
    pack,
    router,
    packEntry: (config) => (pack(config).startsWith(CONFIG_ID_PREFIX) ? configEntry(partOf(config, PACK_ENGINE)) : undefined),
    routerEntry: (config) => (router(config).startsWith(CONFIG_ID_PREFIX) ? routeConfigEntry(partOf(config, ROUTE_ENGINE)) : undefined),
  };
}
