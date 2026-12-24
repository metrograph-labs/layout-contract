// The tests of the page "Your objective": its state in the address, its objective, its words, and the stored file of vectors.
import { answerObjective, fitVectors, readVectorFile, type VectorFile, vectorSkill } from "@layout-contract/joint/browser";
import { objectiveProblems } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import manifestText from "../../joint/corpus/joint-v2/corpus.json?raw";
import { buildCatalog } from "./build-catalog.ts";
import { weightsOf } from "./choices.ts";
import { parsePicked } from "./inputs.ts";
import { DEFAULT_SPACING, registryOf } from "./objectives.ts";
import { ANSWER_CHOICES, answerNew, answerObjectiveOf, answerParams, type ChoiceSkill, choiceSkills, countText, factsText, featureChoices, leaderCard, leaderText, MIX, MIX_PARTS, newAnswerHtml, playHref, readAnswerState, regionTable, skillText } from "./your-objective.ts";

const files = import.meta.glob<unknown>("../data/vectors/*.json", { eager: true, import: "default" });
const file = Object.values(files)[0] as VectorFile;
const catalog = buildCatalog(manifestText, { packing: "test", highways: "test", contract: "test" });
const registry = registryOf(catalog.measures);
const learned = weightsOf([], registry);
const features = featureChoices(file);
const first = readAnswerState(new URLSearchParams(), features);

describe("the stored file of vectors", () => {
  it("passes its check, and it is the only file", () => {
    expect(Object.keys(files)).toHaveLength(1);
    expect(readVectorFile(file)).toBe(file);
  });

  it("holds each measure of the objectives and of the sliders, and the registry knows it", () => {
    const read = ANSWER_CHOICES.flatMap((c) => answerObjectiveOf({ ...first, choice: c.id }, DEFAULT_SPACING, learned)!.tiers.flatMap((t) => t.terms.map((x) => x.measure)));
    for (const id of new Set([...read, ...MIX_PARTS.map((p) => p.measure)])) {
      expect(file.measures, id).toContain(id);
      expect(registry.map((e) => e.id), id).toContain(id);
    }
  });
});

describe("the state in the address", () => {
  it("comes back from its params", () => {
    const state = { choice: MIX, weights: { ...first.weights, "route.ink": 4, "joint.fill": 0 }, features: { ...first.features, count: [...features.get("count")!].at(-1)! } };
    expect(readAnswerState(new URLSearchParams(answerParams(state).toString()), features)).toEqual(state);
    const named = { ...first, choice: "densest" };
    expect(readAnswerState(answerParams(named), features).choice).toBe("densest");
  });

  it("starts with the most common value of each feature", () => {
    for (const [k, [top, second]] of features) expect(file.inputs.filter((i) => i.features[k] === top).length, k).toBeGreaterThanOrEqual(file.inputs.filter((i) => i.features[k] === second).length);
    expect(first.features["count"]).not.toBe("1");
  });

  it("gives a default for a part that is not valid", () => {
    const bad = readAnswerState(new URLSearchParams("objective=x&mix=joint.fill:99,route.ink:z,route.bends:-3&count=7000"), features);
    expect(bad.choice).toBe(MIX);
    expect([bad.weights["joint.fill"], bad.weights["route.ink"], bad.weights["route.bends"]]).toEqual([5, 0, 0]);
    expect(bad.features).toEqual(first.features);
  });
});

describe("the objective of the page", () => {
  it("is valid for each choice and for the first mix", () => {
    for (const choice of [MIX, ...ANSWER_CHOICES.map((c) => c.id)]) expect(objectiveProblems(answerObjectiveOf({ ...first, choice }, DEFAULT_SPACING, learned)!, registry), choice).toEqual([]);
  });

  it("puts the boxes that do not fit before the mix", () => {
    expect(answerObjectiveOf(first, DEFAULT_SPACING, learned)!.tiers.map((t) => t.terms[0]!.measure)).toEqual(["pack.overflow", "joint.fill"]);
  });

  it("is absent when each weight is 0", () => {
    expect(answerObjectiveOf({ ...first, weights: Object.fromEntries(MIX_PARTS.map((p) => [p.measure, 0])) }, DEFAULT_SPACING, learned)).toBeUndefined();
  });

  it("changes the answer when the weights change", () => {
    const only = (measure: string): string | undefined => answerObjective(file, answerObjectiveOf({ ...first, weights: Object.fromEntries(MIX_PARTS.map((p) => [p.measure, p.measure === measure ? 1 : 0])) }, DEFAULT_SPACING, learned)!, registry)[0]!.config;
    expect(only("joint.fill")).not.toBe(only("route.crossings.pairs"));
  });
});

