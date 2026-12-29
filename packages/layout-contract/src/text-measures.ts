import type { MeasureSpec } from "./measures.ts";

/** The id of a text measure. `docs/TEXT.md` gives the definitions. */
export type TextMeasureId = "text.lines" | "text.raggedness" | "text.overflow" | "text.cacheHit" | "text.ms";

/** The specs of the text measures. */
export const TEXT_MEASURES: readonly MeasureSpec<TextMeasureId>[] = /* @__PURE__ */ Object.freeze([
  { id: "text.lines", unit: "count", direction: "lower", min: 1, max: Infinity, minEffect: 0, family: "text" },
  { id: "text.raggedness", unit: "share", direction: "lower", min: 0, max: 1, minEffect: 0.005, family: "text" },
  { id: "text.overflow", unit: "wrap widths", direction: "lower", min: 0, max: Infinity, floor: 0, tol: 0, minEffect: 0, family: "text", role: "guard" },
  { id: "text.cacheHit", unit: "share", direction: "higher", min: 0, max: 1, family: "text", role: "diagnostic" },
  { id: "text.ms", unit: "milliseconds", direction: "lower", min: 0, max: Infinity, family: "text", role: "time" },
] as const);

/** The values of a text layout that the measures read. A `TextLayout` has them. */
export interface MeasuredText {
  /** The width of each line, in pixels. */
  readonly widths: readonly number[];
  readonly lineCount: number;
  /** The width that the lines keep, in pixels. A text on one line at its natural width does not have it. */
  readonly wrapWidth?: number;
}

/**
 * This function gives the measures of a layout. `text.raggedness` is the mean of `((wrapWidth - width) / wrapWidth)^2` over the lines before the last line.
 * `text.overflow` is the largest excess of a line over `wrapWidth`, as a share of `wrapWidth`. A text on one line gives 0 for the two values.
 * With `stats`, the measures also hold `text.cacheHit`: the hits divided by the requests.
 */
export function textMeasures(layout: MeasuredText, stats?: { readonly requests: number; readonly hits: number }): Partial<Record<TextMeasureId, number>> {
  const w = layout.wrapWidth;
  const body = layout.widths.slice(0, -1);
  const raggedness = w === undefined || body.length === 0 ? 0 : body.reduce((s, x) => s + (Math.max(0, w - x) / w) ** 2, 0) / body.length;
  const overflow = w === undefined ? 0 : Math.max(0, ...layout.widths.map((x) => (x - w) / w));
  return {
    "text.lines": layout.lineCount,
    "text.raggedness": raggedness,
    "text.overflow": overflow,
    ...(stats === undefined ? {} : { "text.cacheHit": stats.requests === 0 ? 0 : stats.hits / stats.requests }),
  };
}
