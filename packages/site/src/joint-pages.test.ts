// The tests of the parts of the joint pages: the form, the input picker, the drawing and the jobs of the worker.
import { checkConfig, configId, joinConfigs, splitConfig, type LayoutRecord, type StrategyConfig } from "@mark1russell7/layout-contract";
import { describe, expect, it } from "vitest";
import manifestText from "../../joint/corpus/joint-v2/corpus.json?raw";
import { buildCatalog } from "./build-catalog.ts";
import { LANE_STAGE, laneFormSpace, LANE_NONE, OMIT, PACK_STAGE, pairOfConfigs, ROUTE_STAGE } from "./catalog.ts";
import { pairSvg } from "./draw.ts";
import { configOfState, formHtml, parseValue, stateOfConfig } from "./form.ts";
import { boxesOf, parsePicked, pickedText, pickerHtml, PRESETS, refOf, type Picked } from "./inputs.ts";
import { inputOf, laneRuns, operate } from "./jobs.ts";
import { crossingsText, pairView, throughText, VIEW_MEASURES, type RunJob, type WorkerMessage } from "./protocol.ts";

const catalog = buildCatalog(manifestText, { packing: "test", highways: "test", contract: "test" });
const facts = (engine: string) => ({ controls: catalog.controls.filter((c) => c.engine === engine), about: {} });

describe("the forms", () => {
  it("gives back each named pair of the joint space from its form states", () => {
    for (const [name, joint] of Object.entries(catalog.joint.named ?? {})) {
      const pack = configOfState(catalog.pack, PACK_STAGE, stateOfConfig(splitConfig(joint, "packing"), PACK_STAGE));
      const route = configOfState(catalog.route, ROUTE_STAGE, stateOfConfig(splitConfig(joint, "highways"), ROUTE_STAGE));
      const choice = joint.stages[`${catalog.lanes.engine}.${LANE_STAGE}`];
      const lanes: StrategyConfig[] = choice === undefined || choice === null ? [] : [configOfState(catalog.lanes, LANE_STAGE, stateOfConfig(splitConfig(joint, catalog.lanes.engine), LANE_STAGE))];
      expect(checkConfig(catalog.pack, pack)).toEqual([]);
      expect(checkConfig(catalog.route, route)).toEqual([]);
      for (const l of lanes) expect(checkConfig(catalog.lanes, l)).toEqual([]);
      expect(configId(catalog.joint, joinConfigs("joint", [pack, route, ...lanes])), name).toBe(configId(catalog.joint, joint));
      const pair = pairOfConfigs(catalog, pack, route);
      const lane = lanes[0]?.stages[LANE_STAGE];
      const id = lane === undefined || lane === null ? `${pair.pack.id}+${pair.router.id}` : laneRuns({ packs: [pair.pack], routers: [pair.router] }, lane).pairs[0];
      expect(id).toBe(name);
    }
  });

  it("draws the form of the joint options with the option of no lane pass", () => {
    const html = formHtml(laneFormSpace(catalog.lanes), LANE_STAGE, { option: "sides", params: {} }, { controls: [], about: {} }, "lane.");
    expect(html).toContain(`value="${LANE_NONE}"`);
    for (const p of ["passes", "clearance", "space", "cap"]) expect(html).toContain(`data-p="${p}"`);
    const iter = formHtml(laneFormSpace(catalog.lanes), LANE_STAGE, { option: "iter", params: {} }, { controls: [], about: {} }, "lane.");
    expect(iter).toContain(`data-p="rounds"`);
  });

  it("gives a custom pair an id with the start of its config id", () => {
    const pack = configOfState(catalog.pack, PACK_STAGE, { option: "rows", params: { samples: 16 } });
    const route = configOfState(catalog.route, ROUTE_STAGE, { option: catalog.routers[0]!, params: {} });
    const pair = pairOfConfigs(catalog, pack, route);
    expect(pair.pack.id).toMatch(/^rows~[0-9a-f]{6}$/);
    expect(pair.pack.options).toMatchObject({ samples: 16 });
  });

  it("gives a meta option the form of its member", () => {
    const html = formHtml(catalog.pack, PACK_STAGE, { option: "aspect-fit", params: {} }, facts("packing"), "p.");
    expect(html).toContain('data-option="p.m."');
    expect(html).toContain("<fieldset");
  });

  it("escapes the text of the form", () => {
    const html = formHtml(catalog.route, ROUTE_STAGE, { option: catalog.routers[0]!, params: {} }, { controls: [], about: { [catalog.routers[0]!]: "<script>x</script>" } }, "r.");
    expect(html).not.toContain("<script>");
  });

  it("parses the value of each kind of control", () => {
    expect(parseValue("bool", "", true)).toBe(true);
    expect(parseValue("enum", JSON.stringify(OMIT), false)).toBe(OMIT);
    expect(parseValue("enum", "1.5", false)).toBe(1.5);
    expect(parseValue("int", "7", false)).toBe(7);
  });
});

