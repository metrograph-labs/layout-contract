// The words of a text in the 0.2.21 build and in this build, for the parity tests of `layoutText`.
// A parity test expects the result of 0.2.21 only for a text with the same words in the two builds.
import { createMeasurer, layoutText } from "@mark1russell7/typeset/label";
import { graphemes } from "@mark1russell7/typeset/segmentation";

/** A grapheme cluster of white space only. A space with a combining mark after it is one cluster that is not white space only. */
const WHITE_CLUSTER = /^\s+$/u;

/**
 * This function gives the words of 0.2.21 as JSON: the text split at each grapheme cluster of white space.
 * So a combining mark after a space stays in the word of the space, as in 0.2.21.
 */
export function oldWords(text: string): string {
  const words: string[] = [];
  let word = "";
  for (const cluster of graphemes(text)) {
    if (!WHITE_CLUSTER.test(cluster)) {
      word += cluster;
      continue;
    }
    if (word !== "") words.push(word);
    word = "";
  }
  if (word !== "") words.push(word);
  return JSON.stringify(words);
}

/** Each character is wider than the line of `breakWords`, so each break place ends a line. */
const wide = createMeasurer((text) => text.length);

/**
 * This function gives the words of `layoutText` as JSON: the lines at a width that no word fits. So the word rule and its white space stay in typeset.
 * The test of `LineBreakTest.txt` holds these words against the file of Unicode.
 */
export function breakWords(text: string): string {
  return JSON.stringify(layoutText(text, { font: "1px words", measurer: wide, lineHeight: 1, wrapWidth: 0.001 }).lines.filter((line) => line !== ""));
}
