import * as geometry from "@mark1russell7/layout-geometry";
import { expect, it } from "vitest";
import * as contract from "./index.ts";

// The geometry is a package of its own. Code that imports it from the contract gets the same functions.
it("exports each value of the geometry package again, as the same value", () => {
  const names = Object.keys(geometry);
  expect(names.length).toBeGreaterThan(50);
  const again: Readonly<Record<string, unknown>> = { ...contract };
  expect(names.filter((name) => again[name] !== geometry[name as keyof typeof geometry])).toEqual([]);
});
