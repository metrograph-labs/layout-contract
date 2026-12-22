---
"@mark1russell7/layout-contract": patch
---

A box can have a side anchor, and a pack output can tell its fallback and the reason of each overflow item.

- `LayoutBox.anchor` puts a box on one side of the container, at a share of the free length or at an offset. `anchorPoint` gives the position.
- `packHard` counts the hard rule `anchor-kept` for an input with an anchor. The counts of the other inputs do not change.
- `checkInput` refuses a bad anchor, an anchor on a locked box and an anchor in a container with a shape.
- `PackOutput.fallback` names the strategy that gave the layout, and the reason.
- `PackOutput.overflowReasons` tells an item that is too large from an item that found no place.
- The new output fields are not in `packOutputForm`, so no fingerprint changes.
