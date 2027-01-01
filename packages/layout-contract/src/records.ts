// The records of a layout and the geometry to draw and to check them: the entry `/records`.
// It is a part of the root entry. It has no strategy space, no corpus, no search and no statistics, so a page loads little code with it.
export * from "./geometry.ts";
export * from "./plane.ts";
export * from "./shapes.ts";
export * from "./tolerance.ts";
export * from "./input.ts";
export * from "./output.ts";
export { outputProblems, regionProblems } from "./output-check.ts";
export * from "./record.ts";
export * from "./rules.ts";
export * from "./input-check.ts";
export * from "./turn.ts";
export * from "./resize.ts";
export * from "./anchor.ts";
export * from "./measures.ts";
export * from "./frame.ts";
export * from "./path.ts";
export * from "./picture.ts";
export * from "./nest.ts";
