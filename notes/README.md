# Notes

This folder holds changes that wait for a condition. Each change is a patch. Delete the patch after you apply it.

| Patch | Condition |
| --- | --- |
| `first-run-loop.patch` | None. It changes workflow files, so a person applies it. The daily check then does not read the runs of `sweep.yml`, because no first run uses that workflow |
| `geometry-mutation-lane.patch` | A person applies it, because it adds a workflow file. It gives `packages/geometry` a weekly mutation run. First install its tools: `pnpm add -w -D @mark1russell7/rigor-mutation @stryker-mutator/core @stryker-mutator/vitest-runner`. The lane has no score before its first run |
