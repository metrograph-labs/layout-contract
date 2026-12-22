// The visual order of the lines of `layoutText`, by UAX #9.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { bidiClass, resolveText, visualIndexes, visualOrder } from "@mark1russell7/typeset/bidi";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { canReorder } from "./text-bidi.ts";
import { createMeasurer, createTextLayoutCache, layoutText, type TextDirection, type TextLayout, type TextLayoutOptions } from "./text.ts";

/** Each code unit has a width of 10 px. */
const measurer = createMeasurer((text) => text.length * 10);
const lay = (text: string, extra: Partial<TextLayoutOptions> = {}): TextLayout => layoutText(text, { font: "10px f", measurer, lineHeight: 12, ...extra });

/** This function gives each line as the eye sees it from left to right. */
const seen = (l: TextLayout): string[] => l.lines.map((line, i) => {
  const points = Array.from(line);
  return l.bidi === undefined ? line : l.bidi.lines[i]!.order.map((k) => points[k]!).join("");
});

const SHALOM = "\u05e9\u05dc\u05d5\u05dd";
const OLAM = "\u05e2\u05d5\u05dc\u05dd";
const turned = (s: string): string => Array.from(s).toReversed().join("");

describe("the visual order of a line", () => {
  it("is not there for a text that keeps its logical order", () => {
    expect(lay("The width (of 12 px) is 3.5.").bidi).toBeUndefined();
    expect(lay("漢字 and é \u{1f44d}").bidi).toBeUndefined();
    expect("bidi" in lay("abc def", { wrapWidth: 30 })).toBe(false);
  });

  it("turns a right-to-left word in a left-to-right text, and keeps the lines in logical order", () => {
    const l = lay(`say ${SHALOM} 12 now`);
    expect(l.lines).toEqual([`say ${SHALOM} 12 now`]);
    expect(l.bidi!.direction).toBe("ltr");
    // The number comes after the word in the logical order, so it is at the left of the word.
    expect(seen(l)).toEqual([`say 12 ${turned(SHALOM)} now`]);
  });

  it("takes the direction from the first strong character, or from the option", () => {
    expect(lay(`${SHALOM} abc.`).bidi!.direction).toBe("rtl");
    expect(seen(lay(`${SHALOM} abc.`))).toEqual([`.abc ${turned(SHALOM)}`]);
    expect(lay(`${SHALOM} abc.`, { direction: "ltr" }).bidi!.direction).toBe("ltr");
    expect(seen(lay(`${SHALOM} abc.`, { direction: "ltr" }))).toEqual([`${turned(SHALOM)} abc.`]);
    expect(seen(lay("abc.", { direction: "rtl" }))).toEqual([".abc"]);
    expect(() => lay("abc", { direction: "down" as TextDirection })).toThrow(RangeError);
  });

  it("uses the levels of the whole text for each line, and applies the order to each line", () => {
    const l = lay(`abc ${SHALOM} ${OLAM} def`, { wrapWidth: 80 });
    expect(l.lines).toEqual([`abc ${SHALOM}`, `${OLAM} def`]);
    expect(seen(l)).toEqual([`abc ${turned(SHALOM)}`, `${turned(OLAM)} def`]);
    // The second line alone starts with a right-to-left letter. Its direction stays the direction of the text.
    expect(lay(`${OLAM} def`).bidi!.direction).toBe("rtl");
    expect(l.bidi!.direction).toBe("ltr");
  });

  it("puts white space that stays at the end of a line at the level of the text (L1)", () => {
    // The ideographic space does not collapse, so it stays at the end of the first line.
    const l = lay(`${SHALOM}\u3000 ${OLAM}`, { wrapWidth: 50, direction: "ltr" });
    expect(l.lines).toEqual([`${SHALOM}\u3000`, OLAM]);
    expect(l.bidi!.lines[0]!.levels).toEqual([1, 1, 1, 1, 0]);
  });

  it("puts a hyphen at the end of its word, and an ellipsis at the end of the line", () => {
    const hyphenate = (w: string): number[] => (w === "example" ? [4] : []);
    const cut = lay(`${SHALOM} example`, { wrapWidth: 100, hyphenate });
    expect(cut.lines).toEqual([`${SHALOM} exam-`, "ple"]);
    expect(seen(cut)).toEqual([`exam- ${turned(SHALOM)}`, "ple"]);
    const short = lay(`${SHALOM} ${OLAM} ${SHALOM}`, { wrapWidth: 60, maxLines: 1 });
    expect(short.lines).toEqual([`${SHALOM}…`]);
    expect(seen(short)).toEqual([`…${turned(SHALOM)}`]);
    const letters = lay(`${SHALOM} ${OLAM} ${SHALOM}`, { wrapWidth: 80, maxLines: 1, ellipsis: " more" });
    expect(seen(letters)[0]).toBe(`more ${turned(letters.lines[0]!.slice(0, -5))}`);
  });

  it("counts code points, and omits the characters that X9 removes", () => {
    const l = lay(`\u{1f44d}\u202b${SHALOM}\u202c!`);
    expect(l.bidi!.lines[0]!.levels).toHaveLength(8);
    expect(l.bidi!.lines[0]!.levels[1]).toBe(-1);
    expect(l.bidi!.lines[0]!.order).not.toContain(1);
  });

  it("is a frozen part of the layout cache, with the direction in the key", () => {
    const cache = createTextLayoutCache();
    const options = { font: "10px f", measurer, lineHeight: 12 };
    const auto = cache.layout(`${SHALOM} abc.`, options);
    const ltr = cache.layout(`${SHALOM} abc.`, { ...options, direction: "ltr" });
    expect(auto.bidi!.direction).toBe("rtl");
    expect(ltr.bidi!.direction).toBe("ltr");
    expect(cache.layout(`${SHALOM} abc.`, options)).toBe(auto);
    expect(Object.isFrozen(auto.bidi) && Object.isFrozen(auto.bidi!.lines) && auto.bidi!.lines.every((x) => Object.isFrozen(x) && Object.isFrozen(x.levels) && Object.isFrozen(x.order))).toBe(true);
  });
});

