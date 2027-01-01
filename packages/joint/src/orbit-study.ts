// The trial of an orbit: one input drawn with the orbits and without them, on engines that read the box field `orbit` (`docs/OBJECTIVE-FAMILIES.md`, claim O1).
// It does not use Node, and it measures no time.
import { type LayoutInput, type PackOutput, withOrbits } from "@mark1russell7/layout-contract";
import { medianGap } from "@mark1russell7/layout-contract/drawing-measures";
import { median } from "@mark1russell7/rigor-statistics";
import { drawingMeasures } from "./ablation.ts";
import { type PackEntry, packedInput, packEntry, packInputOf, readsLinks, type RouterEntry, routerEntryOf } from "./runner.ts";

/** The router of `highways` that reads the field `orbit`. Its option `orbitCost` with the value 0 ignores the orbits. */
export const ORBIT_ROUTER = "around";

/** The options of `orbitTrial`. */
export interface OrbitTrialOptions {
  /** A pack entry that reads the field `orbit`: an entry of the strategy `maxrects`. */
  readonly pack: PackEntry;
  /** The size of each orbit, as a multiple of the median gap between the placed boxes. */
  readonly share: number;
  /** The hard margin of the router. An orbit that is not larger than this margin is free of lines also without a cost. */
  readonly margin: number;
}

/** One drawing of a trial. */
export interface OrbitDrawing {
  /** The area of the frame of the pack. */
  readonly area: number;
  /** The value of `structure.orbit.boxes`. */
  readonly boxes: number;
  /** The value of `structure.orbit.lines`. */
  readonly lines: number;
  /** The value of `route.ink`. */
  readonly ink: number;
}

/** The two drawings of one input. The orbits are the same in the two, and only `read` has engines that read them. */
export interface OrbitTrial {
  readonly orbit: number;
  readonly ignored: OrbitDrawing;
  readonly read: OrbitDrawing;
}

/**
 * This function draws one input two times: with engines that ignore the orbits, and with engines that read them as a soft cost.
 * The orbit comes from the median gap of the pack without orbits. A box with an orbit of its own keeps it, and the first drawing ignores that orbit too.
 * An input with no gap or with no routes gives `undefined`.
 */
export function orbitTrial(input: LayoutInput, { pack, share, margin }: OrbitTrialOptions): OrbitTrial | undefined {
  const packOf = (from: LayoutInput): PackOutput => packEntry(pack, packInputOf(from, { links: readsLinks(pack) }), input.seed ?? 0);
  const plain = packOf({ ...input, boxes: input.boxes.map(({ orbit: _orbit, ...box }) => box) });
  const orbit = share * medianGap(packedInput(input, plain, "orbit").input.boxes.map((b) => ({ x: b.x!, y: b.y!, w: b.w, h: b.h })));
  if (!(orbit > 0)) return undefined;
  const ringed = withOrbits(input, orbit);
  const router = routerEntryOf(ORBIT_ROUTER);
  const drawingOf = (output: PackOutput, options: RouterEntry["options"]): OrbitDrawing | undefined => {
    const m = drawingMeasures(ringed, output, { ...router, options: { ...router.options, margin, ...options } });
    const [boxes, lines, ink] = [m["structure.orbit.boxes"], m["structure.orbit.lines"], m["route.ink"]];
    return boxes === undefined || lines === undefined || !ink ? undefined : { area: output.size.w * output.size.h, boxes, lines, ink };
  };
  const ignored = drawingOf(plain, { orbitCost: 0 });
  const read = drawingOf(packOf(ringed), {});
  return ignored === undefined || read === undefined ? undefined : { orbit, ignored, read };
}

/** The cut of one intrusion measure over the trials. */
export interface OrbitCut {
  /** The count of the inputs with an intrusion when the engines ignore the orbits. The cut reads only these inputs. */
  readonly inputs: number;
  /** The median share of the intrusion that goes away. With no input, it is `undefined`. */
  readonly cut: number | undefined;
  /** The smallest cut of one input. With no input, it is `undefined`. */
  readonly least: number | undefined;
  /** The count of the inputs with a cut of `ORBIT_CUT` or more. */
  readonly most: number;
}

/** The cut that claim O1 asks for. */
export const ORBIT_CUT = 0.8;

/** The result of some trials: the cost of the orbits and what they clear. */
export interface OrbitSummary {
  readonly inputs: number;
  /** The median growth of the area, as a share. */
  readonly area: number;
  /** The median growth of the drawn line, as a share. */
  readonly ink: number;
  readonly boxes: OrbitCut;
  readonly lines: OrbitCut;
}

/** This function gives the medians over the trials. It throws a `RangeError` for no trial. */
export function orbitSummary(trials: readonly OrbitTrial[]): OrbitSummary {
  if (trials.length === 0) throw new RangeError("orbitSummary: there is no trial.");
  const growth = (of: "area" | "ink"): number => median(trials.map((t) => t.read[of] / t.ignored[of] - 1));
  const cutOf = (of: "boxes" | "lines"): OrbitCut => {
    const cuts = trials.filter((t) => t.ignored[of] > 0).map((t) => 1 - t.read[of] / t.ignored[of]);
    return { inputs: cuts.length, cut: cuts.length === 0 ? undefined : median(cuts), least: cuts.length === 0 ? undefined : Math.min(...cuts), most: cuts.filter((c) => c >= ORBIT_CUT).length };
  };
  return { inputs: trials.length, area: growth("area"), ink: growth("ink"), boxes: cutOf("boxes"), lines: cutOf("lines") };
}