describe("the input picker", () => {
  it("reads back the text of each kind of choice", () => {
    const choices: Picked[] = [
      { kind: "preset", id: PRESETS[1]!.id },
      { kind: "corpus", id: catalog.inputs[5]!.id },
      { kind: "build", dims: PRESETS[2]!.dims, count: 20, seed: 4 },
    ];
    for (const p of choices) expect(parsePicked(catalog, pickedText(p))).toEqual(p);
  });

  it("reads back each value that the build form offers", () => {
    const first = Object.fromEntries(Object.entries(catalog.grid).map(([name, values]) => [name, values[0]!]));
    const lost = Object.entries(catalog.grid).flatMap(([name, values]) =>
      values.filter((value) => {
        const text = pickedText({ kind: "build", dims: { ...first, [name]: value }, count: 20, seed: 4 });
        const back = parsePicked(catalog, text);
        return back?.kind !== "build" || back.dims[name] !== value;
      }),
    );
    expect(lost).toEqual([]);
  });

  it("refuses a build text with a dimension that is not known, absent or in a bad form", () => {
    const pairs = Object.entries(catalog.grid).map(([name, values]) => `${name}=${values[0]!}`);
    expect(parsePicked(catalog, `build:20:4:${pairs.join(",")}`)).toBeDefined();
    for (const bad of [[...pairs, "nope=x"], pairs.slice(1), [`${pairs[0]!}=x`, ...pairs.slice(1)], [`${pairs[0]!}-`, ...pairs.slice(1)]])
      expect(parsePicked(catalog, `build:20:4:${bad.join(",")}`), bad.join(",")).toBeUndefined();
  });

  it("refuses a bad text", () => {
    for (const t of ["", "preset:nope", "corpus:joint-v2/nope", "build:7:1:a=b", "javascript:alert(1)"]) expect(parsePicked(catalog, t)).toBeUndefined();
  });

  it("disables the inputs above the cap", () => {
    const html = pickerHtml(catalog, { kind: "preset", id: "quick" }, catalog.compareMaxBoxes);
    const big = catalog.inputs.find((i) => i.boxes > catalog.compareMaxBoxes)!;
    expect(html).toContain(`value="${big.id}" disabled`);
  });

  it("offers the recorded sizes with a label that they have no bench result, and the source and notice of each table", () => {
    const html = pickerHtml(catalog, { kind: "build", dims: Object.fromEntries(Object.entries(catalog.grid).map(([k, v]) => [k, v[0]!])), count: 40, seed: 1 }, catalog.compareMaxBoxes);
    expect(html).toContain(">recorded-diagram-boxes (no bench result)<");
    expect(html).toContain(">recorded-git-blobs (no bench result)<");
    expect(html).toContain("https://github.com/eclipse-elk/elk-models/");
    expect(html).toContain("Regents of the University of California");
  });

  const withCorpora = (corpora: readonly string[]): string => {
    const pick = { kind: "build", dims: Object.fromEntries(Object.entries(catalog.grid).map(([k, v]) => [k, v[0]!])), count: 40, seed: 1 } as const;
    return pickerHtml(buildCatalog(manifestText, { packing: "test", highways: "test", contract: "test" }, false, undefined, [], corpora), pick, catalog.compareMaxBoxes);
  };

  it("keeps the label of the recorded sizes while no run of joint-v4 lands", () => {
    expect(withCorpora(["joint-v2", "joint-v3"])).toContain("no bench result");
  });

  it("drops the label of the recorded sizes when a run of joint-v4 lands, and keeps the sources", () => {
    const measured = withCorpora(["joint-v2", "joint-v4"]);
    expect(measured).not.toContain("no bench result");
    expect(measured).toContain(">recorded-diagram-boxes<");
    expect(measured).toContain("The sources of the recorded sizes");
    expect(measured).toContain("https://github.com/eclipse-elk/elk-models/");
  });

  it("builds an input of each recorded size, and names the size in its cell", () => {
    const dims = Object.fromEntries(Object.entries(catalog.grid).map(([k, v]) => [k, v[0]!]));
    const areas = (sizes: string) => {
      const { input, cell } = inputOf({ kind: "build", dims: { ...dims, sizes }, count: 40, seed: 2 });
      expect(cell["sizes"]).toBe(sizes);
      return input.boxes.map((b) => b.w * b.h);
    };
    const [diagram, blobs] = [areas("recorded-diagram-boxes"), areas("recorded-git-blobs")];
    expect(new Set(diagram).size).toBeGreaterThan(5);
    expect(blobs).not.toEqual(diagram);
    expect(inputOf({ kind: "build", dims: { ...dims, sizes: "uniform" }, count: 40, seed: 2 }).cell["sizes"]).toBe("uniform");
  });

  it("gives the reference and the count of boxes of a choice", () => {
    const row = catalog.inputs[0]!;
    expect(refOf(catalog, { kind: "corpus", id: row.id })).toEqual({ kind: "corpus", spec: row.spec, seed: row.seed, hash: row.hash });
    expect(boxesOf(catalog, { kind: "preset", id: "bundled" })).toBe(100);
  });
});

