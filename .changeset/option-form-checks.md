---
"@mark1russell7/layout-contract": minor
---

Stricter checks, and one walk for the JSON form of the options of a catalog.

- `decodeOptions` and `encodeOptions` give the options of a chosen entry in the live form and in the JSON form, through members and the objects of `optionsKey` options. `decodeOptionValue` and `encodeOptionValue` take the entries as an optional third argument. The writer, `catalogOptions` (the new option `strategies`), `checkCatalog` and the check of a route use the walk.
- The catalog parser and `checkCatalog` examine a strategy reference at each depth of a member, and the object of an `optionsKey` option against the chosen entry. Rule 5 of `checkCatalog` compares the parse of the file with the source, so a change that JSON makes is a fault.
- `layoutText` adds a space only after a word that white space follows, and it throws a `RangeError` for a `wrapWidth`, `padding`, `minWidth`, `maxWidth`, `maxLines` or `maxChars` that gives `NaN`, an infinite or a negative box.
- `outputHash`, `documentHash` and `probeHash` give a `Date` the form of its `toJSON`, keep a key `__proto__`, and throw a `TypeError` for a `Map`, a `Set`, a `Promise` or a cycle. Before, they gave these values the hash of `{}`.
- `checkLayoutRecord` refuses a number that is not finite, a count that is not a count, and a time below 0.
- `frameAt` gives a box that left in the start frame and is in the end frame the state of the end frame. The new function `frameDifference` names the boxes that two frames lose, add, resize or turn, and `fixedPointMove` gives `Infinity` for an engine that loses a box, adds a box or changes a size or a turn.
