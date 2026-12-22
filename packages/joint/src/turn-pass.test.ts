import { type LayoutBox, type LayoutInput, packHard, type PackOutput } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import { PORTS_TERM } from "./co-terms.ts";
import { energyOfPack, turnPass } from "./turn-pass.ts";

const box = (id: string, w: number, h: number, more: Partial<LayoutBox> = {}): LayoutBox => ({ id, w, h, ...more });
/** Box `a` has its port on the top side, and `b` is on the right of `a`. A turn moves the port to the right side. */
const input = (a: Partial<LayoutBox> = {}): LayoutInput => ({
  schema: "layout-input/1",
  id: "t",
  container: { fixed: "none" },
  boxes: [box("a", 20, 20, { turnable: true, ports: [{ id: "p", side: "top", along: 0.5 }], ...a }), box("b", 20, 20)],
  edges: [{ id: "e", source: "a", target: "b", sourcePort: "p" }],
});
const at = (x: number): PackOutput => ({ placements: [{ id: "a", x: 0, y: 0 }, { id: "b", x, y: 0 }], overflow: [], size: { w: 100, h: 20 }, moved: [] });

describe("turnPass", () => {
  it("turns a port to its link", () => {
    const { output, turned } = turnPass(input(), at(60), PORTS_TERM);
    expect(turned).toBe(1);
    expect(output.placements[0]).toEqual({ id: "a", x: 0, y: 0, turn: 90 });
    // The port goes from (10, 0) to (20, 10), and the center of `b` is (70, 10).
    expect(energyOfPack(input(), output, PORTS_TERM)).toBeCloseTo(50 / 20, 12);
    expect(energyOfPack(input(), at(60), PORTS_TERM)).toBeGreaterThan(50 / 20);
  });

  it("does not turn a box without `turnable`, a locked box, or a box in the good turn", () => {
    expect(turnPass(input({ turnable: false }), at(60), PORTS_TERM).turned).toBe(0);
    expect(turnPass(input({ locked: true, x: 0, y: 0 }), at(60), PORTS_TERM).turned).toBe(0);
    const once = turnPass(input(), at(60), PORTS_TERM).output;
    expect(turnPass(input(), once, PORTS_TERM)).toEqual({ output: once, turned: 0 });
  });

  it("refuses a turn that breaks a hard rule", () => {
    // The turn of a box of 10 by 40 takes 15 units more on each side, so it goes on box `b` and out of the container.
    const tall = input({ w: 10, h: 40 });
    const start: PackOutput = { ...at(12), size: { w: 32, h: 40 } };
    const { output, turned } = turnPass(tall, start, PORTS_TERM);
    expect(turned).toBe(0);
    expect(packHard(tall, output)).toEqual(packHard(tall, start));
  });
});
