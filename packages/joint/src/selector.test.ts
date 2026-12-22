import type { LayoutInput } from "@mark1russell7/layout-contract";
import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import type { JointManifest } from "./corpus.ts";
import type { SweepState } from "./night.ts";
import { fitSelector, greedyMembers, learnSelector, nightSelector, pickMember, readSelector, SELECTOR_FEATURES, type SelectorData, selectConfig, selectorData, selectorFeatures, selectorLine } from "./selector.ts";

const box = (id: string, w: number, h: number, more: object = {}) => ({ id, w, h, ...more });
const input = (more: object): LayoutInput => ({ schema: "layout-input/1", id: "i", boxes: [box("a", 10, 10), box("b", 10, 10)], container: { fixed: "none" }, ...more }) as unknown as LayoutInput;
const named = (i: LayoutInput) => Object.fromEntries(selectorFeatures(i).map((v, f) => [SELECTOR_FEATURES[f], v]));
const OPTIONS = { sequential: "seq", incumbent: "inc", repeats: 3 };
const ABOUT = { epoch: "e", night: "2026-12-21" };

/** This function gives data with 40 specs of 2 inputs. The config "low" is best below the middle of the first feature, and "high" is best above it. `mixed` moves the features to other specs. */
function planted(mixed = false): SelectorData {
  const rng = random(5);
  const at = Array.from({ length: 40 }, (_, s) => s / 40);
  const seen = mixed ? rng.shuffle(at) : at;
  return {
    configs: ["high", "inc", "low", "seq"],
    rows: at.flatMap((x, s) => [1, 2].map((seed) => ({ input: `t/k.${s}/s${seed}`, spec: `t/k.${s}`, features: [seen[s]!, 1, rng.next()], scores: [x > 0.5 ? 0.8 : 0.4, 0.5, x > 0.5 ? 0.4 : 0.8, 0.3] }))),
  };
}

describe("the features", () => {
  it("tell the counts, the sizes, the gap, the container and the graph", () => {
    const f = named(input({ boxes: [box("a", 40, 10), box("b", 10, 40, { parent: "a" }), box("c", 20, 20), box("d", 20, 20)], gap: 5, edges: [{ id: "1", source: "a", target: "b", sourcePort: "p" }, { id: "2", source: "a", target: "c" }], container: { fixed: "size", w: 80, h: 40 }, obstacles: [{ id: "o" }] }));
    expect(f).toEqual({ boxes: 2, density: Math.log2(1.5), obstacles: 1, spread: 0, aspect: 1, gap: 0.25, fixed: 2, shape: 0, nested: 0.25, ports: 0.25, hub: 1, load: 0.5 });
    expect(named(input({ container: { fixed: "width", w: 50, shape: { kind: "circle" } } }))).toMatchObject({ fixed: 1, shape: 1, load: 0, density: 0, ports: 0, hub: 0 });
  });

  it("are finite for an input with no boxes, one box and boxes with no area", () => {
    for (const boxes of [[], [box("a", 5, 5)], [box("a", 0, 0), box("b", 0, 3)]]) expect(selectorFeatures(input({ boxes })).every(Number.isFinite)).toBe(true);
    expect(selectorFeatures(input({}))).toHaveLength(SELECTOR_FEATURES.length);
  });
});

