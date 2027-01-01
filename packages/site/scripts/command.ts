// The commands and the warnings of the two scripts that refresh the data of the site: weekly-data.ts and vector-data.ts.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createPrinter, type Printer } from "@mark1russell7/text/print";

/** The repository of the CI runs. */
export const REPO: string = process.env["GITHUB_REPOSITORY"] ?? "metrograph-labs/layout-contract";
/** The time limit of one command, in milliseconds. The files of a run have some megabytes. */
const LIMIT_MS = 120_000;
/** The folder of the package. */
export const site: string = fileURLToPath(new URL("../", import.meta.url));

/** The printer of the scripts. */
export const printer: Printer = createPrinter({ out: process.stdout });

/** This function prints a warning. In a CI run, the line has the mark of a warning of the run. */
export function warn(message: string): void {
  printer.line(`${process.env["GITHUB_ACTIONS"] === "true" ? "::warning::" : "Warning: "}${message.replaceAll("\n", " ")}`);
}

/** This function starts a command with no shell and gives its output. A failed command throws its error text. */
export function run(command: string, args: readonly string[]): string {
  const r = spawnSync(command, args, { cwd: site, encoding: "utf8", timeout: LIMIT_MS, maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`${command} ${args.slice(0, 3).join(" ")} failed: ${(r.error?.message ?? r.stderr).trim()}`);
  return r.stdout;
}
