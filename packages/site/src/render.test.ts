import { describe, expect, it } from "vitest";
import { type JointData, latestFull, type NewsData, type SpaceFile } from "./data.ts";
import { countSourcesHtml, renderJoint } from "./joint.ts";
import { COUNT_SOURCES_SCHEMA } from "./kpi.ts";
import { renderNews } from "./news.ts";
import { renderSpace } from "./space.ts";

// The sections write HTML into a root element. A plain object stands in for the element, so the tests need no DOM.
interface FakeRoot {
  innerHTML: string;
  addEventListener(): void;
  querySelector(): null;
}
const fakeRoot = (): FakeRoot => ({ innerHTML: "", addEventListener() {}, querySelector: () => null });
const asElement = (root: FakeRoot): HTMLElement => root as unknown as HTMLElement;

const joint = Object.values(import.meta.glob<JointData>("../data/joint/*.json", { eager: true, import: "default" }));
/** The newest full joint run. The section shows it first, with its run, its date and its versions. A short run does not open the section (L132). */
const newest = latestFull(joint)!;
const spaces = Object.entries(import.meta.glob<SpaceFile>("../data/examples/*.json", { eager: true, import: "default" }));
const engineSpaces = Object.entries(import.meta.glob<SpaceFile>("../data/spaces/*.json", { eager: true, import: "default" }));
const news = Object.values(import.meta.glob<NewsData>("../data/news.json", { eager: true, import: "default" }))[0];

