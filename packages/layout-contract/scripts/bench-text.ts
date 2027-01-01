// The bench of `/text`: the time of `layoutText` on short labels, for a base build and the head build.
//
//   node scripts/bench-text.ts --base <file> --head <file> [--rounds 16] [--target-ms 50] [--limit 1.25]
//
// <file> is the path of a built `text.js`. The labels have the shape of the labels of a consumer page: 333 distinct texts of approximately 8 characters, mostly one word.
// `timeArmRounds` of `@mark1russell7/rigor-bench` times each case. Each round times one batch of the base arm, of the candidate arm and of the A/A arm.
// The order of the arms turns in each round, so each pair has each order equally often. The count of calls of a batch
// grows until a batch of the base takes the target time, and each arm of the case uses that count.
// In a case of two builds, the A/A arm is a second load of the base build: a separate module, as the head is. Two modules of the same code can
// differ in time in one process, and the base arm a second time does not show it. In the other cases, the A/A arm is the base arm a second time.
// The cases:
// - labels: the head against the base, with one measurer for each build, as a page does.
// - the cache: the head through one layout cache against the head. A head with `createTextLayoutCache` gets this case. After the warm-up, each call hits the cache.
// - L71: for each family of labels, passes over the labels with a cold measurer, with `sizing` at "bound-first" against "exact". A head with `createTextCharset`
//   gets these cases. The L71 arms use a table of proportional advances (`text-labels.ts`). The table is cheap, so these times leave out the cost of a real
//   measure of a browser or a shaper.
// - L144: the head against the base on texts that the memo of the words does not hold, so each layout splits its text, and on long words with
//   `wordBreak: "anywhere"`, so each layout takes the overflow path and cuts the last line.
// - mixed directions: the head against the base on labels with Hebrew words, so each layout resolves the levels of UAX #9 for the visual order of its lines.
//   A base from before the field `bidi` does not do this work. The limit compares equal work only, so the case is then only in the report.
//   The case is in the limit again when the base gives the field, with no change of this script.
// The ratio of a case is candidate / base: the median of the ratios of the rounds, with its distribution-free 95% interval (`caseIntervals`).
// The A/A ratio of the case and its interval show the noise of the run.
// The limit: the head takes at most `--limit` times the time of the base in each case of two builds (`limitVerdict`, with the noise of the A/A rounds of the case).
// The script exits with 1 when a case is beyond the limit. A case that cannot decide gives a warning.
// The flip: two more cases read the limit in the same process. In the fault case, the base build lays out each text 2 times, and that case must be beyond the limit.
// In the clean case, the candidate is the base build, and that case must not be beyond it. The script exits with 1 when the limit does not read the two cases so.
// The script writes a Markdown report with the CPU model to stdout. Start it only in CI (`.github/workflows/text-bench.yml`). A shared computer gives times that are not stable.
import { registerHooks } from "node:module";
import { cpus } from "node:os";
import { pathToFileURL } from "node:url";
import { type CaseInterval, type LimitVerdict, type PairedTime, type ProcessArm, benchOptions, caseIntervals, limitVerdict, timeArmRounds } from "@mark1russell7/rigor-bench";
import { median } from "@mark1russell7/rigor-statistics";
import type * as TextModule from "../src/text.ts";
import { DIGIT_LABELS, helveticaAdvance, LETTER_LABELS as labels } from "./text-labels.ts";

type Text = typeof TextModule;

