// The tests of the parts that each page shares.
import { parseHTML } from "linkedom";
import { expect, it } from "vitest";
import { markSection } from "./chrome.ts";

it("marks the link of one section with a value that a screen reader tells", () => {
  const { document } = parseHTML('<nav><a href="#joint">A</a><a href="#space">B</a></nav>');
  const links = [...document.querySelectorAll("a")] as unknown as HTMLAnchorElement[];
  const marks = (): (string | null)[] => links.map((a) => a.getAttribute("aria-current"));
  markSection(links, "joint");
  expect(marks()).toEqual(["location", null]);
  markSection(links, "space");
  expect(marks()).toEqual([null, "location"]);
});
