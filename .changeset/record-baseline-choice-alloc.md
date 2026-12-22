---
"@mark1russell7/layout-contract": patch
---

`LayoutRecord` has three new optional fields: `allocBytes`, `baseline` and `choice`.

- `allocBytes` is the bytes that one more pass allocates.
- `baseline` has the times of another commit on the same pair. The type is `RecordBaseline`.
- `choice` has the facts of the layout that a control or a composite chose.
- `checkLayoutRecord` refuses a field of a wrong type. A record without the fields does not change.