const read = benchOptions(process.argv.slice(2), {
  command: "node scripts/bench-text.ts",
  options: {
    base: { type: "text", required: true, placeholder: "file", text: "The built text.js of the base." },
    head: { type: "text", required: true, placeholder: "file", text: "The built text.js of the head." },
    rounds: { type: "integer", default: 16, min: 6, text: "The rounds of each case. The count is even." },
    "target-ms": { type: "number", default: 50, min: 0, text: "The time of a batch, in milliseconds." },
    limit: { type: "number", default: 1.25, min: 1, text: "The limit of the ratio head / base." },
  },
});
if (read.tag === "err") throw read.error;
const { base: basePath, head: headPath, rounds, "target-ms": targetMs, limit } = read.value.values;
// `caseIntervals` needs 6 rounds or more for its level 0.95. An even count gives each pair each order equally often.
if (rounds % 2 !== 0) throw new Error(`bench-text: --rounds is an even whole number, not ${rounds}.`);
if (!(limit > 1)) throw new Error(`bench-text: --limit is a ratio above 1, not ${limit}.`);
if (!(targetMs > 0)) throw new Error(`bench-text: --target-ms is a number above 0, not ${targetMs}.`);

// The count of the segmenters that each build makes.
const Original = Intl.Segmenter;
let made = 0;
// The type of `Intl.Segmenter` is read-only. `Object.assign` sets the property as an assignment does.
Object.assign(Intl, {
  Segmenter: class extends Original {
    constructor(...a: ConstructorParameters<typeof Intl.Segmenter>) {
      super(...a);
      made++;
    }
  },
});

const advance = (text: string): number => Array.from(text).reduce((s, c) => s + (c === " " ? 3.1 : 7.3), 0);
const options = { font: "12px sans-serif", lineHeight: 16, wrapWidth: 160, maxLines: 2 } as const;

/** 8192 distinct texts of 3 labels and a number. The memo of the words holds 4096 texts and forgets the oldest, so each layout splits its text. */
const SPLIT_TEXTS = Array.from({ length: 8192 }, (_, i) => `${labels[i % labels.length]} ${labels[(i * 7 + 3) % labels.length]} n${i}`);

/** Words of 6 labels with no space, approximately 48 characters: wider than the wrap width of `OVERFLOW`. */
const OVERFLOW_TEXTS = labels.map((_, i) => Array.from({ length: 6 }, (_, k) => labels[(i + k * 17) % labels.length]).join(""));

/** Labels with a Hebrew word and a number between Latin words. A build with the visual order resolves the levels of each one. */
const MIXED_TEXTS = labels.map((label, i) => `${label} \u05e9\u05dc\u05d5\u05dd ${i} ${labels[(i * 7 + 3) % labels.length]} \u05e2\u05d5\u05dc\u05dd`);
const OVERFLOW = { wrapWidth: 60, maxLines: 2, wordBreak: "anywhere" } as const;

/** One build in the bench: its module, and the count of the segmenters that its import and its first pass over the labels made. */
interface Build {
  readonly text: Text;
  readonly segmenters: number;
}

// The built `text.js` can be a door to another package. The import of that package has no `copy` query, so the copies share one module and its memos.
// This hook gives the query of a file to each file that it imports, so a copy has its own modules at each depth.
registerHooks({
  resolve(specifier, context, nextResolve) {
    const found = nextResolve(specifier, context);
    const copy = context.parentURL?.startsWith("file:") ? new URL(context.parentURL).searchParams.get("copy") : null;
    if (copy === null || !found.url.startsWith("file:")) return found;
    const url = new URL(found.url);
    url.searchParams.set("copy", copy);
    return { ...found, url: url.href };
  },
});

/**
 * This function imports a built `text.js`, and makes one pass over the labels. A file that does not exist stops the bench.
 * A `copy` name gives a separate module of the same file, and of each file that it imports: the query of the URL makes a new entry in the module map.
 */
async function load(path: string, copy?: string): Promise<Build> {
  const before = made;
  const url = pathToFileURL(path);
  if (copy !== undefined) url.searchParams.set("copy", copy);
  const text = (await import(url.href)) as Text;
  const measurer = text.createMeasurer(advance);
  for (const label of labels) text.layoutText(label, { ...options, measurer });
  return { text, segmenters: made - before };
}

const base = await load(basePath);
const head = await load(headPath);
const baseCopy = await load(basePath, "aa");
// One shared module gives an A/A ratio with no noise of a second load, and the limit reads that noise.
if (baseCopy.text.layoutText === base.text.layoutText) throw new Error("bench-text: the second load of the base shares its module with the first load.");

