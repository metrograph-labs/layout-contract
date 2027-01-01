import * as geometry from "@mark1russell7/layout-geometry";
import * as plane from "@mark1russell7/layout-geometry/plane";
import { expect, it } from "vitest";
import * as contract from "./index.ts";
import * as records from "./records.ts";

// The geometry is a package of its own. Code that imports it from the contract gets the same functions.
it.each([
  { entry: "the root", from: contract, home: geometry, least: 70 },
  { entry: "/records", from: records, home: plane, least: 50 },
])("$entry exports each value of its part of the geometry package again, as the same value", ({ from, home, least }) => {
  const values = Object.entries(home);
  expect(values.length).toBeGreaterThan(least);
  const again: Readonly<Record<string, unknown>> = { ...from };
  expect(values.filter(([name, value]) => again[name] !== value).map(([name]) => name)).toEqual([]);
});
