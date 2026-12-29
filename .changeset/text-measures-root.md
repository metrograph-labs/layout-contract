---
"@mark1russell7/layout-contract": patch
---

PATCH before 1.0.0: new exports of the root. The root gives `textMeasures`, `TEXT_MEASURES`, `TextMeasureId` and the new type `MeasuredText`. The entry `/text` still gives them. A program that needs only the measures imports them from the root, and it does not load the text layout.
