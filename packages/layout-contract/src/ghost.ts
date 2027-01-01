// The ghost edges: weighted invisible edges that a rule gives, for example "boxes of one collection are near each other" (`docs/OBJECTIVE-FAMILIES.md`).
import { type LayoutBox, type LayoutInput, packLinks, type PackLink } from "./input.ts";

/** A rule that pulls boxes together. It is data, so a page or a file can hold it. */
export type AttractRule =
  | {
      readonly id: string;
      /** The pull of the rule on each of its boxes. The pull of one edge is 1. */
      readonly weight: number;
      /** The boxes with the same value of this field pull each other: `group`, `parent` or a key of `data`, for example `type`. */
      readonly same: string;
    }
  | {
      readonly id: string;
      readonly weight: number;
      /** A declared relation: each pair of box ids. A pair with an id that is not in the input has no effect. */
      readonly pairs: readonly { readonly a: string; readonly b: string }[];
    };

/** One invisible edge. No router draws it. */
export interface GhostEdge {
  readonly a: string;
  readonly b: string;
  readonly weight: number;
  /** The id of the rule that gave it. */
  readonly rule: string;
}

/** This function gives the value of a field of a box as a key, or `undefined`. Only a string, a number and a boolean are keys. */
function keyOf(box: LayoutBox, field: string): string | undefined {
  const value = field === "group" ? box.group : field === "parent" ? box.parent : box.data?.[field];
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? `${typeof value}:${value}` : undefined;
}

/**
 * This function gives the ghost edges of some rules on the boxes. The rules compose: each one gives its own edges.
 *
 * - A rule with `same` joins each pair of boxes with one value. In a set of `k` boxes, an edge gets `weight / (k - 1)`. Thus the pull on a box does not grow with the set.
 * - A rule with `pairs` joins each pair one time, with the full weight.
 *
 * It throws a `RangeError` for two rules with one id, and for a weight that is not a finite number above 0.
 */
export function ghostEdges(boxes: readonly LayoutBox[], rules: readonly AttractRule[]): GhostEdge[] {
  if (new Set(rules.map((r) => r.id)).size !== rules.length) throw new RangeError("ghostEdges: two rules have the same id.");
  const order = new Map(boxes.map((b, i) => [b.id, i]));
  const out: GhostEdge[] = [];
  for (const rule of rules) {
    if (!(rule.weight > 0 && Number.isFinite(rule.weight))) throw new RangeError(`ghostEdges: the weight of the rule "${rule.id}" is not a finite number above 0.`);
    if ("pairs" in rule) {
      const seen = new Set<string>();
      for (const { a, b } of rule.pairs) {
        const [i, j] = [order.get(a), order.get(b)];
        if (i === undefined || j === undefined || i === j) continue;
        const key = `${Math.min(i, j)} ${Math.max(i, j)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ a: boxes[Math.min(i, j)]!.id, b: boxes[Math.max(i, j)]!.id, weight: rule.weight, rule: rule.id });
      }
      continue;
    }
    const sets = new Map<string, string[]>();
    for (const box of boxes) {
      const key = keyOf(box, rule.same);
      if (key === undefined) continue;
      const set = sets.get(key);
      if (set === undefined) sets.set(key, [box.id]);
      else set.push(box.id);
    }
    for (const set of sets.values()) set.forEach((a, i) => set.slice(i + 1).forEach((b) => out.push({ a, b, weight: rule.weight / (set.length - 1), rule: rule.id })));
  }
  return out;
}

/**
 * This function gives the links of the edges of an input together with the ghost edges, for `PackInput.links`. A graph order of a packer then reads the rules.
 * The weights of one pair add up. The list has the order and the form of `packLinks`, and without a rule it is `packLinks(input)`.
 */
export function ghostLinks(input: LayoutInput, rules: readonly AttractRule[]): PackLink[] {
  const index = new Map(input.boxes.map((b, i) => [b.id, i]));
  const links = new Map(packLinks(input).map((l) => [`${l.a} ${l.b}`, l]));
  for (const g of ghostEdges(input.boxes, rules)) {
    const [a, b] = [index.get(g.a)!, index.get(g.b)!];
    const key = `${a} ${b}`;
    const old = links.get(key);
    links.set(key, { a, b, weight: g.weight + (old === undefined ? 0 : (old.weight ?? 1)) });
  }
  return [...links.values()].sort((x, y) => x.a - y.a || x.b - y.b);
}

/**
 * This function gives the group of each edge under one rule, by the id of the edge. A bundle can then keep the edges of two groups apart.
 *
 * - With `same`, an edge between two boxes of one set has the group of that set. An edge between two sets has the group of that pair of sets, in each direction.
 * - With `pairs`, an edge between two boxes of a declared pair has the group of the rule.
 *
 * Each other edge has no group and is not in the result. An example is an edge with an end that has no value.
 */
export function edgeGroups(input: LayoutInput, rule: AttractRule): Map<string, string> {
  const boxes = new Map(input.boxes.map((b) => [b.id, b]));
  const pairOf = (a: string, b: string): string => JSON.stringify(a < b ? [a, b] : [b, a]);
  const declared = "pairs" in rule ? new Set(rule.pairs.map(({ a, b }) => pairOf(a, b))) : undefined;
  const out = new Map<string, string>();
  for (const { id, source, target } of input.edges ?? []) {
    const [s, t] = [boxes.get(source), boxes.get(target)];
    if (s === undefined || t === undefined) continue;
    if ("pairs" in rule) {
      if (declared!.has(pairOf(source, target))) out.set(id, rule.id);
      continue;
    }
    const [a, b] = [keyOf(s, rule.same), keyOf(t, rule.same)];
    if (a !== undefined && b !== undefined) out.set(id, a === b ? a : pairOf(a, b));
  }
  return out;
}

/**
 * This function gives the input with the group of each edge under one rule (`edgeGroups`) in `data.collection`, the field that a router reads.
 * The rule replaces the collection of each edge, so an edge with no group has no collection. The boxes and the other data stay.
 */
export function withEdgeGroups(input: LayoutInput, rule: AttractRule): LayoutInput {
  if (input.edges === undefined) return input;
  const groups = edgeGroups(input, rule);
  return {
    ...input,
    edges: input.edges.map((edge) => {
      const { data, ...plain } = edge;
      const { collection: _old, ...rest } = data ?? {};
      const group = groups.get(edge.id);
      const next = group === undefined ? rest : { ...rest, collection: group };
      return Object.keys(next).length === 0 ? plain : { ...plain, data: next };
    }),
  };
}
