import { mulberry32 } from "@mark1russell7/rigor-generators";
import * as fc from "fast-check";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { canvasAdvance, createMeasurer, fontKey, graphemesOf, layoutText, TEXT_MEASURES, TEXT_UNITS, textMeasures, type AdvanceFn } from "./text.ts";

/** A fake font: each character has a width of 7.3 px, a space 3.1 px, and "W" 11.9 px. The widths are not whole units, so the tests see the rounding. */
const fake: AdvanceFn = (text) => Array.from(text).reduce((s, c) => s + (c === " " ? 3.1 : c === "W" ? 11.9 : 7.3), 0);
const FONT = "12px sans-serif";
const base = (extra: object = {}) => ({ font: FONT, measurer: createMeasurer(fake), lineHeight: 16, ...extra });

const VOCAB = ["node", "edge", "Graph", "layout", "W", "a", "contract", "measure", "supercalifragilistic", "of", "the", "box"];
const sentence = (r: () => number): string => Array.from({ length: 1 + Math.floor(r() * 14) }, () => VOCAB[Math.floor(r() * VOCAB.length)]).join(r() < 0.2 ? "  " : " ");

describe("createMeasurer", () => {
  it("rounds to whole units and counts the cache hits", () => {
    const m = createMeasurer(fake);
    expect(m.advance("ab", FONT)).toBe(Math.round(14.6 * TEXT_UNITS));
    expect(m.advance("ab", "  12px   sans-serif ")).toBe(Math.round(14.6 * TEXT_UNITS));
    expect(m.stats()).toEqual({ requests: 2, hits: 1, calls: 1 });
    m.reset();
    expect(m.stats()).toEqual({ requests: 0, hits: 0, calls: 0 });
  });

  it("keeps at most maxEntries entries, and refuses a bad advance", () => {
    const m = createMeasurer(fake, { maxEntries: 2 });
    for (const s of ["a", "b", "c", "a"]) m.advance(s, FONT);
    expect(m.stats().hits).toBe(0);
    expect(() => createMeasurer(() => Number.NaN).advance("a", FONT)).toThrow(RangeError);
    expect(() => createMeasurer(fake, { maxEntries: -1 })).toThrow(RangeError);
  });

  it("gives the font key with collapsed white space", () => {
    expect(fontKey(" bold  12px\tInter ")).toBe("bold 12px Inter");
  });
});

describe("canvasAdvance", () => {
  it("sets the font only when it changes", () => {
    let sets = 0;
    let font = "";
    const context = {
      get font() {
        return font;
      },
      set font(f: string) {
        sets++;
        font = f;
      },
      measureText: (t: string) => ({ width: t.length }),
    };
    const advance = canvasAdvance(context);
    advance("a", "12px A");
    advance("bb", "12px A");
    advance("c", "12px B");
    expect(sets).toBe(2);
    expect(advance("ccc", "12px B")).toBe(3);
  });
});