describe("canReorder", () => {
  it("is true for each code point that can raise a level", { timeout: 60_000 }, () => {
    const raises = new Set(["R", "AL", "AN", "LRE", "LRO", "RLE", "RLO", "LRI", "RLI", "FSI"]);
    const missed: string[] = [];
    for (let p = 0; p <= 0x10ffff; p++) {
      if (p >= 0xd800 && p <= 0xdfff) continue;
      if (raises.has(bidiClass(p)) && !canReorder(String.fromCodePoint(p), "auto")) missed.push(p.toString(16));
    }
    expect(missed).toEqual([]);
  });
});

/** Pieces of texts of mixed directions, with controls, isolates, brackets, numbers and white space that stays. */
const piece = fc.constantFrom("abc", "x", SHALOM, OLAM, "\u0627\u0644", "\u0661\u0662", "12", "3.5", "(", ")", "-", "!", "\u3000", "\u00a0", " ", "  ", "\n", "\t", "\u2029", "\u001c", "\u2067", "\u2066", "\u2068", "\u2069", "\u202b", "\u202e", "\u202c", "\u{10800}", "\u{1f44d}", "\u0301");
const text = fc.array(piece, { maxLength: 14 }).map((p) => p.join(""));
const direction = fc.constantFrom<TextDirection>("auto", "ltr", "rtl");

describe("the laws of the visual order", () => {
  it("is the order of `resolveText` for a text on one line", () => {
    fc.assert(
      fc.property(text, direction, (t, d) => {
        const l = lay(t, { direction: d });
        const line = l.lines[0]!;
        fc.pre(l.bidi !== undefined && !line.includes("\u001c"));
        const all = resolveText(line, d === "auto" ? "auto" : d === "rtl" ? 1 : 0);
        expect(l.bidi!.lines[0]!.levels).toEqual(all.levels);
        expect(l.bidi!.lines[0]!.order).toEqual(visualIndexes(all));
        expect(l.bidi!.direction).toBe((all.paragraphs[0]?.level ?? (d === "rtl" ? 1 : 0)) === 1 ? "rtl" : "ltr");
      }),
      { seed: 20261222, numRuns: 2000 },
    );
  });

  it("covers each character of each line, for each breaker, with hyphens and forced breaks", () => {
    fc.assert(
      fc.property(text, direction, fc.integer({ min: 1, max: 12 }), fc.constantFrom("greedy", "total-fit", "balanced"), fc.constantFrom("keep", "anywhere"), fc.boolean(), (t, d, n, breaker, wordBreak, hyphens) => {
        const l = lay(t, { direction: d, wrapWidth: n * 10, breaker, wordBreak, ...(hyphens ? { hyphenate: (w: string) => [2, w.length - 1] } : {}) });
        // A hyphen of the text and a hyphen of the hook look the same, so a text with a hyphen gets no hook here.
        fc.pre(l.bidi !== undefined && !(hyphens && t.includes("-")));
        const whole = lay(t, { direction: d });
        const base = l.bidi!.direction === "rtl" ? 1 : 0;
        expect(l.bidi!.direction).toBe(whole.bidi!.direction);
        expect(l.bidi!.lines).toHaveLength(l.lineCount);
        // The characters of the lines in turn are the characters of the text, so their levels are the levels of the text, except at a line end (L1).
        const points = Array.from(whole.lines[0]!);
        let at = 0;
        l.lines.forEach((line, i) => {
          const own = l.bidi!.lines[i]!;
          const chars = Array.from(line);
          expect(own.levels).toHaveLength(chars.length);
          const kept = own.levels.flatMap((level, k) => (level === -1 ? [] : [k]));
          expect(own.order).toEqual(visualOrder(kept, kept.map((k) => own.levels[k]!)));
          chars.forEach((c, k) => {
            if (hyphens && c === "-") {
              // This hyphen comes from the hook, so it is at the end of a line and not in the text.
              expect(k).toBe(chars.length - 1);
              return;
            }
            if (points[at] === " " && c !== " ") at++;
            expect(points[at]).toBe(c);
            const level = whole.bidi!.lines[0]!.levels[at++]!;
            if (own.levels[k] !== level) expect(own.levels[k]).toBe(base);
          });
        });
        expect(at).toBe(points.length);
      }),
      { seed: 20261222, numRuns: 2000 },
    );
  });
});

