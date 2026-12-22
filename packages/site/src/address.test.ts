// The tests of the state in the address: a page reads it at the start and at each change of the hash.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { followAddress } from "./address.ts";

const events = new EventTarget();
const address = { hash: "" };

/** This function does what a browser does for a link that changes only the hash. */
function open(hash: string): void {
  address.hash = hash;
  events.dispatchEvent(new Event("hashchange"));
}

beforeEach(() => {
  address.hash = "";
  vi.stubGlobal("location", address);
  vi.stubGlobal("addEventListener", events.addEventListener.bind(events));
  vi.stubGlobal("removeEventListener", events.removeEventListener.bind(events));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the state of a page in the address", () => {
  it("reads the hash at the start, and reads it again after a second link", () => {
    const seen: string[] = [];
    address.hash = "#input=preset:a";
    const stop = followAddress((h) => seen.push(h.get("input") ?? "none"));
    expect(seen).toEqual(["preset:a"]);
    open("#input=preset:b");
    open("");
    expect(seen).toEqual(["preset:a", "preset:b", "none"]);
    stop();
    open("#input=preset:c");
    expect(seen).toHaveLength(3);
  });

  it("keeps the plus sign, the comma and the percent sign of a value", () => {
    const seen: (string | null)[] = [];
    const stop = followAddress((h) => seen.push(h.get("pair")));
    for (const pair of ["select+portfolio", "a,b+c", "50%+1&2"]) open(`#${new URLSearchParams({ pair }).toString()}`);
    expect(seen).toEqual([null, "select+portfolio", "a,b+c", "50%+1&2"]);
    stop();
  });

  it("ignores an anchor after the start, so the skip link keeps the view", () => {
    const seen: string[] = [];
    address.hash = "#main";
    const stop = followAddress((h) => seen.push(h.toString()));
    expect(seen).toHaveLength(1);
    open("#main");
    expect(seen).toHaveLength(1);
    stop();
  });
});