/** This function gives an arm that lays out the texts in turn, one text for each call. Each call gives the line count, so the work stays. */
function cycle(id: string, texts: readonly string[], layout: (text: string) => TextModule.TextLayout): ProcessArm {
  let i = 0;
  return {
    id,
    run: () => {
      const text = texts[i]!;
      i = i + 1 === texts.length ? 0 : i + 1;
      return layout(text).lines.length;
    },
  };
}

/** This function gives an arm of `layoutText` of a build, with one measurer for the whole run, as a page does. */
function layoutArm(id: string, build: Build, texts: readonly string[], extra: Partial<TextModule.TextLayoutOptions> = {}): ProcessArm {
  const measurer = build.text.createMeasurer(advance);
  return cycle(id, texts, (text) => build.text.layoutText(text, { ...options, ...extra, measurer }));
}

/** A family of labels of L71: its labels and the value of `createTextCharset` for them. */
interface Family {
  readonly name: string;
  readonly labels: readonly string[];
  readonly charset: TextModule.TextCharset;
}

/** This function gives an arm of one cold pass over the labels of a family for each call: each pass has a new measurer. */
function coldArm(id: string, family: Family, sizing: TextModule.TextSizing): ProcessArm {
  return {
    id,
    run: () => {
      const measurer = head.text.createMeasurer(helveticaAdvance);
      let lines = 0;
      for (const label of family.labels) lines += head.text.layoutText(label, { ...options, measurer, sizing, charset: family.charset }).lines.length;
      return lines;
    },
  };
}

/**
 * One case of the bench: a base arm, a candidate arm, and the count of layouts in one call of each arm. A case of two builds has an A/A arm
 * on the second load of the base build. Without it, the A/A arm is the base arm a second time.
 */
interface Case {
  readonly name: string;
  readonly base: ProcessArm;
  readonly candidate: ProcessArm;
  readonly aa?: ProcessArm;
  readonly layouts: number;
  /** The role of the case in the limit. A case with no role is only in the report. */
  readonly role?: "gate" | "fault" | "clean" | undefined;
}

/** This function gives a case of the base build against the head build, with the A/A arm on the second load of the base build. */
function builds(name: string, texts: readonly string[], extra: Partial<TextModule.TextLayoutOptions> = {}): Case {
  return {
    name,
    base: layoutArm("base", base, texts, extra),
    candidate: layoutArm("head", head, texts, extra),
    aa: layoutArm("base, second load", baseCopy, texts, extra),
    layouts: 1,
    role: "gate",
  };
}

const cases: Case[] = [builds("labels", labels)];

// The base can be a release from before the cache, so the case is there only when the head has it.
if (typeof head.text.createTextLayoutCache === "function") {
  const measurer = head.text.createMeasurer(advance);
  const cache = head.text.createTextLayoutCache();
  const cached = cycle("head with the cache", labels, (text) => cache.layout(text, { ...options, measurer }));
  cases.push({ name: "labels through the cache", base: layoutArm("head", head, labels), candidate: cached, layouts: 1 });
}

// The families of L71. A set is a value for `createTextCharset`.
const families: Family[] =
  typeof head.text.createTextCharset === "function"
    ? [
        { name: "letter labels, printable ASCII set", labels, charset: head.text.createTextCharset(head.text.PRINTABLE_ASCII) },
        { name: "letter labels, set of a to z and the space", labels, charset: head.text.createTextCharset(" abcdefghijklmnopqrstuvwxyz") },
        { name: "digit labels, digit set", labels: DIGIT_LABELS, charset: head.text.createTextCharset(head.text.DIGITS) },
      ]
    : [];
for (const family of families) {
  cases.push({ name: `cold: ${family.name}`, base: coldArm("exact", family, "exact"), candidate: coldArm("bound-first", family, "bound-first"), layouts: family.labels.length });
}

// The cases of L144.
cases.push(builds("split of new texts", SPLIT_TEXTS));
cases.push(builds("overflow path", OVERFLOW_TEXTS, OVERFLOW));

