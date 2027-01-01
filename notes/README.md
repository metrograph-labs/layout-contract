# Notes

This folder holds changes that wait for a condition. Each change is a patch. Delete the patch after you apply it.

| Patch | Condition |
| --- | --- |
| `first-run-loop.patch` | None. It changes workflow files, so a person applies it. The daily check then does not read the runs of `sweep.yml`, because no first run uses that workflow |
