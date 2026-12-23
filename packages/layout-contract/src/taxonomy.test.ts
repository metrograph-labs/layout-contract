import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CORPUS_DIMENSIONS } from "./families.ts";
import { checkInput } from "./input-check.ts";
import type { LayoutBox, LayoutCell, LayoutInput } from "./input.ts";
import { boxTree } from "./nest.ts";
import type { PackOutput, Placement } from "./output.ts";
import { packHard, type PackHard } from "./rules.ts";

const doc = readFileSync(new URL("../../../docs/TAXONOMY.md", import.meta.url), "utf8");

/** The part of the note under a heading, up to the next heading of the same level or a higher one. */
function section(title: string): string {
  const lines = doc.split("\n");
  const level = (l: string): number => /^(#+) /.exec(l)?.[1]!.length ?? 0;
  const start = lines.findIndex((l) => level(l) > 0 && l.replace(/^#+ /, "") === title);
  if (start < 0) throw new Error(`The note has no section "${title}".`);
  const end = lines.findIndex((l, i) => i > start && level(l) > 0 && level(l) <= level(lines[start]!));
  return lines.slice(start + 1, end < 0 ? undefined : end).join("\n");
}

/** The cells of each table row of a section, without the head and the line below it. */
function rows(title: string): string[][] {
  const lines = section(title).split("\n");
  return lines
    .filter((l, i) => l.startsWith("| ") && !lines[i + 1]?.startsWith("|---"))
    .map((l) => l.slice(1, -1).split("|").map((c) => c.trim()));
}

const code = (cell: string): string[] => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]!);

/** The exported types of a source text, with the names of their direct members. */
function typesOf(path: string): [string, string[]][] {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  return [
    ...[...source.matchAll(/^export interface (\w+)[^{\n]*\{\n([\s\S]*?)^\}/gm)].map((m): [string, string[]] => [m[1]!, [...m[2]!.matchAll(/^ {2}(?:readonly )?(\w+)\??:/gm)].map((f) => f[1]!)]),
    ...[...source.matchAll(/^export type (\w+)\b/gm)].map((m): [string, string[]] => [m[1]!, []]),
  ];
}

const model = new Map([...typesOf("./input.ts"), ...typesOf("./output.ts")]);
const GROUPS = ["The nodes", "The edges", "The constraints", "The document", "The output"];

const a: LayoutBox = { id: "a", w: 40, h: 20 };
const b: LayoutBox = { id: "b", w: 40, h: 20 };
const input = (patch: Partial<LayoutInput> = {}): LayoutInput => ({ schema: "layout-input/1", id: "test/taxonomy/s1", boxes: [a, b], container: { w: 200, h: 100, fixed: "size" }, ...patch });
const withA = (patch: Partial<LayoutBox>, rest: Partial<LayoutInput> = {}): LayoutInput => input({ boxes: [{ ...a, ...patch }, b], ...rest });

/** An output with the two boxes. The default places are apart by 60 on each input of this file. */
const output = (pa: Partial<Placement> = {}, pb: Partial<Placement> = {}): PackOutput => ({
  placements: [{ id: "a", x: 10, y: 10, ...pa }, { id: "b", x: 110, y: 10, ...pb }],
  overflow: [],
  size: { w: 200, h: 100 },
  moved: [],
});

/** One input for each constraint that `packHard` can read, with an output that breaks only that constraint and an output that keeps it. */
const CONSTRAINTS: Record<string, { readonly input: LayoutInput; readonly bad: PackOutput; readonly good?: PackOutput }> = {
  C1: { input: input(), bad: { ...output(), placements: output().placements.slice(0, 1) } },
  C2: { input: input(), bad: output({}, { x: 30 }) },
  C3: { input: withA({ margin: 10 }), bad: output({}, { x: 55 }) },
  C4: { input: input({ pairGaps: [{ a: "a", b: "b", gap: 20 }] }), bad: output({}, { x: 60 }) },
  C5: { input: input({ obstacles: [{ id: "o", region: { kind: "rect", x: 60, y: 0, w: 20, h: 100 } }] }), bad: output({ x: 30 }) },
  C6: { input: input(), bad: output({}, { x: 190 }) },
  C7: { input: input({ container: { w: 200, h: 100, fixed: "size", inset: 8 } }), bad: output({ x: 2 }) },
  C8: { input: withA({ locked: true, x: 10, y: 10 }), bad: output({ x: 20 }) },
  C9: { input: input(), bad: output({ turn: 90 }) },
  C10: { input: withA({ resize: { maxW: 60 } }), bad: output({ w: 80 }) },
  C11: { input: withA({ anchor: { side: "left", offset: 10 } }), bad: output(), good: output({ x: 0 }) },
  C12: { input: input({ gap: 10 }), bad: output({}, { x: 50 }) },
  C13: { input: withA({ parent: "b" }), bad: output() },
};

const broken = (hard: PackHard): string[] => Object.entries(hard).filter(([, n]) => (n as number) > 0).map(([rule]) => rule);

/** One input for each rule of the values. The input breaks that rule and no other rule. */
const BAD: Record<string, LayoutInput> = {
  V1: input({ boxes: [a, { ...b, id: "a" }] }),
  V2: withA({ w: 0 }),
  V3: withA({ margin: -1 }),
  V4: withA({ locked: true }),
  V5: withA({ shapeKind: "circle" }),
  V6: withA({ ports: [{ id: "p", along: 0.5 }] }),
  V7: withA({ ports: [{ id: "p", side: "left", x: 10, y: 10 }] }),
  V8: input({ edges: [{ id: "e", source: "a", target: "none" }] }),
  V9: input({ edges: [{ id: "e", source: "a", target: "b", sourcePort: "none" }] }),
  V10: input({ container: { w: 200, fixed: "size" } }),
  V11: input({ pairGaps: [{ a: "a", b: "b", gap: 1 }, { a: "b", b: "a", gap: 2 }] }),
  V12: input({ obstacles: [0, 50].map((x) => ({ id: "o", region: { kind: "rect", x, y: 0, w: 5, h: 5 } })) }),
  V13: withA({ resize: { maxW: 30 } }),
  V14: withA({ anchor: { side: "left" } }),
  V15: withA({ parent: "none" }),
  V16: input({ boxes: [{ ...a, parent: "b" }, { ...b, parent: "a" }] }),
  V17: input({ edges: [{ id: "e", source: "a", target: "b" }, { id: "e", source: "b", target: "a" }] }),
  V18: withA({ ports: [{ id: "p", side: "left" }, { id: "p", side: "right" }] }),
  V19: withA({ rank: Number.NaN }),
  V20: withA({ shape: { kind: "circle", cx: 500, cy: 500, r: 10 } }),
  V21: input({ cell: { count: "10k", edgeDensity: "dense" } }),
  V22: withA({ ports: [{ id: "p", x: 10, y: 10 }] }),
};

describe("the note of the types", () => {
  const listed = new Map(GROUPS.flatMap(rows).map((r) => [code(r[0]!)[0]!, code(r[1]!)]));

  it("has a row for each type of the input and of the output, with each of its fields", () => {
    expect([...listed.keys()].sort()).toEqual([...model.keys()].sort());
    for (const [name, fields] of model) expect(listed.get(name), name).toEqual(fields);
  });

  it("counts the types, the constraints, the rules and the gaps in its summary", () => {
    const summary = section("Summary");
    const [nodes, edges, constraints, document, out] = GROUPS.map((g) => rows(g).length);
    expect(summary).toContain(`The contract has ${model.size} types. They are ${nodes} for the nodes, ${edges} for the edges, ${constraints} for the constraints, ${document} for the document and ${out} for the output.`);
    const held = rows("The constraints of an input").map((r) => r[3]!);
    const count = (value: string): number => held.filter((h) => h === value).length;
    expect(summary).toContain(
      `An input can state ${held.length} constraints. \`packHard\` counts a break of ${held.length - count("wish") - count("nothing")} of them. Of the others, ${count("wish")} are wishes with a cost, and nothing counts a break of ${count("nothing")}.`,
    );
    const rules = rows("The rules of the values").map((r) => r[2]!);
    const by = (value: string): number => rules.filter((h) => h === value).length;
    expect(summary).toContain(`${rules.length} rules hold for the values of an input. \`checkInput\` examines ${by("`checkInput`")} of them, \`boxTree\` examines ${by("`boxTree`")}, and nothing examines ${by("nothing")}.`);
    expect(summary).toContain(`${rows("The gaps").length} facts of an input have no dimension`);
    expect(summary).toContain(`${rows("The terms in the literature").filter((r) => r[3] === "none").length} terms of the literature have no field`);
  });

  it("names only fields that exist", () => {
    const fields = [...rows("The constraints of an input").map((r) => r[2]!), ...rows("The gaps").map((r) => r[1]!), ...rows("The terms in the literature").map((r) => r[3]!)].flatMap(code);
    expect(fields.length).toBeGreaterThan(30);
    for (const field of fields) {
      const [type, name] = field.split(".");
      expect(model.get(type!), field).toContain(name);
    }
  });

  it("has each dimension of the cell and of the shared table of the corpus", () => {
    // The record makes the type check fail for a new dimension of the cell.
    const cell: Record<keyof LayoutCell, true> = {
      containerSize: true,
      containerShape: true,
      obstacles: true,
      sizes: true,
      count: true,
      mode: true,
      edgeDensity: true,
      edgeShape: true,
      groups: true,
      ports: true,
      itemShape: true,
    };
    const table = rows("The dimensions of the input space");
    expect(table.flatMap((r) => code(r[1]!)).sort()).toEqual(Object.keys(cell).sort());
    expect([...new Set(table.flatMap((r) => code(r[2]!)))].sort()).toEqual(Object.keys(CORPUS_DIMENSIONS).sort());
  });
});

describe("the constraints of an input", () => {
  const table = rows("The constraints of an input").filter((r) => r[3] !== "wish");

  it("has an output for each constraint that is not a wish", () => {
    expect(table.map((r) => r[0])).toEqual(Object.keys(CONSTRAINTS));
  });

  for (const [id, , , heldBy] of table)
    it(`${id}: ${heldBy === "nothing" ? "no rule counts the break" : `only ${heldBy} counts the break`}`, () => {
      const { input: from, bad, good } = CONSTRAINTS[id!]!;
      expect(checkInput(from)).toEqual([]);
      expect(broken(packHard(from, bad))).toEqual(code(heldBy!));
      if (heldBy !== "nothing") expect(broken(packHard(from, good ?? output()))).toEqual([]);
    });

  it("C13: a child in its parent counts as an overlap", () => {
    const small = withA({ w: 10, h: 10, parent: "b" });
    expect(broken(packHard(small, output({ x: 115, y: 12 })))).toEqual(["no-overlap"]);
  });

  it("C5: an obstacle without a move stays at its place for packHard", () => {
    const { input: from, bad } = CONSTRAINTS["C5"]!;
    expect(broken(packHard(from, { ...bad, moved: [{ id: "o", x: 180, y: 0 }] }))).toEqual(["no-overlap"]);
  });
});

describe("the rules of the values", () => {
  const table = rows("The rules of the values");

  it("has an input for each rule", () => {
    expect(table.map((r) => r[0])).toEqual(Object.keys(BAD));
    expect(checkInput(input())).toEqual([]);
  });

  for (const [id, , heldBy] of table)
    it(`${id}: ${heldBy === "nothing" ? "nothing reports the break" : `${heldBy} reports the break`}`, () => {
      const bad = BAD[id!]!;
      expect(checkInput(bad)).toHaveLength(heldBy === "`checkInput`" ? 1 : 0);
      if (heldBy === "`boxTree`") expect(() => boxTree(bad.boxes)).toThrow(RangeError);
      if (heldBy === "nothing") expect(() => boxTree(bad.boxes)).not.toThrow();
    });
});