describe("the learner", () => {
  it("takes the best single config first, and then the config that adds most", () => {
    const rows = [[0.5, 0.9, 0.1], [0.5, 0, 0.45], [0.5, 0, 0.6]].map((scores, i) => ({ input: String(i), spec: String(i), features: [i], scores }));
    expect(greedyMembers(rows, 2)).toEqual([0, 1]);
    expect(greedyMembers(rows, 9)).toHaveLength(3);
  });

  it("finds a planted rule, and picks the config from the features of an input", () => {
    const selector = learnSelector(planted());
    expect(selector.ids.slice(0, 2).sort()).toEqual(["high", "low"]);
    expect(selector.ids[pickMember(selector, [0.95, 1, 0.5])]).toBe("high");
    expect(selector.ids[pickMember(selector, [0.05, 1, 0.5])]).toBe("low");
  });

  it("keeps the best single config when one config is best on each input", () => {
    const data = planted();
    const one = { ...data, rows: data.rows.map((r) => ({ ...r, scores: [0.4, 0.9, 0.4, 0.3] })) };
    const selector = learnSelector(one);
    expect(selector.ids).toEqual(["inc"]);
    expect(selectConfig(selector, input({}))).toBe("inc");
  });

  it("is the same after a trip through JSON, also with a feature of one value", () => {
    const selector = fitSelector(planted(), { members: 2, k: 5, shrink: 5 });
    const copy = JSON.parse(JSON.stringify(selector)) as typeof selector;
    for (let x = 0; x < 1; x += 0.07) expect(pickMember(copy, [x, 3, 0.2])).toBe(pickMember(selector, [x, 3, 0.2]));
  });

  it("refuses data with no row", () => {
    expect(() => fitSelector({ configs: ["a"], rows: [] }, { members: 1, k: 1, shrink: 0 })).toThrow(RangeError);
  });
});

describe("the read on held-out specs", () => {
  it("gives a gain over each reference for a planted rule", () => {
    const read = readSelector(planted(), ABOUT, undefined, OPTIONS);
    expect(read).toMatchObject({ schema: "pair-selector/1", inputs: 80, specs: 40, configs: 4, best: 0.8, misses: { selector: 0, single: 0, best: 0 } });
    expect(read.closed).toBeGreaterThan(0.7);
    for (const g of read.gains) {
      expect(g.low, g.reference).toBeGreaterThan(0);
      expect(g.adjusted, g.reference).toBeLessThan(0.05);
    }
    expect(read.learned.picks.reduce((a, b) => a + b, 0)).toBe(80);
    expect(readSelector(planted(), ABOUT, undefined, OPTIONS)).toEqual(read);
  });

  it("gives no gain over the best single config when the features come from other specs", () => {
    const single = readSelector(planted(true), ABOUT, undefined, OPTIONS).gains.find((g) => g.reference === "single")!;
    expect(single.low).toBeLessThanOrEqual(0);
  });

  it("refuses data with no reference config", () => {
    expect(() => readSelector(planted(), ABOUT, undefined, { ...OPTIONS, incumbent: "x" })).toThrow('the reference config "x" has no value');
  });

  it("reads the state of a night with no stress input, and an error does not stop the night", () => {
    const data = planted();
    const ids = [...data.rows.map((r) => r.input), "t/k.stress/s1"];
    const state = {
      epoch: "e",
      inputs: ids,
      configs: Object.fromEntries([...data.configs, "part"].map((id) => [id, {}])),
      values: { ...Object.fromEntries(data.configs.map((id, c) => [id, [...data.rows.map((r) => r.scores[c]!), null]])), part: [null] },
      nights: [{ date: "2026-12-21" }],
    } as unknown as SweepState;
    const manifest = { inputs: ids.map((id) => ({ id, ...(id.includes("stress") ? { stress: true } : {}) })) } as unknown as Pick<JointManifest, "inputs">;
    const inputs = ids.map((id, i) => ({ ...input({ boxes: Array.from({ length: 1 + i }, (_, k) => box(String(k), 5, 5)) }), id }));
    const read = selectorData(state, manifest, inputs);
    expect(read.configs).toEqual(data.configs);
    expect(read.rows).toHaveLength(80);
    const none = nightSelector({ state: { ...state, values: {} }, manifest, inputs }, OPTIONS);
    expect(none).toEqual({ line: "Selector: no read of this night. readSelector: 0 configs have a value on each headline input. A selector needs 2 or more." });
    expect(selectorLine(readSelector(data, ABOUT, undefined, OPTIONS))).toMatch(/^Selector: held-out score 0\.\d{3}, \+0\.\d{3} \[.*over the best single config\. It closes \d+ % /);
  });
});
