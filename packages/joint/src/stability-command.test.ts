import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { epochName } from "../scripts/epoch-name.ts";
import { SET_V2 } from "./corpus.ts";
import { SWEEP_SPACES } from "./sweep-space.ts";

const root = join(import.meta.dirname, "..");
const dir = mkdtempSync(join(tmpdir(), "stability-command-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("the command of the stability read", () => {
  it.each(SWEEP_SPACES)("accepts an epoch of the space %s, and refuses a map of another epoch than the state before it measures", { timeout: 60_000 }, (space) => {
    const [state, map, out] = ["state.json", "efficacy.json", "stability.json"].map((name) => join(dir, name)) as [string, string, string];
    writeFileSync(state, JSON.stringify({ epoch: epochName(SET_V2, space), corpus: SET_V2, configs: {}, values: {}, inputs: [] }));
    writeFileSync(map, JSON.stringify({ epoch: "other_space-1", fronts: [], profiles: [] }));
    const run = spawnSync(process.execPath, [join(root, "scripts/stability.ts"), state, out, `--configs=${map}`, "--maxBoxes=2"], { cwd: root, encoding: "utf8" });
    expect(run.stderr).toContain("is of the epoch other_space-1");
    expect(run.status).toBe(1);
    expect(existsSync(out)).toBe(false);
  });
});
