# Text layout

The subpath `@mark1russell7/layout-contract/text` is a door that is deprecated for one MINOR version. The next MINOR version does not have it.

| What you import | The new address |
|---|---|
| `layoutText`, `createMeasurer`, `canvasAdvance`, `fontKey`, `createTextLayoutCache`, `createTextCharset`, `DIGITS`, `PRINTABLE_ASCII`, `TEXT_UNITS` and their types | `@mark1russell7/typeset/label` |
| `graphemesOf` | `graphemes` of `@mark1russell7/typeset/segmentation` |
| `textMeasures`, `TEXT_MEASURES`, `TextMeasureId`, `MeasuredText` | The root of `@mark1russell7/layout-contract` |

The rules of the layout are in [`docs/LABEL.md`](https://github.com/metrograph-labs/typeset/blob/main/docs/LABEL.md) of typeset. The results are the same. The tests of this door stay until it goes, and they hold that.

## The test of the visual order

`src/text-bidi.test.ts` holds the laws of the order for generated texts. It also lays out the 91,707 lines of `BidiCharacterTest.txt` of Unicode 17.0.0, and compares each line that keeps its white space. The file is not in the repository. The job `bidi` of `.github/workflows/ci.yml` downloads it with `scripts/unicode-file.ts`, which checks its SHA-256. Without the variable `BIDI_CHARACTER_TEST`, the test of the file skips.

## The test of the break places

`src/text-linebreak.test.ts` lays out each of the 19338 lines of `LineBreakTest.txt` of Unicode 17.0.0 with a line width smaller than each word. So each break place ends a line.

- The lines must be the text between the break places of the file, with each run of white space collapsed to one space. The white space is the space, the tab, the line feed, the form feed and the carriage return.
- The test skips no line. A mandatory break (`BK`, `CR`, `LF`, `NL`) is a break place there too, because each break place ends a line at that width.
- The file is in `test/fixtures` with gzip. The test checks its SHA-256 against the pin of the conformance gate of `@mark1russell7/typeset`.

## The bench

The bench `packages/layout-contract/scripts/bench-text.ts` gives these numbers. They come from the CI run 43789338917 on an AMD EPYC 7763, with Node 26 and 16 rounds of `timeArmRounds` of rigor-bench. A batch holds 256 cold passes. The bench stops only a large loss. In each case of two builds, the head takes at most 1.25 times the time of the last release. The case of mixed directions is only in the report while the last release has no field `bidi`. The two builds then do different work. The labels are the 333 letter labels of the bench and 333 labels of digits, with `wrapWidth: 160` and `maxLines: 2`. The advances come from the Helvetica table of `scripts/text-labels.ts` at 12 pixels, with no kerning.

| Labels and set | Labels that skip | Measure calls, `exact` | Measure calls, `bound-first` | Median slack of `bound` | Time, `bound-first` / `exact` | 95% interval | A/A | A/A 95% interval |
|---|---|---|---|---|---|---|---|---|
| Letters, `PRINTABLE_ASCII` | 82.9% | 387 | 200 | 109.7% | 0.624 | [0.620, 0.636] | 0.999 | [0.992, 1.005] |
| Letters, a to z and the space | 91.9% | 387 | 97 | 72.1% | 0.527 | [0.521, 0.531] | 0.999 | [0.998, 1.003] |
| Digits, `DIGITS` | 100.0% | 334 | 10 | 0.2% | 0.377 | [0.375, 0.380] | 1.001 | [0.997, 1.005] |

- A caller that does not set `sizing` keeps the exact path. In the same run, the head took 1.006 [1.004, 1.008] of the time of the release 0.10.1.
- The release and the head have the same text code. The release loaded a second time took 1.003 [1.000, 1.006]. Thus this run gives no proof that the difference comes from the code.
- The slack is the bound minus the exact width, divided by the exact width, for the whole label on one line.
- The counts come from one cold pass over the labels, so they are the same in each job.
- Each time comes from passes with a new cold measurer for each pass. The table costs little, so a time ratio leaves out the cost of a real measure. The intervals come from `caseIntervals` of rigor-bench over the rounds. The A/A arm is `exact` a second time, and its interval shows the noise of the job.
- The time of `exact` with no cold measurer is in the same table of the bench. CI gives this time against the last release, on the pull request.
- A small set gives a smaller slack. One wide character, for example `@`, sets the bound for all members.

## The measures

| Id | Unit | Better | Role | Definition |
|---|---|---|---|---|
| `text.lines` | count | lower | objective | The count of the lines. |
| `text.raggedness` | share | lower | objective | The mean of `((wrapWidth - width) / wrapWidth)^2` over the lines before the last line. A text on one line has the value 0. |
| `text.overflow` | wrap widths | lower | guard | The largest excess of a line over `wrapWidth`, divided by `wrapWidth`. Only a long word with `wordBreak: "keep"` makes it larger than 0. |
| `text.cacheHit` | share | higher | diagnostic | The cache hits divided by the requests. The counts of a measurer give the share of the segments. The counts of a layout cache give the share of the layouts. |
| `text.ms` | milliseconds | lower | time | The time of the layout. The bench measures it. |