/** One line of `BidiCharacterTest.txt`: the text, the direction, the level of the text, the level of each code point and the visual order. */
interface Case {
  readonly line: number;
  readonly text: string;
  readonly direction: TextDirection;
  readonly level: number;
  readonly levels: readonly number[];
  readonly order: readonly number[];
}

/** This function reads the lines of `BidiCharacterTest.txt`. An `x` in the levels is a character that X9 removes. */
function parse(source: string): Case[] {
  const cases: Case[] = [];
  source.split("\n").forEach((raw, i) => {
    const body = raw.split("#")[0]!.trim();
    if (body === "") return;
    const [points, direction, level, levels, order] = body.split(";") as [string, string, string, string, string];
    const list = (s: string): string[] => s.split(" ").filter((x) => x !== "");
    cases.push({
      line: i + 1,
      text: list(points).map((p) => String.fromCodePoint(Number.parseInt(p, 16))).join(""),
      direction: (["ltr", "rtl", "auto"] as const)[Number(direction)]!,
      level: Number(level),
      levels: list(levels).map((l) => (l === "x" ? -1 : Number(l))),
      order: list(order).map(Number),
    });
  });
  return cases;
}

/** This function gives the numbers of the lines that the layout does not agree with, and the count of the lines that it compares. */
function compare(cases: readonly Case[]): { compared: number; failed: number[] } {
  let compared = 0;
  const failed: number[] = [];
  for (const c of cases) {
    const l = lay(c.text, { direction: c.direction });
    // White space that collapses changes the text, so the file has no answer for the line.
    if (l.lines[0] !== c.text) continue;
    compared++;
    const same = l.bidi === undefined
      ? c.level === 0 && c.levels.every((x) => x <= 0) && c.order.every((x, i) => i === 0 || x > c.order[i - 1]!)
      : (l.bidi.direction === "rtl" ? 1 : 0) === c.level && String(l.bidi.lines[0]!.levels) === String(c.levels) && String(l.bidi.lines[0]!.order) === String(c.order);
    if (!same) failed.push(c.line);
  }
  return { compared, failed };
}

/** The file of the Unicode Character Database, compressed with gzip, as `LineBreakTest`. It is not in the repository at this time. */
const FILE = new URL("../test/fixtures/BidiCharacterTest-17.0.0.txt.gz", import.meta.url);

/** The SHA-256 of the file before the compression: the pin of the conformance gate of `@mark1russell7/typeset`. */
const SHA256 = "a3e6e905ab5afbe318a96df5401d0372a04cd73ef139ab5e3cf0ae241c255488";

describe("BidiCharacterTest through the layout", () => {
  // Texts in the format of the file, with the results of the rules by hand.
  const SAMPLE = `
0061 0028 0062 0029 0063;0;0;0 0 0 0 0;0 1 2 3 4
0061 0028 0062 0029 0063;1;1;2 2 2 2 2;0 1 2 3 4
05D0 0028 05D1 0029 05D2;0;0;1 1 1 1 1;4 3 2 1 0
05D0 0028 05D1 0029 05D2;2;1;1 1 1 1 1;4 3 2 1 0
0061 0020 05D0 05D1 0020 0062;2;0;0 0 1 1 0 0;0 1 3 2 4 5
05D0 0020 0031 0032 0020 0061;2;1;1 1 2 2 1 2;5 4 2 3 1 0
0061 202B 05D0 202C 0062;0;0;0 x 1 x 0;0 2 4
0061 2067 05D0 0062 2069 0063;0;0;0 0 1 2 0 0;0 1 3 2 4 5`;

  it("agrees with texts in the format of the file", () => {
    expect(compare(parse(SAMPLE))).toEqual({ compared: 8, failed: [] });
  });

  it.skipIf(!existsSync(FILE))("agrees with each line of the file that keeps its white space", { timeout: 60_000 }, () => {
    const source = gunzipSync(readFileSync(FILE)).toString("utf8");
    expect(createHash("sha256").update(source).digest("hex")).toBe(SHA256);
    const cases = parse(source);
    expect(cases).toHaveLength(91_707);
    const { compared, failed } = compare(cases);
    expect(failed).toEqual([]);
    expect(compared).toBeGreaterThan(0);
  });
});
