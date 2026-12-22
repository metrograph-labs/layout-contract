// The claim of a win on `route.crossings`, read with its partners and by the key of the edges (docs/JOINT-BENCH.md, "The claim on crossings").
// A router that lays its routes on top of each other has few ink crossings, because the routes on one line do not cross. So the count alone tells nothing across routers that share segments.
// `checkMeasures` of rigor-bench reads two control routers that share all that they can. A win counts alone only for a router that beats both controls on the measure.
import type { LayoutRecord } from "@mark1russell7/layout-contract";
import { checkMeasures, winClaim, type MeasureChecks, type MeasureRow, type MeasureRule } from "@mark1russell7/rigor-bench";
import { median } from "@mark1russell7/rigor-statistics";
import { edgeKeyOfCell } from "./corpus.ts";

/** The measure of the claim: the ink crossings of the routes. */
export const CROSSINGS = "route.crossings";

/** The partners of `CROSSINGS`: the crossings between pairs of routes, and the most routes on one piece of a line. An overlap does not lower them. */
export const CROSSINGS_PARTNERS: readonly string[] = Object.freeze(["route.crossings.pairs", "route.overlap.peak"]);

/** The controls of `CROSSINGS`: two routers of `highways` that share all that they can. `one-trunk` has one trunk, and `perimeter` has one ring around the boxes. */
export const SHARE_CONTROLS: readonly string[] = Object.freeze(["one-trunk", "perimeter"]);

/** The control of the partners: the router `straight`, which goes through the boxes and shares no segment. */
export const NO_SHARE_CONTROL = "straight";

/** The rules of the check. Each control wins its measure by one trick, and it is to lose a partner. */
export const CROSSINGS_RULES: readonly MeasureRule[] = Object.freeze([
  { measure: CROSSINGS, sense: "lower", controls: SHARE_CONTROLS, partners: CROSSINGS_PARTNERS },
  ...CROSSINGS_PARTNERS.map((measure): MeasureRule => ({ measure, sense: "lower", controls: [NO_SHARE_CONTROL], partners: [CROSSINGS] })),
]);

/** The date of the rules. `checkMeasures` needs a date for a measure with no control. Each rule has a control, so the date changes no result. */
const RULES_DATE = "2026-12-22";

/** The measures of the check, with the measure that tells that a value is a sample. */
const ESTIMATED: Readonly<Record<string, string>> = Object.freeze({ [CROSSINGS]: "route.crossings.estimated", "route.crossings.pairs": "route.crossings.pairs.estimated" });

/** The input facts that the claim reads. */
export interface ClaimInput {
  readonly id: string;
  readonly cell: Readonly<Record<string, unknown>>;
}

/** The medians and the claim of one router. */
export interface CrossingsRow {
  readonly router: string;
  /** The count of the inputs where the router has a full count of the crossings. */
  readonly inputs: number;
  /** The median of `route.crossings`, `route.crossings.pairs` and `route.overlap.peak` over these inputs. */
  readonly crossings: number;
  readonly pairs: number;
  readonly peak: number;
  /** This value is true only when the router beats each control on `route.crossings`. Else a page shows the partners beside the count. */
  readonly alone: boolean;
  /** This value is true when the router does not beat a control on the crossings, and beats it on no partner. */
  readonly likeControl: boolean;
}

/** The read of the crossings over the inputs of one edge key, or over all inputs. */
export interface CrossingsScope {
  /** `all`, or a value of `edgeKey`. */
  readonly edgeKey: string;
  readonly inputs: number;
  /** The routers without the controls, with the fewest median crossings first. */
  readonly rows: readonly CrossingsRow[];
  /** The control routers of the crossings, in the same form. A control has no claim, so `alone` is false. */
  readonly controls: readonly Omit<CrossingsRow, "alone" | "likeControl">[];
  /** The findings of `checkMeasures`, in plain words. */
  readonly findings: readonly string[];
}

/** The read of the crossings of a run. */
export interface CrossingsReport {
  /** The pack entry of the read. One pack entry gives one value for each router and input, so no input counts two times. */
  readonly pack: string;
  /** The names of the control routers of the crossings. */
  readonly controls: readonly string[];
  readonly scopes: readonly CrossingsScope[];
}

/** This function gives the pack and the router of a record, or `undefined` for a record that is not a plain pair. A lane pair changes the packed boxes, so it is not a plain pair. */
function pairOf(record: LayoutRecord): { readonly pack: string; readonly router: string } | undefined {
  const { pack, router } = record.options as { readonly pack?: unknown; readonly router?: unknown };
  return typeof pack === "string" && typeof router === "string" && record.strategy === `${pack}+${router}` ? { pack, router } : undefined;
}

