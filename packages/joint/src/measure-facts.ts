// The noise and the cost of the measures of the two engines, for the measure survey. The engines declare the unit, the direction and the range.
// `docs/MEASURE-REGISTRY.md` gives the source of these facts. An engine that declares its own noise and cost makes its rows here unnecessary.
import type { SurveyMeasure } from "@mark1russell7/layout-contract";

/** The facts of one measure of an engine: the noise, and the cost of one read. The cost does not include a second run of the engine. */
export interface MeasureFacts {
  readonly noise: NonNullable<SurveyMeasure["noise"]>;
  readonly cost: NonNullable<SurveyMeasure["cost"]>;
}

const exact = (cost: string): MeasureFacts => ({ noise: "exact", cost });
const sampled = (cost: string): MeasureFacts => ({ noise: "sampled", cost });
const timed = (cost: string): MeasureFacts => ({ noise: "timed", cost });

/** The facts of the packing measures: first the ids with facts of their own, then the families. */
const PACKING: { readonly ids: Readonly<Record<string, MeasureFacts>>; readonly families: Readonly<Record<string, MeasureFacts>> } = {
  ids: {
    "pack.order.inversions": exact("n^2"),
    "pack.search.ms": timed("1"),
    "pack.stability.q95": exact("n log n"),
  },
  families: {
    aspect: exact("n"),
    balance: exact("n log n"),
    bound: exact("n"),
    density: exact("n"),
    determinism: exact("n"),
    order: exact("n log n"),
    overflow: exact("n log n"),
    raggedness: exact("n log n"),
    speed: exact("1"),
    stability: exact("n"),
  },
};

const families = (ids: string, facts: MeasureFacts): Record<string, MeasureFacts> => Object.fromEntries(ids.split(" ").map((id) => [id, facts]));

/**
 * The facts of the highways measures. A family is the id of the measure in the measure notes of highways, and the cost is the cost class of the notes.
 * A family is `sampled` when a seed decides a part of its value. The seed selects a sample, an order, an edit or a second run.
 */
const HIGHWAYS: typeof PACKING = {
  ids: {
    // The flags of an estimate and the ink are not an estimate.
    "route.crossings.estimated": exact("p"),
    "route.crossings.pairs.estimated": exact("p"),
    "route.crossings.pairs.contact-sampled": exact("p"),
    "route.ink": exact("p log p"),
  },
  families: {
    ...families("R3 R4 R5 R6 R7 R10 R13 R14 R15 R17 B2 B3 B6 B8 B13 C1 C2 C3 C4 C5 C6 C10 C11 M1 W4 W6 P2", exact("p")),
    ...families("R8 R9 R12 R16 C7 M4 W5", exact("n + p log p")),
    ...families("R11 R18 B1 B5 B7 B11 C9 P3", exact("p log p")),
    ...families("B5b B9 C8 P1", exact("p^2")),
    ...families("B10", exact("1")),
    ...families("W1", exact("e^3 + p")),
    ...families("H3", exact("n^2 + p^2")),
    ...families("M2 G5", exact("n log n")),
    ...families("M3", exact("n")),
    ...families("M5", exact("n log n")),
    ...families("G1 G2 G8 Z1 Z2 Z5 Z6 P4 W7", exact("n + e")),
    ...families("G4 G6 Z4 Z7", exact("n")),
    ...families("Z3", exact("n + e log e")),
    ...families("R1 R2", sampled("p log p + p^2")),
    ...families("B4", sampled("n^2 + p")),
    ...families("G7", sampled("n^2")),
    ...families("G9", sampled("n")),
    ...families("Z8", sampled("n log n")),
    ...families("W3", sampled("e")),
    ...families("Z9 Z10 Z11 Z11b Z12", sampled("p^2")),
    ...families("Z13", sampled("e")),
  },
};

const ENGINES: Readonly<Record<string, typeof PACKING>> = { "@mark1russell7/packing": PACKING, "@mark1russell7/highways": HIGHWAYS };

/** This function gives the facts of a measure of an engine. Without a row for the id or for the family, it gives `undefined`. */
export function measureFacts(source: string, id: string, family: string | undefined): MeasureFacts | undefined {
  const table = Object.hasOwn(ENGINES, source) ? ENGINES[source]! : undefined;
  if (table === undefined) return undefined;
  if (Object.hasOwn(table.ids, id)) return table.ids[id];
  return family !== undefined && Object.hasOwn(table.families, family) ? table.families[family] : undefined;
}
