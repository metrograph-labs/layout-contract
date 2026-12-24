// The page "Playground" in a small DOM: the buttons, the forms and the address during a run, and after a fault.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import manifestText from "../../joint/corpus/joint-v2/corpus.json?raw";
import { FakeWorker, openPage, type PageOptions, type TestPage } from "../test/page.ts";
import { buildCatalog } from "./build-catalog.ts";

const catalog = buildCatalog(manifestText, { packing: "test", highways: "test", contract: "test" });
vi.mock("./joint-catalog.ts", () => ({ catalog }));

const SPACE = "../data/spaces/highways.json";
const NAMED = "select+portfolio";

async function playground(options: PageOptions = {}): Promise<TestPage> {
  const page = openPage("playground", options);
  await import("./playground.ts");
  return page;
}
const worker = (): FakeWorker => FakeWorker.made.at(-1)!;
/** This function waits until the page did its open work, for example the import of a space. */
const settle = (): Promise<void> => vi.dynamicImportSettled();
const disabled = (page: TestPage, id: string): boolean => page.get(`#${id}`).hasAttribute("disabled");
/** A number box of the router of the first starting point. Its range starts at 0. */
const BEND_COST = '#pg-route [data-row="bendCost"] input[type="number"]';

beforeEach(() => vi.resetModules());
afterEach(() => {
  vi.doUnmock(SPACE);
  vi.unstubAllGlobals();
});

describe("the buttons of a run", () => {
  it("keeps the start disabled when a form changes during the run", async () => {
    const page = await playground();
    expect(disabled(page, "pg-start")).toBe(true);
    page.click('[data-recipe="zipper"]');
    expect(disabled(page, "pg-start")).toBe(true);
    expect(disabled(page, "pg-stop")).toBe(false);
    worker().answer();
    expect(disabled(page, "pg-start")).toBe(false);
    expect(disabled(page, "pg-stop")).toBe(true);
  });

  it("keeps the start disabled at the end of a run when the config is not good", async () => {
    const page = await playground();
    page.set(BEND_COST, "-1", "input");
    expect(page.get("#pg-ids").textContent).toContain("The config is not good");
    worker().answer();
    expect(disabled(page, "pg-start")).toBe(true);
  });

  it("tells that the worker did not load, and permits a new start", async () => {
    const page = await playground();
    worker().onerror?.({ message: "" } as ErrorEvent);
    expect(page.get("#pg-result").textContent).toContain("did not load");
    expect(disabled(page, "pg-start")).toBe(false);
    page.click("#pg-start");
    expect(FakeWorker.made).toHaveLength(2);
  });
});

describe("the result of a run", () => {
  it("shows the choices of its start and not the choices of the forms", async () => {
    const page = await playground({ hash: "#input=preset%3Asmall" });
    const before = page.hash();
    const input = new URLSearchParams(before.slice(1)).get("input")!;
    const other = [...page.document.querySelectorAll<HTMLElement>("[data-preset]")].map((b) => b.dataset["preset"]!).find((id) => `preset:${id}` !== input)!;
    page.click(`[data-preset="${other}"]`);
    page.get<HTMLInputElement>("#pg-compact").checked = true;
    page.set("#pg-compact", "on");
    expect(page.hash()).toContain("compact=1");
    worker().answer();
    const link = [...page.document.querySelectorAll<HTMLAnchorElement>("#pg-result a")].find((a) => a.textContent === "Compare each pair")!;
    expect(new URLSearchParams(link.getAttribute("href")!.split("#")[1]).get("input")).toBe(input);
    expect(page.get("#pg-result").textContent).not.toContain("the limit of the compaction");
  });
});

describe("the list of the pairs", () => {
  it("shows no pair of the benchmark for a custom config", async () => {
    const page = await playground({ hash: `#pair=${encodeURIComponent(NAMED)}` });
    expect(page.get<HTMLSelectElement>("#pg-named").value).toBe(NAMED);
    page.click('[data-recipe="fdeb"]');
    const name = page.get("#pg-ids .badge").textContent;
    expect(page.get<HTMLSelectElement>("#pg-named").value).toBe(name === "custom" ? "" : NAMED);
    expect(name).toBe("custom");
  });
});

describe("a stage form that waits for its space", () => {
  it("does not replace a newer starting point", async () => {
    const page = await playground();
    page.click('#pg-route [data-stages="true"]');
    page.click('[data-recipe="zipper"]');
    const hash = page.hash();
    await settle();
    expect(page.hash()).toBe(hash);
    expect(page.get('#pg-route [data-stages="false"]').getAttribute("aria-checked")).toBe("true");
  });

  it("stays closed after a second click on the form of one strategy", async () => {
    const page = await playground();
    page.click('#pg-route [data-stages="true"]');
    page.click('#pg-route [data-stages="false"]');
    await settle();
    expect(page.hash()).not.toContain("routeStages");
  });

  it("does not replace a starting point that came after the address", async () => {
    const page = await playground();
    page.go("#routeStages=%7B%7D");
    page.click('[data-recipe="zipper"]');
    await settle();
    expect(page.hash()).not.toContain("routeStages");
    expect(page.get('[data-recipe="zipper"]').getAttribute("aria-pressed")).toBe("true");
  });

  it("leaves the forms and the address when the file of the space does not load", async () => {
    vi.doMock(SPACE, () => {
      throw new Error("no network");
    });
    const page = await playground({ hash: "#routeStages=%7B%7D" });
    await settle();
    expect(page.get("#pg-result").textContent).toContain("did not open the stages");
    expect(page.document.querySelector("#pg-route select")).not.toBeNull();
    expect(page.document.querySelector("#pg-input [data-preset]")).not.toBeNull();
    expect(page.hash()).toBe("#routeStages=%7B%7D");
  });
});

describe("a number box", () => {
  it("does not read an empty box as 0", async () => {
    const page = await playground();
    page.set(BEND_COST, "2", "input");
    expect(page.get("#pg-ids").textContent).not.toContain("The config is not good");
    page.set(BEND_COST, "", "input");
    expect(page.get("#pg-ids").textContent).toContain("The config is not good");
  });
});

describe("the browser", () => {
  it("tells that a copy failed when the browser refuses the clipboard", async () => {
    const page = await playground({ clipboard: { writeText: () => Promise.reject(new Error("refused")) } });
    page.click("#pg-copy");
    await vi.waitFor(() => expect(page.get("#pg-copy").textContent).toBe("Copy failed"));
  });

  it("opens the page when the browser refuses the store", async () => {
    const page = await playground({ store: "refused" });
    expect(page.document.querySelector("#pg-route select")).not.toBeNull();
    page.click("#theme");
    expect(page.get("#theme").textContent).toBe("Theme: light");
  });
});