describe("layoutText", () => {
  it("keeps a short text on one line, with the padding and the min width", () => {
    const l = layoutText("a b", base({ padding: 8, minWidth: 40 }));
    expect(l.lines).toEqual(["a b"]);
    // The width is the sum of the rounded advances of the segments, not the rounded sum.
    expect(l.widths[0]).toBe((2 * Math.round(7.3 * TEXT_UNITS) + Math.round(3.1 * TEXT_UNITS)) / TEXT_UNITS);
    expect(l.width).toBe(40);
    expect(l.height).toBe(16);
    expect(l.truncated).toBe(false);
  });

  it("collapses white space and breaks greedily at the wrap width", () => {
    // Each word "aaaa" is 29.2 px and a space 3.1 px, so 3 words take 93.8 px and 4 words take 126.1 px.
    const l = layoutText("aaaa  aaaa aaaa\naaaa aaaa", base({ wrapWidth: 100 }));
    expect(l.lines).toEqual(["aaaa aaaa aaaa", "aaaa aaaa"]);
    expect(l.lineCount).toBe(2);
    expect(l.height).toBe(32);
    expect(l.width).toBe(100);
  });

  it("keeps a long word whole by default, and breaks it with wordBreak anywhere", () => {
    const word = "a".repeat(20);
    const kept = layoutText(`x ${word}`, base({ wrapWidth: 50 }));
    expect(kept.lines).toEqual(["x", word]);
    expect(textMeasures(kept)["text.overflow"]).toBeGreaterThan(1);
    const broken = layoutText(`x ${word}`, base({ wrapWidth: 50, wordBreak: "anywhere" }));
    expect(broken.lines.slice(1).join("")).toBe(word);
    expect(Math.max(...broken.widths)).toBeLessThanOrEqual(50);
    expect(textMeasures(broken)["text.overflow"]).toBe(0);
  });

  it("cuts the text to maxChars grapheme clusters with the ellipsis", () => {
    const l = layoutText("abcdefghij", base({ maxChars: 5 }));
    expect(l.lines).toEqual(["abcd…"]);
    expect(l.truncated).toBe(true);
    expect(graphemesOf("é\u{1F44D}\u{1F3FD}")).toHaveLength(2);
  });

  it("cuts to maxLines and puts the ellipsis in the width of the last line", () => {
    const l = layoutText("aaaa aaaa aaaa aaaa aaaa aaaa aaaa aaaa", base({ wrapWidth: 100, maxLines: 2 }));
    expect(l.lineCount).toBe(2);
    expect(l.lines[1]!.endsWith("…")).toBe(true);
    expect(l.lines[1]!.includes(" …")).toBe(false);
    expect(l.widths[1]).toBeLessThanOrEqual(100);
    expect(l.truncated).toBe(true);
  });

  it("cuts a long word at maxLines with a small count of measured texts", () => {
    let calls = 0;
    const measurer = createMeasurer((text, font) => {
      calls++;
      return fake(text, font);
    });
    const l = layoutText(`x ${"a".repeat(5000)} y`, base({ measurer, wrapWidth: 50, maxLines: 2 }));
    // The ellipsis is 7.3 px wide, so five letters fit beside it in 50 px.
    expect(l.lines).toEqual(["x", "aaaaa…"]);
    // The search halves the count of the clusters, so it does not measure each prefix of the word.
    expect(calls).toBeLessThan(40);
  });

  it("keeps the longest prefix that fits, as a loop that drops one cluster at a time does", async () => {
    const word = fc.array(fc.constantFrom("a", "W", "é", "\u{1F44D}\u{1F3FD}", "-", "x.y", "漢"), { minLength: 1, maxLength: 30 }).map((parts) => parts.join(""));
    await fc.assert(
      fc.property(fc.array(word, { minLength: 2, maxLength: 6 }), fc.integer({ min: 5, max: 160 }), fc.integer({ min: 1, max: 3 }), (words, wrapWidth, maxLines) => {
        const text = words.join(" ");
        const cut = layoutText(text, base({ wrapWidth, maxLines }));
        const whole = layoutText(text, base({ wrapWidth }));
        fc.pre(whole.lineCount > maxLines);
        // The reference measures each prefix as one line, with no search.
        const units = (line: string): number => Math.round((layoutText(line, base()).widths[0] ?? 0) * TEXT_UNITS);
        const tail = Math.round(fake("…", FONT) * TEXT_UNITS);
        const clusters = graphemesOf(whole.lines[maxLines - 1]!);
        while (clusters.length > 0 && units(clusters.join("")) + tail > Math.round(wrapWidth * TEXT_UNITS)) clusters.pop();
        const kept = clusters.join("").trimEnd();
        expect(cut.lines[maxLines - 1]).toBe(`${kept}…`);
        expect(Math.round(cut.widths[maxLines - 1]! * TEXT_UNITS)).toBe(units(kept) + tail);
      }),
      { seed: 20261222, numRuns: 300 },
    );
  });

  it("gives the same lines with the cache and without it (T1), and each line width is the sum of its parts", () => {
    const r = mulberry32(5);
    for (let t = 0; t < 300; t++) {
      const text = sentence(r);
      const opts = { wrapWidth: 20 + r() * 200, maxLines: r() < 0.3 ? 2 : undefined, wordBreak: r() < 0.5 ? ("anywhere" as const) : ("keep" as const) };
      const cached = layoutText(text, base(opts));
      const plain = layoutText(text, base({ ...opts, measurer: createMeasurer(fake, { maxEntries: 0 }) }));
      expect(JSON.stringify(cached)).toBe(JSON.stringify(plain));
      for (const w of cached.widths) expect(Number.isInteger(w * TEXT_UNITS)).toBe(true);
    }
  });

  it("refuses a bad line height", () => {
    expect(() => layoutText("a", base({ lineHeight: 0 }))).toThrow(RangeError);
  });

  it("refuses a number option that gives NaN, an infinite or a negative box, or no cut", () => {
    const bad: [string, Record<string, number>][] = [
      ["wrapWidth", { wrapWidth: 0 }],
      ["wrapWidth", { wrapWidth: -5 }],
      ["wrapWidth", { wrapWidth: Number.NaN }],
      ["wrapWidth", { wrapWidth: Infinity }],
      ["padding", { padding: -1 }],
      ["padding", { padding: Infinity }],
      ["minWidth", { minWidth: -1 }],
      ["minWidth", { minWidth: Number.NaN }],
      ["maxWidth", { maxWidth: -1 }],
      ["maxWidth", { maxWidth: Number.NaN }],
      ["maxLines", { maxLines: 0 }],
      ["maxLines", { maxLines: 1.5 }],
      ["maxLines", { maxLines: Number.NaN }],
      ["maxChars", { maxChars: 0 }],
      ["maxChars", { maxChars: 2.5 }],
      ["maxChars", { maxChars: -Infinity }],
    ];
    for (const [name, o] of bad) expect(() => layoutText("a b c", base(o)), JSON.stringify(o)).toThrow(new RegExp(`layoutText: ${name} is`));
  });

  it("takes the edge values of the number options", () => {
    const good = [{ wrapWidth: 1 }, { padding: 0 }, { minWidth: 0 }, { maxWidth: 0 }, { maxWidth: Infinity }, { maxLines: 1 }, { maxLines: Infinity }, { maxChars: 1 }, { maxChars: Infinity }, { maxLines: undefined, maxChars: undefined }];
    for (const o of good) {
      const l = layoutText("aa bb cc", base({ wrapWidth: 40, ...o }));
      expect(Number.isFinite(l.width) && l.width >= 0 && l.height >= 0, JSON.stringify(o)).toBe(true);
    }
  });

  it("adds a space only where the text has white space after a word, also when white space inside a piece collapses", () => {
    // UAX #14 breaks after the solidus, so the piece "a  /" holds a run of two spaces inside it and no space at its end.
    expect(layoutText("a  /b", base({ wrapWidth: 1000 })).lines).toEqual(["a /b"]);
    expect(layoutText("a  / b", base({ wrapWidth: 1000 })).lines).toEqual(["a / b"]);
  });
});