describe("the drawing", () => {
  it("draws the boxes and the routes, and escapes the label", () => {
    const svg = pairSvg({ w: 10, h: 10, boxes: [0, 0, 4, 4, 5, 5, 4, 4], routes: [[2, 2, 7, 7]] }, `a <b> "c"`);
    expect(svg).toContain('class="boxes"');
    expect(svg).toContain('class="routes"');
    expect(svg).not.toContain("<b>");
  });
});

describe("the crossings of a pair", () => {
  it("shows the partners beside the count, so a low count of a shared line does not read as a win", () => {
    expect(crossingsText({ "route.crossings": 3, "route.crossings.pairs": 41, "route.overlap.peak": 12 })).toBe("3, 41 between pairs of routes, at most 12 on one line");
    expect(crossingsText({ "route.crossings": 0 })).toBe("0");
    expect(crossingsText({})).toBe("–");
    for (const id of ["route.crossings", "route.crossings.pairs", "route.overlap.peak"]) expect(VIEW_MEASURES).toContain(id);
  });

  it("shows the routes through a circle by its true shape, and marks the count by the box as no fault", () => {
    const record = (shapes: Partial<LayoutRecord>): LayoutRecord => ({ strategy: "hole-degree+corners", ms: 1, deterministic: true, measures: { "route.through": 2 }, hard: { "route.no-pass-through": 7 }, ...shapes }) as unknown as LayoutRecord;
    const view = (r: LayoutRecord) => pairView({ record: r, pack: "hole-degree", router: "corners" });
    const circle = view(record({ shapes: ["circle"] }));
    expect(circle.breaks).toEqual({ "route.no-pass-through": 2 });
    expect(throughText(circle)).toBe("2 by the true shape, rule version 2 (7 by box, not a fault)");
    // A circle record with no count by the shape shows no fault.
    expect(view(record({ shapes: ["circle"], measures: {} })).breaks).toEqual({});
    const rect = view(record({ measures: {} }));
    expect(rect.breaks).toEqual({ "route.no-pass-through": 7 });
    expect(throughText(rect)).toBe("7");
  });

  it("states the key of the edges of the input", () => {
    const keyOf = (edgeShape: string, sizes: string): string => {
      const dims = { ...Object.fromEntries(Object.entries(catalog.grid).map(([k, v]) => [k, v[0]!])), edgeShape, sizes };
      const messages: WorkerMessage[] = [];
      operate({ job: 1, input: { kind: "build", dims, count: 10, seed: 1 }, packs: [], routers: [] } as unknown as RunJob, (m) => messages.push(m));
      const first = messages[0]!;
      return first.type === "input" ? first.input.edgeKey : first.type;
    };
    expect([keyOf("bundled", "uniform"), keyOf("random", "uniform")]).toEqual(["cluster", "random"]);
    expect([keyOf("bundled", "recorded-git-blobs"), keyOf("random", "recorded-git-blobs")]).toEqual(["cluster", "random"]);
  });
});

