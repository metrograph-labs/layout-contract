// The stamp of a run of the joint bench (`docs/JOINT-BENCH.md`, "The resume of a run"). It reads the code that a pair runs, not a version number.
// This module uses Node and the bundler of `@mark1russell7/rigor-bench/code-stamp`, so the browser entry does not have it.
import { codeStamp, type CodeStamp } from "@mark1russell7/rigor-bench/code-stamp";
import { runStamp } from "./shard-run.ts";

/** The source files that each pair of the bench starts from, from the root of the repository. */
export const BENCH_ENTRIES: readonly string[] = Object.freeze(["packages/joint/src/runner.ts", "packages/joint/src/cover.ts"]);

/**
 * The engines of the bench. They stay outside the bundle, and the lock file gives each package that they pull in.
 * Each other package enters the bundle with only the code that the entries reach. So a release of such a package that changes no reached code keeps the stamp.
 */
export const BENCH_ENGINE_PACKAGES: readonly string[] = Object.freeze(["@mark1russell7/packing", "@mark1russell7/highways"]);

/** The facts of a run that the code does not hold. */
export interface BenchStampFacts {
  /** The name of the corpus. */
  readonly corpus: string;
  /** The version of the joint space (`BENCH_SPACE_VERSION`). */
  readonly space: string;
  /** The text of the option `--pair-budget`. A run with no budget has none. */
  readonly pairBudget?: string | undefined;
}

/** The stamp of a run, and the code stamp that it holds. */
export interface BenchStamp {
  /** The stamp in each pair line. Only records of the same stamp join. */
  readonly stamp: string;
  readonly code: CodeStamp;
}

/**
 * This function gives the stamp of a run of the bench in the checkout at `root`.
 * It holds the facts, the code that `BENCH_ENTRIES` reach, the lock closure of the engines and the Node major.
 * A release of the contract that changes only its version keeps the stamp. A change of the reached code, of an engine or of a package that an engine pulls in gives a new stamp.
 * The function refuses code that reads a file or the environment, because a bundle cannot see such an input.
 */
export async function benchStamp(root: string, facts: BenchStampFacts): Promise<BenchStamp> {
  const code = await codeStamp({
    cwd: root,
    entries: BENCH_ENTRIES,
    engines: { names: BENCH_ENGINE_PACKAGES, lockFile: "pnpm-lock.yaml", importer: "packages/joint" },
  });
  const { corpus, space, pairBudget } = facts;
  return { stamp: runStamp({ corpus, space, code: code.hash, ...(pairBudget === undefined ? {} : { pairBudget }) }), code };
}

/** This function gives the line of a stamp for a log. It has the hash of each part, so two logs show the part that moved a stamp. */
export function benchStampLine({ stamp, code }: BenchStamp): string {
  const short = (hash: string): string => hash.slice(0, 12);
  const engines = code.engines.map((e) => `${e.name}@${e.version}`).join(", ");
  return `Stamp ${stamp}: code ${short(code.parts.code)} from ${code.inputs.length} files, engines ${short(code.parts.engines)} (${engines}), Node ${code.parts.node}, bundler ${code.parts.bundler}.`;
}
