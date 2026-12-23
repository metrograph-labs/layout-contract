import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { longSelect } from "./ui.ts";

// A select is as wide as its longest option. The nightly data gives the options of some lists, so a list can be too wide
// for a phone on a day with no commit. The site check sees such a list only after its data is there. These tests do not need the data.

const FOLDER = new URL("./", import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, FOLDER), "utf8");
const SOURCES = readdirSync(FOLDER).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"));

/** This function gives the opening tag of each label that has a select in it. */
const labelsWithSelect = (source: string): string[] => [...source.matchAll(/(<label\b[^>]*>)(?:(?!<\/label>)[\s\S])*?<select\b/g)].map((m) => m[1]!);
/** The classes of a label that limit its select. */
const LIMITS = ["field", "runs"];
const hasLimit = (tag: string): boolean => (/\bclass="([^"]*)"/.exec(tag)?.[1] ?? "").split(" ").some((name) => LIMITS.includes(name));

describe("the lists on a phone", () => {
  it("have a label with a class that limits the width of the list", () => {
    const found = SOURCES.flatMap((name) => labelsWithSelect(read(name)).map((tag) => ({ name, tag })));
    expect(found.length).toBeGreaterThan(5);
    expect(found.filter(({ tag }) => !hasLimit(tag))).toEqual([]);
  });

  it("are not wider than their label", () => {
    const css = read("style.css");
    for (const name of LIMITS) {
      const rule = new RegExp(`^\\.${name} select\\b[^{]*\\{([^}]*)\\}`, "m").exec(css)?.[1] ?? "";
      expect(rule, name).toContain("max-width: 100%");
      expect(rule, name).toContain("min-width: 0");
    }
  });

  it("show a long name in full: the name wraps in the control, or it stands below the control", () => {
    const html = longSelect("Fit", "data-fit", ["a", "score of <b>"], 1);
    expect(html).toContain('<option value="0">a</option><option value="1" selected>score of &lt;b&gt;</option>');
    expect(html).toContain('<span class="long-name" aria-hidden="true">score of &lt;b&gt;</span>');
    const css = read("style.css");
    expect(css).toMatch(/@supports \(appearance: base-select\) \{[^@]*\.field\.long select \{[^}]*white-space: normal/);
    expect(css).toMatch(/@supports not \(appearance: base-select\) \{\s*@media \(max-width: 760px\) \{ \.long-name \{ display: block; \} \}/);
  });
});