/** This function tells if a build gives the visual order of a text of mixed directions. */
const ordersMixed = (build: Build): boolean => build.text.layoutText(MIXED_TEXTS[0]!, { ...options, measurer: build.text.createMeasurer(advance) }).bidi !== undefined;

// The limit compares equal work. A head that loses the visual order stays in the limit, and only a base without it takes the case out.
const mixed = builds("labels of mixed directions", MIXED_TEXTS);
const newWork = !ordersMixed(base) && ordersMixed(head);
cases.push(newWork ? { ...mixed, role: undefined } : mixed);

/** This function gives an arm that does the work of another arm 2 times in each call. It is the injected fault of the flip. */
function twice(id: string, arm: ProcessArm): ProcessArm {
  return { id, run: () => arm.run() + arm.run() };
}

// The flip of the limit: the same base build with the fault, and without it.
cases.push({
  name: "flip, fault copy",
  base: layoutArm("base", base, labels),
  candidate: twice("base, each text 2 times", layoutArm("base", baseCopy, labels)),
  aa: layoutArm("base, second load", baseCopy, labels),
  layouts: 1,
  role: "fault",
});
cases.push({ name: "flip, clean copy", base: layoutArm("base", base, labels), candidate: layoutArm("base, second load", baseCopy, labels), layouts: 1, role: "clean" });

/** The result of one case: the batch count, the median batch times, the ratio, and the A/A arm with its ratio. */
interface Result {
  readonly case: Case;
  readonly count: number;
  readonly baseMs: number;
  readonly candidateMs: number;
  readonly ratio: CaseInterval;
  readonly aaId: string;
  readonly aa: CaseInterval;
  /** The paired times of the candidate and of the A/A arm, for the limit. */
  readonly records: readonly PairedTime[];
  readonly aaRecords: readonly PairedTime[];
}

// The index of each case turns its arms before the order of the rounds, so the cases start with different arms.
// A case with its own A/A arm gives it as a second candidate, and `aa: false` leaves out the base arm a second time. Each case has 3 arms.
const results: Result[] = cases.map((c, offset) => {
  const candidates = c.aa === undefined ? [c.candidate] : [c.candidate, c.aa];
  const run = timeArmRounds({ case: c.name, base: c.base, candidates, rounds, offset, targetMs, aa: c.aa === undefined });
  const records = run.pairs[c.candidate.id]!;
  const aaId = c.aa?.id ?? `${c.base.id}~aa`;
  const [ratio] = caseIntervals(records);
  const aaRecords = run.pairs[aaId]!;
  const [aa] = caseIntervals(aaRecords);
  return { case: c, count: run.count, baseMs: median(records.map((r) => r.a)), candidateMs: median(records.map((r) => r.b)), ratio: ratio!, aaId, aa: aa!, records, aaRecords };
});

const micro = (ms: number, r: Result): string => ((ms * 1000) / (r.count * r.case.layouts)).toFixed(3);
const span = (i: CaseInterval): string => `[${i.low.toFixed(3)}, ${i.high.toFixed(3)}]`;

console.log(
  `The bench of \`/text\`: ${rounds} rounds of \`timeArmRounds\` for each case. A batch of the base takes ${targetMs} ms or more. Node ${process.version}, CPU ${cpus()[0]?.model ?? "unknown"}.`,
);
console.log("");
console.log(`The base made ${base.segmenters} segmenters on its import and its first pass over the labels, and the head made ${head.segmenters}.`);
console.log("");
console.log("| Case | Base | Candidate | Calls in a batch | Microseconds for each layout, base | Microseconds for each layout, candidate | Candidate / base | 95% interval | A/A arm | A/A | A/A 95% interval |");
console.log("|---|---|---|---|---|---|---|---|---|---|---|");
for (const r of results) {
  const c = r.case;
  console.log(`| ${c.name} | ${c.base.id} | ${c.candidate.id} | ${r.count} | ${micro(r.baseMs, r)} | ${micro(r.candidateMs, r)} | ${r.ratio.ratio.toFixed(3)} | ${span(r.ratio)} | ${r.aaId} | ${r.aa.ratio.toFixed(3)} | ${span(r.aa)} |`);
}
console.log("");
console.log("A ratio below 1 is faster. The A/A columns time the A/A arm against the base in the same rounds: their interval shows the noise of the case.");
console.log("In a case of two builds, the A/A arm is a second load of the base build. Its ratio shows how much two modules of the same code differ in this process.");
console.log("");

