// The visual order of the lines of a layout, with the levels of UAX #9 from `@mark1russell7/typeset/bidi`.
// This module is internal: `./text` exports its types only.
import { bidiClass, bracketOf, removed, resolveLevels, visualIndexes, type BidiClass } from "@mark1russell7/typeset/bidi";

/** The direction of a text. `auto` takes the direction of the first strong character (the rules P2 and P3 of UAX #9). */
export type TextDirection = "ltr" | "rtl" | "auto";

/** The levels and the visual order of one line. Each index is the index of a code point of the line. */
export interface TextLineOrder {
  /** The embedding level of each code point. An odd level is right to left. A character that the rule X9 of UAX #9 removes has the value -1. */
  readonly levels: readonly number[];
  /** The indexes of the code points from left to right. It omits each code point with the level -1. */
  readonly order: readonly number[];
}

/** The bidirectional result of a layout. */
export interface TextBidi {
  /** The direction of the text. A renderer aligns the start of each line with it. */
  readonly direction: "ltr" | "rtl";
  /** One entry for each line of the layout. */
  readonly lines: readonly TextLineOrder[];
}

/** One line of a layout: the text, and the part that the layout added after the characters of the source. */
export interface AddedLine {
  readonly text: string;
  /** The count of the UTF-16 units at the end of the line that are not in the source: a hyphen or an ellipsis. */
  readonly added: number;
  /** This value is `true` when the added part is a hyphen. */
  readonly hyphen: boolean;
}

/**
 * The code points that can give a level above 0 in a text with the direction `auto` or `ltr`.
 * They are the blocks of the right-to-left scripts, and the controls of UAX #9.
 * A test compares this pattern with the bidi class of each code point.
 */
const REORDERED = /[\u0590-\u08ff\u200f\u202a-\u202e\u2066-\u2069\ufb1d-\ufdff\ufe70-\ufeff\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;

/** This function tells if the visual order of a text can differ from its logical order. */
export function canReorder(text: string, direction: TextDirection): boolean {
  return direction === "rtl" || REORDERED.test(text);
}

/** The classes that the rule L1 puts at the level of the paragraph at the end of a line. */
const TRAILING: ReadonlySet<BidiClass> = /* @__PURE__ */ new Set<BidiClass>(["WS", "FSI", "LRI", "RLI", "PDI"]);

/** The levels of a text as one paragraph. */
interface Resolved {
  readonly classes: readonly BidiClass[];
  readonly levels: readonly number[];
  readonly level: number;
}

/** This function resolves a text as one paragraph. A paragraph separator (class `B`) that stays in a word counts as white space, because the layout has one paragraph. */
function resolveOne(text: string, direction: 0 | 1 | "auto"): Resolved {
  const points = Array.from(text, (c) => c.codePointAt(0)!);
  const classes = points.map((p) => {
    const c = bidiClass(p);
    return c === "B" ? "WS" : c;
  });
  const { levels, paragraphs } = resolveLevels(classes, points.map(bracketOf), direction);
  return { classes, levels, level: paragraphs[0]?.level ?? (direction === 1 ? 1 : 0) };
}

/**
 * This function gives the levels and the visual order of each line. `paragraph` is the text of all the lines, with one space for each run of white space.
 *
 * The levels come from the whole paragraph, and the rules L1 and L2 of UAX #9 apply to each line. A hyphen gets the level of the character before it.
 * An ellipsis gets the levels of its own text in the direction of the paragraph, so an ellipsis of letters stays readable.
 */
export function orderLines(paragraph: string, lines: readonly AddedLine[], direction: TextDirection): TextBidi {
  const all = resolveOne(paragraph, direction === "auto" ? "auto" : direction === "rtl" ? 1 : 0);
  let unit = 0;
  let point = 0;
  const orders = lines.map(({ text, added, hyphen }): TextLineOrder => {
    const body = text.slice(0, text.length - added);
    // A line does not start with the space of the gap before it.
    if (!paragraph.startsWith(body, unit) && paragraph[unit] === " ") {
      unit++;
      point++;
    }
    const start = point;
    unit += body.length;
    for (const _ of body) point++;
    const levels = all.levels.slice(start, point);
    if (added === 0) {
      for (let i = levels.length - 1; i >= 0 && (levels[i] === removed || TRAILING.has(all.classes[start + i]!)); i--) if (levels[i] !== removed) levels[i] = all.level;
    } else if (hyphen) {
      const last = levels.findLast((l) => l !== removed) ?? all.level;
      for (const _ of text.slice(body.length)) levels.push(last);
    } else levels.push(...resolveOne(text.slice(body.length), all.level === 1 ? 1 : 0).levels);
    return { levels, order: visualIndexes({ levels, paragraphs: [{ start: 0, end: levels.length, level: all.level }] }) };
  });
  return { direction: all.level === 1 ? "rtl" : "ltr", lines: orders };
}
