// The page "Compare all pairs" in a small DOM: its buttons during a run, its links and a browser that refuses the store.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import manifestText from "../../joint/corpus/joint-v2/corpus.json?raw";
import { FakeWorker, openPage, type PageOptions, type TestPage } from "../test/page.ts";
import { buildCatalog } from "./build-catalog.ts";

const catalog = buildCatalog(manifestText, { packing: "test", highways: "test", contract: "test" });
vi.mock("./joint-catalog.ts", () => ({ catalog }));
vi.mock("virtual:compare-counts", () => ({ default: undefined }));

/** The address of one pair without lanes, so a run is short. */
const ONE = `#packs=${encodeURIComponent(catalog.benchPacks[0]!.id)}&routers=corners&joint=`;

async function compare(options: PageOptions = {}): Promise<TestPage> {
  const page = openPage("compare", { hash: ONE, ...options });
  await import("./compare.ts");
  return page;
}
const worker = (): FakeWorker => FakeWorker.made.at(-1)!;
const disabled = (page: TestPage, id: string): boolean => page.get(`#${id}`).hasAttribute("disabled");

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

describe("the compare page", () => {
  it("keeps the start disabled during a run when the setup changes", async () => {
    const page = await compare();
    page.click('[data-all="packs"]');
    expect(disabled(page, "start")).toBe(true);
    expect(disabled(page, "stop")).toBe(false);
    worker().answer();
    expect(disabled(page, "start")).toBe(false);
    expect(disabled(page, "stop")).toBe(true);
  });

  it("keeps the start disabled at the end of a run when the setup has no pair", async () => {
    const page = await compare();
    page.click('[data-none="packs"]');
    worker().answer();
    expect(disabled(page, "start")).toBe(true);
  });

  it("links a card to the input of its run and not to the input of the setup", async () => {
    const page = await compare();
    const input = new URLSearchParams(page.hash().slice(1)).get("input")!;
    const other = [...page.document.querySelectorAll<HTMLElement>("[data-preset]")].map((b) => b.dataset["preset"]!).find((id) => `preset:${id}` !== input)!;
    page.click(`[data-preset="${other}"]`);
    worker().answer();
    const href = page.get<HTMLAnchorElement>("#cards .pc-open").getAttribute("href")!;
    expect(new URLSearchParams(href.split("#")[1]).get("input")).toBe(input);
  });

  it("tells that the worker did not load, and permits a new start", async () => {
    const page = await compare();
    worker().onerror?.({ message: "" } as ErrorEvent);
    expect(page.get("#status").textContent).toContain("did not load");
    expect(disabled(page, "start")).toBe(false);
  });

  it("opens the page when the browser refuses the store", async () => {
    const page = await compare({ store: "refused" });
    expect(page.document.querySelectorAll("#setup-packs [data-pack]").length).toBeGreaterThan(0);
  });

  it("has no comma in an id, because the address joins the ids with a comma", () => {
    const ids = [...catalog.benchPacks, ...catalog.extraPacks].map((p) => p.id).concat(catalog.routers, catalog.jointPairs.map((j) => j.pair));
    expect(ids.filter((id) => id.includes(","))).toEqual([]);
  });
});
