# Notes

This folder holds changes that wait for a condition. Each change is a patch. Delete the patch after you apply it.

## `sweep-space-engines.patch`

This patch is the switch of the nightly sweep to the spaces of the two engines ([SWEEP.md](../docs/SWEEP.md), "The switch to the engine spaces").

**Condition:** one night on the spaces of the engines ended with success in CI. This command starts such a night, and the night does not push its data:

```sh
gh workflow run sweep.yml -R metrograph-labs/layout-contract --ref main -f space=engines -f budget-minutes=240
```

The queue of the first runs also starts this night ([SITE.md](../docs/SITE.md)). Do not start a second one while a run of the queue waits.

**Apply it** in a new branch:

```sh
git apply notes/sweep-space-engines.patch
```

The patch sets `SWEEP_SPACE` to `engines`, and changes the test of the default space and the docs. The next scheduled night then starts a new epoch. The coverage surrogate has no record of the nights of this epoch, because the space has constraints.