/** This function gives the rows of one record. A record without a value, or with a sample, gives a censored row, so no test reads it. */
function rowsOf(record: LayoutRecord, router: string): MeasureRow[] {
  return CROSSINGS_RULES.map(({ measure }) => {
    const value = record.measures[measure];
    const read = record.skipped === undefined && typeof value === "number" && Number.isFinite(value) && (record.measures[ESTIMATED[measure] ?? ""] ?? 0) === 0;
    return { measure, group: router, key: record.input, ...(read ? { value } : { value: 0, censored: true }) };
  });
}

/** This function gives the medians of one router. A router with no full count has no medians. */
function mediansOf(router: string, own: readonly MeasureRow[]): Omit<CrossingsRow, "alone" | "likeControl"> | undefined {
  const values = (measure: string): number[] => own.filter((r) => r.measure === measure && r.censored !== true).map((r) => r.value);
  const [crossings, pairs, peak] = [CROSSINGS, ...CROSSINGS_PARTNERS].map(values) as [number[], number[], number[]];
  if (crossings.length === 0 || pairs.length === 0 || peak.length === 0) return undefined;
  return { router, inputs: crossings.length, crossings: median(crossings), pairs: median(pairs), peak: median(peak) };
}

/** This function reads one scope. */
function scopeOf(edgeKey: string, rows: readonly MeasureRow[]): CrossingsScope {
  const check: MeasureChecks = checkMeasures(rows, { rules: CROSSINGS_RULES, controls: [...SHARE_CONTROLS, NO_SHARE_CONTROL], asOf: RULES_DATE });
  const byRouter = new Map<string, MeasureRow[]>();
  for (const r of rows) {
    const own = byRouter.get(r.group) ?? [];
    own.push(r);
    byRouter.set(r.group, own);
  }
  const medians = [...byRouter].flatMap(([router, own]) => mediansOf(router, own) ?? []);
  const real = medians.filter((m) => m.router !== NO_SHARE_CONTROL && !SHARE_CONTROLS.includes(m.router));
  return {
    edgeKey,
    inputs: new Set(rows.map((r) => r.key)).size,
    rows: real
      .map((m): CrossingsRow => {
        const claim = winClaim(check, CROSSINGS, m.router);
        return { ...m, alone: claim.alone, likeControl: claim.likeControl };
      })
      .sort((a, b) => a.crossings - b.crossings || a.pairs - b.pairs || (a.router < b.router ? -1 : 1)),
    controls: medians.filter((m) => SHARE_CONTROLS.includes(m.router)),
    findings: check.findings.map((f) => f.text),
  };
}

/**
 * This function reads the crossings of each router of a run against the control routers, over all inputs and then apart for each edge key.
 * It uses one pack entry: the entry with the most inputs where both controls have a record, and the first name of equal entries. It is `undefined` for a run with no such entry.
 * Each scope is one call of `checkMeasures`, with its own Holm families. The seeds of one spec are not independent draws, so a result is about these inputs.
 */
export function crossingsReport(records: readonly LayoutRecord[], inputs: readonly ClaimInput[]): CrossingsReport | undefined {
  const keyOf = new Map(inputs.map((i) => [i.id, edgeKeyOfCell(i.cell)]));
  const known = records.flatMap((record) => {
    const pair = pairOf(record);
    return pair === undefined || !keyOf.has(record.input) ? [] : [{ record, ...pair }];
  });
  // The inputs of each pack entry with a full count of each control.
  const seen = new Map<string, Map<string, number>>();
  for (const { record, pack, router } of known) {
    if (!SHARE_CONTROLS.includes(router) || record.skipped !== undefined) continue;
    const of = seen.get(pack) ?? new Map<string, number>();
    of.set(record.input, (of.get(record.input) ?? 0) + 1);
    seen.set(pack, of);
  }
  const both = [...seen].map(([pack, of]) => ({ pack, n: [...of.values()].filter((n) => n === SHARE_CONTROLS.length).length })).filter((p) => p.n > 0);
  const pack = both.sort((a, b) => b.n - a.n || (a.pack < b.pack ? -1 : 1))[0]?.pack;
  if (pack === undefined) return undefined;
  const rows = known.filter((k) => k.pack === pack).flatMap(({ record, router }) => rowsOf(record, router));
  const keys = [...new Set(rows.map((r) => keyOf.get(r.key)!))].sort();
  return { pack, controls: SHARE_CONTROLS, scopes: [scopeOf("all", rows), ...keys.map((key) => scopeOf(key, rows.filter((r) => keyOf.get(r.key) === key)))] };
}