describe("textMeasures", () => {
  it("gives the raggedness of the lines before the last, and the cache hit share", () => {
    const m = createMeasurer(fake);
    const l = layoutText("aaaa aaaa aaaa aaaa aaaa", { font: FONT, measurer: m, lineHeight: 16, wrapWidth: 100 });
    const v = textMeasures(l, m.stats());
    const gap = (100 - l.widths[0]!) / 100;
    expect(v["text.raggedness"]).toBeCloseTo(gap * gap, 12);
    expect(v["text.lines"]).toBe(2);
    expect(v["text.cacheHit"]).toBeGreaterThan(0.5);
    expect(textMeasures(layoutText("a", base()))).toEqual({ "text.lines": 1, "text.raggedness": 0, "text.overflow": 0 });
  });

  it("has a spec for each measure", () => {
    expect(TEXT_MEASURES.map((s) => s.id)).toEqual(["text.lines", "text.raggedness", "text.overflow", "text.cacheHit", "text.ms"]);
  });
});

describe("the segmentation of typeset (L144)", () => {
  it("makes no Intl.Segmenter in a layout: the segmenters of typeset are the only ones", async () => {
    const Original = Intl.Segmenter;
    let made = 0;
    class Counting extends Original {
      constructor(...args: ConstructorParameters<typeof Original>) {
        super(...args);
        made++;
      }
    }
    (Intl as { Segmenter: unknown }).Segmenter = Counting;
    try {
      vi.resetModules();
      const fresh = await import("./text.ts");
      made = 0;
      const measurer = fresh.createMeasurer(fake);
      const r = mulberry32(9);
      for (let t = 0; t < 500; t++) fresh.layoutText(sentence(r), { font: FONT, measurer, lineHeight: 16, wrapWidth: 60, maxLines: 2, wordBreak: "anywhere" });
      expect(made).toBe(0);
    } finally {
      (Intl as { Segmenter: unknown }).Segmenter = Original;
    }
  });

  it("leaves the word rule in typeset: no file of this package splits a text at the break places", () => {
    const files = ["./", "../scripts/"].flatMap((folder) => readdirSync(new URL(folder, import.meta.url)).filter((name) => name.endsWith(".ts")).map((name) => folder + name));
    expect(files).toContain("../scripts/text-words.ts");
    const copies = files.filter((file) => /import[^;]*\b(?:lineBreaks|wordBreaksOf)\b[^;]*from/.test(readFileSync(new URL(file, import.meta.url), "utf8")));
    expect(copies).toEqual([]);
  });

  it("breaks after a hyphen and between CJK characters, with no space in the line", () => {
    const hyphen = layoutText("well-known", base({ wrapWidth: 40 }));
    expect(hyphen.lines).toEqual(["well-", "known"]);
    const cjk = layoutText("日本語の文", base({ wrapWidth: 16 }));
    expect(cjk.lines).toEqual(["日本", "語の", "文"]);
    expect(cjk.widths[0]).toBe(Math.round(14.6 * TEXT_UNITS) / TEXT_UNITS);
  });

  it("keeps a no-break space in its word, and collapses the other white space to one space", () => {
    const nbsp = layoutText("10\u00a0km a", base({ wrapWidth: 40 }));
    expect(nbsp.lines).toEqual(["10\u00a0km", "a"]);
    expect(layoutText("a \t\n b", base()).lines).toEqual(["a b"]);
    expect(layoutText("  a  ", base()).lines).toEqual(["a"]);
  });

  it("puts no space in the one line of a text that has no white space", () => {
    const l = layoutText("well-known", base());
    expect(l.lines).toEqual(["well-known"]);
    expect(l.widths[0]).toBe(Math.round(10 * 7.3 * TEXT_UNITS) / TEXT_UNITS);
  });
});
