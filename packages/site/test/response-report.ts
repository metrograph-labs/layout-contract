// A small `response.json` for the tests of the response explorer and of the weekly refresh.
import { jointResponseFile } from "@layout-contract/joint";

/** This function gives the `response.json` of a small run: 6 specs with 2 packers, as `bench.mjs analyze` writes it. The first `skipped` records passed the time budget. */
export function report(skipped = 0): Record<string, unknown> {
  const inputs = [10, 100, 1000].flatMap((count) => ["rect", "circle"].map((containerShape) => ({ id: `c/${containerShape}.n${count}/s1`, hash: "h", cell: { count: String(count), containerShape } })));
  const rows = inputs.flatMap(({ id }) => ["rows", "shelf"].map((pack) => ({ strategy: `${pack}+plugs`, input: id, options: { pack, router: "plugs" }, measures: { "joint.fill": pack === "rows" ? 0.8 : 0.4 } }))).map((row, i) => (i < skipped ? { ...row, measures: {}, skipped: "over budget" } : row));
  const file = jointResponseFile(rows, { corpus: "c", inputs } as unknown as Parameters<typeof jointResponseFile>[1]);
  return { ...(JSON.parse(JSON.stringify(file)) as Record<string, unknown>), sample: { ...file.sample, of: 480 } };
}