describe("the jobs of the worker", () => {
  it("posts the input, one view of each pair with the ranks, and the end", () => {
    const messages: WorkerMessage[] = [];
    const packs = catalog.benchPacks.slice(0, 2);
    const routers = catalog.routers.slice(0, 2).map((r) => ({ id: r, router: r, options: {} }));
    operate({ type: "run", job: 1, input: refOf(catalog, { kind: "preset", id: "quick" })!, packs, routers }, (m) => messages.push(m));
    expect(messages[0]!.type).toBe("input");
    const pairs = messages.filter((m) => m.type === "pair");
    expect(pairs).toHaveLength(4);
    expect(messages.at(-1)!.type).toBe("done");
    const last = pairs.at(-1)!;
    if (last.type !== "pair") throw new Error("no pair");
    expect(last.ranks).toHaveLength(4);
    expect(last.ranks.map((r) => r.rank)).toContain(1);
    for (const m of pairs) if (m.type === "pair" && m.view.skipped === undefined) expect(m.view.boxes.length).toBe(40);
  });

  it("operates only the lane pair of a lane choice, and the lane pairs and the iteration pairs of a job", () => {
    const input = refOf(catalog, { kind: "preset", id: "quick" })!;
    const packs = catalog.benchPacks.filter((p) => p.id === "rows");
    const routers = [{ id: "corners", router: "corners", options: {} }];
    const one: WorkerMessage[] = [];
    operate({ type: "run", job: 3, input, packs, routers, lane: { option: "sides", params: { passes: 1 } } }, (m) => one.push(m));
    const lanePairs = one.flatMap((m) => (m.type === "pair" ? [m.view.pair] : []));
    expect(lanePairs).toEqual(["lanes-sides.rows.corners+corners"]);
    const lane = catalog.jointPairs.find((j) => j.pair === "lanes-max.rows.corners+corners")!.lane!;
    const iter = catalog.jointPairs.find((j) => j.pair === "lanes-iter1.rows.corners+corners")!.iter!;
    const all: WorkerMessage[] = [];
    operate({ type: "run", job: 4, input, packs, routers, lanes: [lane], iterate: [iter] }, (m) => all.push(m));
    const views = all.flatMap((m) => (m.type === "pair" ? [m.view] : []));
    expect(views.map((v) => v.pair)).toEqual(["rows+corners", "lanes-max.rows.corners+corners", "lanes-iter1.rows.corners+corners"]);
    for (const v of views) expect([v.pack, v.router]).toEqual(["rows", "corners"]);
    const last = all.filter((m) => m.type === "pair").at(-1)!;
    if (last.type !== "pair") throw new Error("no pair");
    expect(last.total).toBe(3);
  });

  it("shows an optimizer pair next to its named strategy, with the pack and the router of the base pair", () => {
    const optimize = catalog.jointPairs.find((j) => j.pair === "lanes-optimize.rows.corners+corners")!.optimize!;
    const all: WorkerMessage[] = [];
    const packs = catalog.benchPacks.filter((p) => p.id === "rows");
    operate({ type: "run", job: 5, input: refOf(catalog, { kind: "preset", id: "quick" })!, packs, routers: [{ id: "corners", router: "corners", options: {} }], optimized: [optimize] }, (m) => all.push(m));
    const pairs = all.flatMap((m) => (m.type === "pair" ? [m] : []));
    expect(pairs.map((m) => [m.view.pair, m.view.pack, m.view.router, m.total])).toEqual([
      ["rows+corners", "rows", "corners", 2],
      ["lanes-optimize.rows.corners+corners", "rows", "corners", 2],
    ]);
    const { record, ranks, view } = pairs[1]!;
    expect(view.skipped).toBeUndefined();
    expect(record.measures["optimize.end"]).toBeLessThan(record.measures["optimize.start"]!);
    expect(view.boxes).not.toEqual(pairs[0]!.view.boxes);
    expect(ranks.map((r) => r.pair).sort()).toEqual(["lanes-optimize.rows.corners+corners", "rows+corners"]);
  });

  it("refuses an input of the corpus with another hash", () => {
    const row = catalog.inputs[0]!;
    expect(() => operate({ type: "run", job: 2, input: { kind: "corpus", spec: row.spec, seed: row.seed, hash: "bad" }, packs: [], routers: [] }, () => undefined)).toThrow(/hash/);
  });
});
