// The download of the pinned test file, with a fake host and no network.
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pinnedClient, type PinnedClient } from "polite-crawler/pinned";
import { expect, it, onTestFinished } from "vitest";
import { BIDI_CHARACTER_FILE, fetchBidiCharacterTest } from "../scripts/unicode-file.ts";

const TEXT = "0061;0;0;0;0\n";
const source = { url: "https://origin.example/file", sha256: createHash("sha256").update(TEXT).digest("hex") };

/** This function gives a client that gets the same answer for each request, with no real wait. */
function host(status: number, body: string): { client: PinnedClient; asked: string[] } {
  const asked: string[] = [];
  let now = 0;
  const { pace } = pinnedClient({ userAgent: "test/1.0", clock: { now: () => now, sleep: async (ms: number) => void (now += ms) } });
  const transport: PinnedClient["transport"] = async ({ url }) => {
    asked.push(url);
    return { status, statusText: `status ${status}`, headers: {}, body: "", bytes: new TextEncoder().encode(body) };
  };
  return { client: { pace, transport }, asked };
}

function folder(): string {
  const path = mkdtempSync(join(tmpdir(), "unicode-file-"));
  onTestFinished(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

it("keeps the pinned bytes in the folder, and sends no request the second time", async () => {
  const at = folder();
  const { client, asked } = host(200, TEXT);
  const first = await fetchBidiCharacterTest(at, client, source);
  expect(first).toMatchObject({ code: 0, path: join(at, BIDI_CHARACTER_FILE) });
  expect(readFileSync(first.path!, "utf8")).toBe(TEXT);
  expect(await fetchBidiCharacterTest(at, client, source)).toEqual(first);
  expect(asked).toHaveLength(1);
});

it("gives a warning and no path when the host is down", async () => {
  const got = await fetchBidiCharacterTest(folder(), host(503, "down").client, source);
  expect(got.code).toBe(0);
  expect(got.path).toBeUndefined();
  expect(got.line).toMatch(/^::warning .*503/u);
});

it.each([[200, "other bytes"], [404, "no such file"]])("fails when the pin is wrong: %i, %s", async (status, body) => {
  const got = await fetchBidiCharacterTest(folder(), host(status, body).client, source);
  expect(got.code).toBe(1);
  expect(got.path).toBeUndefined();
  expect(got.line).toMatch(/^::error /u);
});
