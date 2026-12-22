---
"@mark1russell7/layout-contract": patch
---

The cut of `layoutText` at `maxLines` finds its place with a search, so a long word no longer costs one measure for each letter. The parts of a line that the cut measures no longer fill the memo of the words.