if (families.length > 0) {
  console.log("`sizing` on one cold pass, with the options of the bench and the table of proportional advances. The counts do not change from run to run. The slack is (bound - exact) / exact of the whole label on one line.");
  console.log("");
  console.log("| Family | Labels | Skip the measure | Measure calls, exact | Measure calls, bound-first | Median slack of bound |");
  console.log("|---|---|---|---|---|---|");
  for (const family of families) {
    const pass = (sizing: TextModule.TextSizing): { layouts: TextModule.TextLayout[]; calls: number } => {
      const measurer = head.text.createMeasurer(helveticaAdvance);
      const layouts = family.labels.map((label) => head.text.layoutText(label, { ...options, measurer, sizing, charset: family.charset }));
      return { layouts, calls: measurer.stats().calls };
    };
    const exact = pass("exact");
    const first = pass("bound-first");
    const skipped = first.layouts.filter((layout) => layout.bounded === true).length;
    const measurer = head.text.createMeasurer(helveticaAdvance);
    const natural = (label: string, sizing: TextModule.TextSizing): number =>
      head.text.layoutText(label, { font: options.font, lineHeight: options.lineHeight, measurer, sizing, charset: family.charset }).widths[0]!;
    const slack = median(family.labels.map((label) => (natural(label, "bound") - natural(label, "exact")) / natural(label, "exact")));
    console.log(`| ${family.name} | ${family.labels.length} | ${((100 * skipped) / family.labels.length).toFixed(1)}% | ${exact.calls} | ${first.calls} | ${(100 * slack).toFixed(1)}% |`);
  }
  console.log("");
}
console.log("The builds share one process. Thus these times and these ratios are not the cost of a build alone (the bench rule of this repository of 2026-11-02). Thus the limit is wide: it stops a large loss, and the table shows a small one.");
console.log("");

/** This function gives the verdict of the limit over the cases of one role. The noise of a case comes from its own A/A rounds. */
function limitOf(role: Case["role"]): LimitVerdict {
  const chosen = results.filter((r) => r.case.role === role);
  return limitVerdict(
    chosen.flatMap((r) => r.records),
    chosen.flatMap((r) => r.aaRecords),
    { limit, aaFrom: "rounds" },
  );
}

const verdict = limitOf("gate");
const fault = limitOf("fault");
const clean = limitOf("clean");
console.log(`The limit ${limit} of the head against the base: ${verdict.outcome}. ${verdict.reason}`);
if (newWork) {
  const reason = `The case "${mixed.name}" is only in the report. The head gives the visual order of these labels, and the base does not, so the two builds do not do the same work.`;
  console.log("");
  console.log(reason);
  console.error(`::notice::${reason}`);
}
console.log("");
console.log(`The flip of the limit: the fault copy reads "${fault.outcome}", and the clean copy reads "${clean.outcome}".`);
const problems = [
  ...(verdict.outcome === "beyond" ? [`The head is slower than the limit ${limit}. ${verdict.reason}`] : []),
  ...(fault.outcome === "beyond" ? [] : [`The limit did not find the injected fault, so this run cannot show a slower head. ${fault.reason}`]),
  ...(clean.outcome === "beyond" ? [`The limit refused the clean copy, so its result has no value. ${clean.reason}`] : []),
];
if (verdict.outcome === "cannot decide") console.error(`::warning::The text bench cannot decide. ${verdict.reason}`);
for (const problem of problems) console.error(`::error::${problem}`);
if (problems.length > 0) process.exitCode = 1;
