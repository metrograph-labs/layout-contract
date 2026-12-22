// The download of `BidiCharacterTest.txt` of Unicode 17.0.0 for `src/text-bidi.test.ts`.
//
//   node scripts/unicode-file.ts <folder>
//
// The repository does not hold the file. The job `bidi` of `.github/workflows/ci.yml` keeps it in a folder of the runner.
// The bytes must have the SHA-256 of the pin. The download is `polite-crawler/pinned`: one request at a time, with the backoff of the host.
// The step output `path` has the path of the file. When the host gives no answer, the script writes a warning and no output, and it exits with 0,
// because the fault is not in the change. When the host gives other bytes or has no such file, the pin is wrong, and the script exits with 1.
import { appendFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isNoRead, pinnedClient, pinnedFile, type NoRead, type PinnedClient, type PinnedSource } from "polite-crawler/pinned";

/** The name of the file in its folder. */
export const BIDI_CHARACTER_FILE = "BidiCharacterTest-17.0.0.txt";

/** The origin of the file and its pin: the pin of the conformance gate of `@mark1russell7/typeset`. */
export const BIDI_CHARACTER_SOURCE: PinnedSource = {
  url: "https://www.unicode.org/Public/17.0.0/ucd/BidiCharacterTest.txt",
  sha256: "a3e6e905ab5afbe318a96df5401d0372a04cd73ef139ab5e3cf0ae241c255488",
};

/** The result of a download: the exit code, the line for the log, and the path when the file is there. */
export interface Fetched {
  readonly code: 0 | 1;
  readonly line: string;
  readonly path?: string;
}

/** This function tells if a new run cannot help: the origin gave other bytes, or it has no such file. */
function isPinFault(error: NoRead): boolean {
  return /^(?:the SHA-256 is |404\b|410\b)/u.test(error.tries.at(-1)?.result ?? "");
}

/** This function puts the file in the folder. A file with the correct bytes in the folder needs no request. */
export async function fetchBidiCharacterTest(folder: string, client: PinnedClient, source: PinnedSource = BIDI_CHARACTER_SOURCE): Promise<Fetched> {
  try {
    await pinnedFile(client, folder, BIDI_CHARACTER_FILE, source);
    const path = join(folder, BIDI_CHARACTER_FILE);
    return { code: 0, line: `The file is ${path}.`, path };
  } catch (error) {
    if (!isNoRead(error)) throw error;
    const tries = error.tries.map((one) => `${one.url}: ${one.result}`).join("; ");
    return isPinFault(error)
      ? { code: 1, line: `::error title=BidiCharacterTest::The pin of the file is wrong. ${tries}` }
      : { code: 0, line: `::warning title=BidiCharacterTest: no read::The host gave no file, so the job compared no line. ${tries}` };
  }
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const folder = process.argv[2];
  if (folder === undefined) throw new Error("Usage: node scripts/unicode-file.ts <folder>");
  const client = pinnedClient({ userAgent: "layout-contract-tests/1.0 (+https://github.com/metrograph-labs/layout-contract)", timeoutMs: 60_000 });
  const { code, line, path } = await fetchBidiCharacterTest(resolve(folder), client);
  process.stdout.write(`${line}\n`);
  const output = process.env["GITHUB_OUTPUT"];
  if (path !== undefined && output) appendFileSync(output, `path=${path}\n`);
  process.exitCode = code;
}