describe("the sections", () => {
  it("marks a cover run, and states that its floors do not compare", () => {
    const root = fakeRoot();
    renderJoint(asElement(root), [{ ...newest, cover: true }]);
    expect(root.innerHTML).toContain("cover run");
    expect(root.innerHTML).toContain("do not compare");
    renderJoint(asElement(root), [{ ...newest, cover: false }]);
    expect(root.innerHTML).not.toContain("cover run");
  });

  it("marks the rows of a run as a short run or a full run, with the run id", () => {
    const root = fakeRoot();
    renderJoint(asElement(root), [{ ...newest, short: false }]);
    expect(root.innerHTML).toContain('<span class="badge">full run</span>');
    expect(root.innerHTML).toContain(`Each row is of the full run ${newest.run}.`);
    expect(root.innerHTML).not.toContain('<span class="badge warn">short run</span>');
    renderJoint(asElement(root), [{ ...newest, cover: false, short: true, run: "7" }]);
    expect(root.innerHTML).toContain('<span class="badge warn">short run</span>');
    expect(root.innerHTML).toContain("Each row is of the short run 7.");
    renderJoint(asElement(root), [newest, { ...newest, cover: false, short: true, run: "7" }]);
    expect(root.innerHTML).toMatch(/· short run( · carry| · code bridge)? · run 7</);
    expect(root.innerHTML).toMatch(new RegExp(`· full run( · carry| · code bridge)? · run ${newest.run}<`));
  });

  it("marks the run of each counted name as a short run or a full run", () => {
    const source = { corpus: "joint-v3", date: "2026-11-08" };
    const html = countSourcesHtml({ schema: COUNT_SOURCES_SCHEMA, packers: [{ ...source, name: "beam", run: "7", kind: "short" }], routers: [{ ...source, name: "corners", run: "8", kind: "full" }] });
    expect(html).toContain("<strong>1 packers</strong> from the short run 7,");
    expect(html).toContain("<strong>1 routers</strong> from the full run 8,");
  });

  it("shows the date of the measure run next to the date of a carry, and the audit of a code bridge (L147)", () => {
    const root = fakeRoot();
    const carry = { run: "42428038369", date: "2026-11-08", kept: 6500 };
    renderJoint(asElement(root), [{ ...newest, date: "2026-11-10", carry }]);
    expect(root.innerHTML).toContain("2026-11-10 (measured 2026-11-08,");
    expect(root.innerHTML).toContain("run 42428038369");
    expect(root.innerHTML).toContain("kept 6,500 records");
    expect(root.innerHTML).toContain(">carry<");
    expect(root.innerHTML).not.toContain("code bridge");
    const code = { from: "8a5e2d3000000000000000000000000000000000", to: "1c41dda000000000000000000000000000000000", audit: 340, upper: 0.0111 };
    renderJoint(asElement(root), [{ ...newest, date: "2026-11-10", carry: { ...carry, code } }]);
    expect(root.innerHTML).toContain(">code bridge<");
    expect(root.innerHTML).toContain("<code>8a5e2d3</code>");
    expect(root.innerHTML).toContain("A code audit of 340 pairs gave no difference");
    expect(root.innerHTML).toContain("1.1 %");
    expect(root.innerHTML).toContain("the next full run measures each kept record again");
    // The newest data file can be a carry run, so this case removes the carry.
    const noCarry = Object.fromEntries(Object.entries(newest).filter(([k]) => k !== "carry")) as unknown as JointData;
    renderJoint(asElement(root), [noCarry]);
    expect(root.innerHTML).not.toContain("(measured ");
  });

  it("states the newest run that measured each of its records, and a carry does not move it", () => {
    const root = fakeRoot();
    const full = { ...Object.fromEntries(Object.entries(newest).filter(([k]) => k !== "carry")), run: "42428038369", date: "2026-11-08", short: false } as unknown as JointData;
    const carried = { ...newest, run: "50000000000", date: "2026-11-22", carry: { run: full.run, date: full.date, kept: 6500 } };
    renderJoint(asElement(root), [carried, full]);
    expect(root.innerHTML).toMatch(/The newest run that measured each of its records is <a [^>]*>run 42428038369<\/a> of 2026-11-08/);
    renderJoint(asElement(root), [carried]);
    expect(root.innerHTML).toContain("No run on this page measured each of its records.");
  });

  it(" with its run, its date and its versions", () => {
    const root = fakeRoot();
    renderJoint(asElement(root), joint);
    const d = newest;
    expect(root.innerHTML).toContain(`run ${d.run}`);
    expect(root.innerHTML).toContain(d.date);
    expect(root.innerHTML).toContain(d.headline.cell.best.pair);
    for (const [name, version] of Object.entries(d.versions)) expect(root.innerHTML).toContain(`${name} ${version}`);
    expect(root.innerHTML.match(/class="bar[ "]/g)?.length).toBe(d.headline.byRouter.length + d.headline.byPacker.length);
  });

  it("shows the example space with its label and its counts", () => {
    const root = fakeRoot();
    renderSpace(asElement(root), spaces.map(([path, file]) => ({ path, file })), "0.0.0");
    expect(root.innerHTML).toContain("Example");
    expect(root.innerHTML).toContain("finds no problems");
    expect(root.innerHTML).toContain("Base configs");
    expect(root.innerHTML).toContain("2026-10-28");
  });

  it("shows an engine space before the example, with its source", () => {
    const root = fakeRoot();
    renderSpace(asElement(root), [...spaces, ...engineSpaces].map(([path, file]) => ({ path, file })), "0.0.0");
    expect(root.innerHTML).toContain("Engine");
    expect(root.innerHTML).toContain("finds no problems");
    expect(root.innerHTML).toContain("highways");
    expect(root.innerHTML).toContain("(example)");
  });

  it("shows the news with a link for each pull request", () => {
    const root = fakeRoot();
    renderNews(asElement(root), news);
    for (const item of news!.items) for (const pr of item.prs) expect(root.innerHTML).toContain(`/pull/${pr}"`);
    expect(root.innerHTML).toContain('href="releases/"');
    expect(root.innerHTML).not.toContain("npmjs.com");
  });

  it("shows a note when no data is there", () => {
    const root = fakeRoot();
    renderJoint(asElement(root), []);
    expect(root.innerHTML).toContain("No joint benchmark result");
  });
});
