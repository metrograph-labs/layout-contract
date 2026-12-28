# Notes

This folder holds changes that wait for a condition. Each change is a patch. Delete the patch after you apply it.

## The switch of the nightly sweep to the spaces of the engines

[SWEEP.md](../docs/SWEEP.md), "The switch to the engine spaces", gives the plan. The switch has two patches:

- `sweep-space-engines.patch` sets `SWEEP_SPACE` to `engines` and changes the test of the default space. It also changes the workflow `surrogate-pairs.yml`.
- `sweep-space-engines-docs.patch` changes the text of `docs/SWEEP.md` and `docs/ROADMAP.md`. Another change of these rows can make this patch stale. Then write the text by hand.

**Condition:** one night on the spaces of the engines ended with success in CI. This command starts such a night, and the night does not push its data:

```sh
gh workflow run sweep.yml -R metrograph-labs/layout-contract --ref main -f space=engines -f budget-minutes=240
```

The queue of the first runs also starts this night ([SITE.md](../docs/SITE.md)). Do not start a second one while a run of the queue waits.

**Apply the patches** in a new branch:

```sh
git apply notes/sweep-space-engines.patch
git apply notes/sweep-space-engines-docs.patch
```

The next scheduled night then starts a new epoch. The coverage surrogate has no record of the nights of this epoch, because the space has constraints. Without the change of `surrogate-pairs.yml`, that weekly workflow fails on such an epoch. With it, the job states the reason and makes no artifact.

## The repair of the endless search in highways

`highways-free-space.patch` is the repair of `packages/core/src/free-space.ts` for the repository of highways. `highways-free-space.md` is the draft of the text of its pull request. Nobody posted this text. Until a release has the repair, `patches/` has the same change for this repository ([SWEEP.md](../docs/SWEEP.md), "The memory of a shard").

**Condition:** a version of highways on npm has the repair. Then remove the two files, the entry of `patchedDependencies` in `pnpm-workspace.yaml` and the file in `patches/`.
