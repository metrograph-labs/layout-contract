/**
 * This entry is a door for one MINOR version. The layout of a text is in `@mark1russell7/typeset/label`, and the
 * measures of a text are in the root of this package.
 *
 * @deprecated Import the layout from `@mark1russell7/typeset/label`, and the measures from `@mark1russell7/layout-contract`.
 */
import * as label from "@mark1russell7/typeset/label";
import { graphemes } from "@mark1russell7/typeset/segmentation";
import * as measures from "./text-measures.ts";

// Each export is the value or the type of its new home. It is a declaration of its own, because the bundler of the types drops a comment of a re-export.

/** @deprecated Import `canvasAdvance` from `@mark1russell7/typeset/label`. */
export const canvasAdvance: typeof label.canvasAdvance = label.canvasAdvance;
/** @deprecated Import `createMeasurer` from `@mark1russell7/typeset/label`. */
export const createMeasurer: typeof label.createMeasurer = label.createMeasurer;
/** @deprecated Import `createTextCharset` from `@mark1russell7/typeset/label`. */
export const createTextCharset: typeof label.createTextCharset = label.createTextCharset;
/** @deprecated Import `createTextLayoutCache` from `@mark1russell7/typeset/label`. */
export const createTextLayoutCache: typeof label.createTextLayoutCache = label.createTextLayoutCache;
/** @deprecated Import `DIGITS` from `@mark1russell7/typeset/label`. */
export const DIGITS: typeof label.DIGITS = label.DIGITS;
/** @deprecated Import `fontKey` from `@mark1russell7/typeset/label`. */
export const fontKey: typeof label.fontKey = label.fontKey;
/** @deprecated Import `layoutText` from `@mark1russell7/typeset/label`. */
export const layoutText: typeof label.layoutText = label.layoutText;
/** @deprecated Import `PRINTABLE_ASCII` from `@mark1russell7/typeset/label`. */
export const PRINTABLE_ASCII: typeof label.PRINTABLE_ASCII = label.PRINTABLE_ASCII;
/** @deprecated Import `TEXT_UNITS` from `@mark1russell7/typeset/label`. */
export const TEXT_UNITS: typeof label.TEXT_UNITS = label.TEXT_UNITS;

/** @deprecated Import `AdvanceFn` from `@mark1russell7/typeset/label`. */
export type AdvanceFn = label.AdvanceFn;
/** @deprecated Import `CanvasTextContext` from `@mark1russell7/typeset/label`. */
export type CanvasTextContext = label.CanvasTextContext;
/** @deprecated Import `MeasurerOptions` from `@mark1russell7/typeset/label`. */
export type MeasurerOptions = label.MeasurerOptions;
/** @deprecated Import `MeasurerStats` from `@mark1russell7/typeset/label`. */
export type MeasurerStats = label.MeasurerStats;
/** @deprecated Import `TextBidi` from `@mark1russell7/typeset/label`. */
export type TextBidi = label.TextBidi;
/** @deprecated Import `TextCharset` from `@mark1russell7/typeset/label`. */
export type TextCharset = label.TextCharset;
/** @deprecated Import `TextCharsetOptions` from `@mark1russell7/typeset/label`. */
export type TextCharsetOptions = label.TextCharsetOptions;
/** @deprecated Import `TextDirection` from `@mark1russell7/typeset/label`. */
export type TextDirection = label.TextDirection;
/** @deprecated Import `TextJustify` from `@mark1russell7/typeset/label`. */
export type TextJustify = label.TextJustify;
/** @deprecated Import `TextLayout` from `@mark1russell7/typeset/label`. */
export type TextLayout = label.TextLayout;
/** @deprecated Import `TextLayoutCache` from `@mark1russell7/typeset/label`. */
export type TextLayoutCache = label.TextLayoutCache;
/** @deprecated Import `TextLayoutCacheOptions` from `@mark1russell7/typeset/label`. */
export type TextLayoutCacheOptions = label.TextLayoutCacheOptions;
/** @deprecated Import `TextLayoutCacheStats` from `@mark1russell7/typeset/label`. */
export type TextLayoutCacheStats = label.TextLayoutCacheStats;
/** @deprecated Import `TextLayoutOptions` from `@mark1russell7/typeset/label`. */
export type TextLayoutOptions = label.TextLayoutOptions;
/** @deprecated Import `TextLineOrder` from `@mark1russell7/typeset/label`. */
export type TextLineOrder = label.TextLineOrder;
/** @deprecated Import `TextMeasurer` from `@mark1russell7/typeset/label`. */
export type TextMeasurer = label.TextMeasurer;
/** @deprecated Import `TextSizing` from `@mark1russell7/typeset/label`. */
export type TextSizing = label.TextSizing;

/** @deprecated Import `TEXT_MEASURES` from the root of this package. */
export const TEXT_MEASURES: typeof measures.TEXT_MEASURES = measures.TEXT_MEASURES;
/** @deprecated Import `textMeasures` from the root of this package. */
export const textMeasures: typeof measures.textMeasures = measures.textMeasures;
/** @deprecated Import `MeasuredText` from the root of this package. */
export type MeasuredText = measures.MeasuredText;
/** @deprecated Import `TextMeasureId` from the root of this package. */
export type TextMeasureId = measures.TextMeasureId;

/**
 * This function gives the grapheme clusters of a text.
 *
 * @deprecated Import `graphemes` from `@mark1russell7/typeset/segmentation`.
 */
export function graphemesOf(text: string): string[] {
  return [...graphemes(text)];
}
