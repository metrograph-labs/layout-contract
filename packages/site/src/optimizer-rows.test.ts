// The rows of the optimizer pairs on the site (docs/OPTIMIZER.md, "The pairs in the bench").
// The first test fails when a pair of the optimizer has no row in the data of the joint benchmark.
import { optimizeEntries, pairId } from "@layout-contract/joint/browser";
import { describe, expect, it } from "vitest";
import type { CellView, JointData } from "./data.ts";
import { renderJoint } from "./joint.ts";

const files = Object.values(import.meta.glob<JointData>("../data/joint/*.json", { eager: true, import: "default" }));
/** Each optimizer pair with its base pair: the named strategy that gives the start, and the same router. */
const pairs = optimizeEntries().map((e) => ({ optimizer: pairId(e.id, e.router), base: pairId(e.pack, e.router) }));
const VIEWS = ["headline", "stress"] as const;

/** This function gives the names of a ranking. A group has the pairs with equal outputs, so it can have more names. */
const namesOf = (view: CellView): Set<string> => new Set(view.ranking.flatMap((row) => row.members));

/** This function gives the pairs of the optimizer and their base pairs that have no row in a view of the run. */
function lostRows(file: JointData): string[] {
  return VIEWS.flatMap((view) => {
    const names = namesOf(file[view]);
    return pairs.flatMap((p) => [p.optimizer, p.base]).filter((name) => !names.has(name)).map((name) => `${view}: ${name}`);
  });
}

/** The newest run with a row of an optimizer pair. */
const newest = files.filter((f) => VIEWS.some((view) => pairs.some((p) => namesOf(f[view]).has(p.optimizer)))).sort((a, b) => b.date.localeCompare(a.date) || b.run.localeCompare(a.run))[0];

describe("the rows of the optimizer pairs", () => {
  it("has a row for each optimizer pair and its base pair, on the headline and the stress inputs", () => {
    expect(pairs).toHaveLength(6);
    expect(newest, "No file of data/joint/ has an optimizer pair.").toBeDefined();
    expect(lostRows(newest!)).toEqual([]);
  });

  it("names a pair that lost its row", () => {
    const lost = pairs[0]!.optimizer;
    const file = { ...newest!, stress: { ...newest!.stress, ranking: newest!.stress.ranking.filter((row) => !row.members.includes(lost)) } };
    expect(lostRows(file)).toEqual([`stress: ${lost}`]);
  });

  it("shows each optimizer pair and its base pair in one table of the page", () => {
    const root = { innerHTML: "", addEventListener() {}, querySelector: () => null };
    // The page opens on the newest full run. A reader chooses the short run in the list, and this test opens it with the mark removed.
    renderJoint(root as unknown as HTMLElement, [{ ...newest!, short: false }]);
    const table = root.innerHTML.slice(root.innerHTML.indexOf("<tbody"));
    for (const p of pairs) {
      expect(table).toContain(p.optimizer);
      expect(table).toContain(p.base);
    }
    // The list has each run, also after a newer full run.
    const later: JointData = { ...files.find((f) => f.short !== true)!, run: "99999999999", date: "2099-01-01" };
    const all = { innerHTML: "", addEventListener() {}, querySelector: () => null };
    renderJoint(all as unknown as HTMLElement, [...files, later]);
    expect(all.innerHTML).toContain(`<option value="${newest!.run}"`);
  });
});