describe("the words of the page", () => {
  const objective = answerObjectiveOf({ ...first, choice: "densest" }, DEFAULT_SPACING, learned)!;
  const answers = answerObjective(file, objective, registry);

  it("name the leader of all inputs and count the other leaders as the table does", () => {
    const table = regionTable(file, answers);
    const others = table.split("another leader").length - 1;
    expect(others).toBeGreaterThan(0);
    expect(leaderText(answers)).toContain(`${others} of ${answers.length - 1} regions have another leader.`);
    expect(leaderCard(file, answers)).toContain(answers[0]!.config);
    expect(regionTable(file, answers, true).split("<tr").length - 2).toBe(others);
    expect(regionTable(file, answers.slice(0, 1), true)).toContain("No region has another leader.");
    expect(leaderText([{ ...answers[0]!, config: undefined }])).toBe("No pair has a layout for each input.");
  });

  it("link to the playground with the input and the pair", () => {
    const href = playHref(file.inputs[0]!.id, "a+b");
    const params = new URLSearchParams(href.slice(href.indexOf("#") + 1));
    expect(params.get("pair")).toBe("a+b");
    for (const input of file.inputs) expect(parsePicked(catalog, `corpus:${input.id}`), input.id).toBeDefined();
    expect(params.get("input")).toBe(`corpus:${file.inputs[0]!.id}`);
  });

  it("give three pairs and the nearest measured inputs for a new input", () => {
    const input = file.inputs[5]!;
    const fit = fitVectors(file);
    const answer = answerNew(file, fit, input.features, objective, registry);
    const weights = fit.weights(input.features);
    expect(weights[file.inputs.findIndex((x) => x.id === answer.near[0])]).toBe(Math.max(...weights));
    expect(answer.configs).toHaveLength(3);
    expect(answer.near).toHaveLength(3);
    expect(newAnswerHtml(answer)).toContain(answer.configs[0]);
    expect(newAnswerHtml({ configs: [], near: [] })).toContain("No pair has a prediction");
  });

  it("tell which choice is safer, from the held-out inputs", () => {
    expect(skillText({ model: 0.8, single: 0.7, inputs: 9 }, 80)).toContain("the prediction is the better choice");
    expect(skillText({ model: 0.7, single: 0.8, inputs: 9 }, 80)).toContain("the one pair for all inputs is the safer choice");
    expect(skillText({ model: 0.7, single: 0.705, inputs: 9 }, 80)).toContain("equally good");
    expect(skillText({ model: 0, single: 0, inputs: 0 }, 80)).toContain("not known");
    expect(vectorSkill(file, fitVectors(file), objective, registry).inputs).toBe(file.inputs.length);
  });

  it("tell what the file holds, from the file", () => {
    const most = Math.max(...file.inputs.map((i) => Number(i.features["count"])));
    expect(factsText(file)).toContain(`${file.configs.length} pairs on ${file.inputs.length} inputs of ${file.corpus}, each with ${most} boxes or fewer.`);
    const larger = { ...file, inputs: file.inputs.map((i, k) => (k === 0 ? { ...i, features: { ...i.features, count: "1000" } } : i)) };
    expect(factsText(larger)).toContain("each with 1000 boxes or fewer.");
    expect(factsText({ ...file, inputs: [] })).not.toContain("boxes or fewer");
  });
});

describe("the count of the objectives", () => {
  const skill = (id: string, verdict: ChoiceSkill["verdict"]): ChoiceSkill => ({ id, label: id.toUpperCase(), verdict });

  it("reads each named objective of the stored file, and agrees with the text of each one", () => {
    const fit = fitVectors(file);
    const skills = [...choiceSkills(file, fit, DEFAULT_SPACING, learned, registry)];
    expect(skills.map((s) => s.id)).toEqual(ANSWER_CHOICES.map((c) => c.id));
    const better = ANSWER_CHOICES.filter((c) => skillText(vectorSkill(file, fit, answerObjectiveOf({ ...first, choice: c.id }, DEFAULT_SPACING, learned)!, registry), file.configs.length).includes("the prediction is the better choice"));
    expect(skills.filter((s) => s.verdict === "prediction").map((s) => s.id)).toEqual(better.map((c) => c.id));
    expect(countText(skills)).toContain(`in ${better.length} of 10 named objectives.`);
  });

  it("counts only a clear win of the prediction, and names it", () => {
    expect(countText([skill("a", "prediction"), skill("b", "single"), skill("c", "equal"), skill("d", undefined), skill("e", "prediction")])).toBe("The prediction beats one pair for all inputs in 2 of 5 named objectives. They are: A, E.");
    expect(countText([skill("b", "single")])).toBe("The prediction beats one pair for all inputs in 0 of 1 named objectives.");
  });
});
