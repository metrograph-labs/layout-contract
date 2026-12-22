import { type LayoutRecord, objectiveProblems, rankByObjective } from "@mark1russell7/layout-contract";
import { beforeAll, describe, expect, it } from "vitest";
import manifestText from "../../joint/corpus/joint-v2/corpus.json?raw";
import { buildCatalog } from "./build-catalog.ts";
import { agreementOf, MAX_CHOICES, parseChoices, questionOf, type StoredChoice, weightsOf, withChoice } from "./choices.ts";
import { PRESETS, refOf } from "./inputs.ts";
import { operate } from "./jobs.ts";
import { CHOICE_TERMS, choiceOf, DEFAULT_SPACING, objectiveOf, registryOf, YOURS } from "./objectives.ts";
import type { RankView } from "./protocol.ts";

const catalog = buildCatalog(manifestText, { packing: "test", highways: "test", contract: "test" });
const registry = registryOf(catalog.measures);
const one: StoredChoice = { input: "preset:x", pairs: ["p", "q"], a: { measures: { "joint.fill": 0.5 }, hard: 0 }, b: { measures: { "joint.fill": 0.7 }, hard: 0 }, picked: "b" };

describe("the store of the choices", () => {
  it("reads back what it wrote", () => {
    expect(parseChoices(JSON.stringify([one]))).toEqual([one]);
  });

  it("drops each value of another form, and keeps the good ones", () => {
    for (const text of [null, "", "{", "3", "{}", "null"]) expect(parseChoices(text), String(text)).toEqual([]);
    const bad = [null, 3, {}, { ...one, picked: "c" }, { ...one, pairs: ["p"] }, { ...one, input: 1 }, { ...one, a: { measures: { "joint.fill": "0.5" }, hard: 0 } }, { ...one, b: { measures: {} } }];
    expect(parseChoices(JSON.stringify([...bad, one]))).toEqual([one]);
  });

  it("keeps the newest choices at the limit", () => {
    let list: readonly StoredChoice[] = [];
    for (let i = 0; i < MAX_CHOICES + 2; i++) list = withChoice(list, { ...one, input: String(i) });
    expect([list.length, list[0]!.input, list.at(-1)!.input]).toEqual([MAX_CHOICES, "2", String(MAX_CHOICES + 1)]);
    expect(parseChoices(JSON.stringify([...list, one]))).toHaveLength(MAX_CHOICES);
  });
});

describe("the questions on real pairs", () => {
  const records = new Map<string, LayoutRecord>();
  let ranks: readonly RankView[] = [];
  beforeAll(() => {
    const routers = catalog.routers.slice(0, 6).map((r) => ({ id: r, router: r, options: {} }));
    operate({ type: "run", job: 1, input: refOf(catalog, { kind: "preset", id: PRESETS[0]!.id })!, packs: catalog.benchPacks.slice(0, 8), routers, lanes: [] }, (m) => {
      if (m.type !== "pair") return;
      records.set(m.view.pair, m.record);
      ranks = m.ranks;
    });
  });

  /** This function answers questions as a reader with one hidden objective, and gives the choices. */
  function answer(count: number, hidden: Parameters<typeof rankByObjective>[1]): readonly StoredChoice[] {
    let choices: readonly StoredChoice[] = [];
    for (let input = 0; input < count; input++) {
      const q = questionOf({ input: `input-${input % 4}`, ranks, records, registry }, choices);
      if (q === undefined) continue;
      const [first, second] = rankByObjective([q.left.layout, q.right.layout], hidden, registry);
      const picked = first!.rank === second!.rank ? "tie" : first!.index === 0 ? "a" : "b";
      choices = withChoice(choices, { input: `input-${input % 4}`, pairs: [q.left.pair, q.right.pair], a: q.left.layout, b: q.right.layout, picked });
    }
    return choices;
  }

  it("asks for two different pairs with the lowest hard count, and does not ask two times on one input", () => {
    const least = Math.min(...ranks.filter((r) => r.rank !== undefined).map((r) => r.hard));
    const hard = new Map(ranks.map((r) => [r.pair, r.hard]));
    const choices = answer(24, objectiveOf(choiceOf("neat"), DEFAULT_SPACING)!);
    expect(choices.length).toBeGreaterThan(8);
    const keys = choices.map((c) => `${c.input} ${[...c.pairs].sort().join(" ")}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const c of choices) {
      expect(c.pairs[0]).not.toBe(c.pairs[1]);
      expect(c.pairs.map((p) => hard.get(p))).toEqual([least, least]);
    }
  });

  it("gives the same question for the same state, and draws the side of a layout", () => {
    const state = { input: "input-0", ranks, records, registry };
    expect(questionOf(state, [])).toEqual(questionOf(state, []));
    // With a fixed side, the layout with the higher fill would always be on the left, because the fill is the first term.
    const left = answer(24, objectiveOf(choiceOf("neat"), DEFAULT_SPACING)!).filter((c) => c.a.measures["joint.fill"]! !== c.b.measures["joint.fill"]!).map((c) => c.a.measures["joint.fill"]! > c.b.measures["joint.fill"]!);
    expect(new Set(left).size).toBe(2);
  });

  it("learns that the lines matter more than the fill from a reader of neat lines", () => {
    const choices = answer(24, objectiveOf(choiceOf("neat"), DEFAULT_SPACING)!);
    const learned = weightsOf(choices, registry);
    const weight = (id: string): number => learned.weights.find((w) => w.term.measure === id)!.weight;
    const lines = CHOICE_TERMS.filter((t) => t.measure.startsWith("route.")).map((t) => weight(t.measure));
    expect(Math.max(...lines)).toBeGreaterThan(weight("joint.fill"));
    const objective = objectiveOf(choiceOf(YOURS), DEFAULT_SPACING, learned)!;
    expect(objectiveProblems(objective, registry)).toEqual([]);
    expect(agreementOf(choices, DEFAULT_SPACING, registry)[0]!.choice.id).toBe("neat");
  });

  it("gives equal weights, and no share, with no choice", () => {
    expect(new Set(weightsOf([], registry).weights.map((w) => w.weight.toFixed(12))).size).toBe(1);
    const all = agreementOf([], DEFAULT_SPACING, registry);
    expect(all.map((a) => a.share)).toEqual(all.map(() => undefined));
    expect(all.some((a) => a.choice.id === YOURS)).toBe(false);
  });

  it("asks nothing when no pair has a result", () => {
    expect(questionOf({ input: "x", ranks: [], records, registry }, [])).toBeUndefined();
  });
});
