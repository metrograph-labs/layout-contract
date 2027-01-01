/**
 * The probe of the playground. The site check of the Pages workflow starts it in a browser at each width, before the
 * deploy. A failed check stops the deploy.
 *
 * The probe drives the core of the site. The worker packs and routes one input with the real engines, a recipe changes
 * the pair, and another input gives another result. Then it opens the response explorer in a frame of 1280 px and in a
 * frame of 390 px, and it changes the measure and the dimension.
 *
 * The site check reads this TypeScript file directly. It removes the types and the `export` line, and it starts the
 * result as the body of an async function.
 */

// The site check gives these helpers to the probe.
declare const check: (name: string, ok: unknown, detail?: unknown) => boolean;
declare const until: <T>(fn: () => T | Promise<T>, ms?: number) => Promise<T>;
declare const $: (selector: string) => Element | null;
declare const $$: (selector: string) => Element[];
declare const click: (target: string | Element) => void;

/** A run of a small input takes less than a second here, so a slow runner gets a large margin. */
const RUN_MS = 30000;

const text = (selector: string): string => $(selector)?.textContent ?? "";
const done = (): boolean => /^Done in /.test(text("#pg-status"));
/** This function gives the value of the tile with this label. */
const tile = (label: string): string => $$("#pg-result .tile").find((el) => el.textContent?.includes(label))?.querySelector(".tile-value")?.textContent ?? "";

// The page starts one run at load, with the first recipe on the first preset.
check("the page has the recipes and the presets", await until(() => $$("[data-recipe]").length >= 6 && $$("[data-preset]").length >= 2), $$("[data-recipe]").length);
check("a recipe card keeps its corners, so the text stays inside it", parseFloat(getComputedStyle($$("[data-recipe]")[0] as Element).borderTopLeftRadius) <= 12, getComputedStyle($$("[data-recipe]")[0] as Element).borderTopLeftRadius);
check("the first run ends", await until(done, RUN_MS), text("#pg-status"));
check("the run draws the layout", $("#pg-result .result-figure svg") !== null, text("#pg-result").slice(0, 200));
check("the run gives a fill above 0", Number(tile("joint.fill")) > 0, tile("joint.fill"));
check("the run has no error", $("#pg-result .problems") === null, text("#pg-result .problems"));

// A recipe changes the pair, and the address holds the new config.
const firstHash = location.hash;
const firstConfig = text(".config-id");
const firstCaption = text(".result-figure figcaption");
click('[data-recipe="zipper"]');
check("a recipe changes the config id", await until(() => text(".config-id") !== firstConfig && text(".config-id") !== ""), text(".config-id"));
check("the address holds the config", location.hash.includes("config=") || location.hash.includes("pair="), location.hash.slice(0, 80));
click("#pg-start");
check("the second run ends", await until(done, RUN_MS), text("#pg-status"));
check("the second run draws another pair", await until(() => text(".result-figure figcaption") !== firstCaption), text(".result-figure figcaption"));

// Another input gives another size and a new run.
const firstSize = text("#pg-size");
const hubs = $$("[data-preset]")[1];
if (hubs !== undefined) click(hubs);
check("another preset changes the size note", await until(() => text("#pg-size") !== firstSize), text("#pg-size"));
const secondCaption = text(".result-figure figcaption");
click("#pg-start");
check("the run of the other input ends", await until(done, RUN_MS), text("#pg-status"));
check("the run of the other input has another caption", await until(() => text(".result-figure figcaption") !== secondCaption), text(".result-figure figcaption"));

// The stage form gives a control for each stage of the engine, and the worker packs the config of the stages (L80).
click('[data-side="pack"][data-stages="true"]');
check("the stage form shows the stage placement", await until(() => $('#pg-pack [data-stage="placement"]') !== null), text("#pg-pack").slice(0, 200));
check("the address holds the config of the stages", await until(() => location.hash.includes("packStages=")), location.hash.slice(0, 80));
const thirdCaption = text(".result-figure figcaption");
click("#pg-start");
check("the run of the stages ends", await until(done, RUN_MS), text("#pg-status"));
check("the run of the stages draws its config", await until(() => text(".result-figure figcaption") !== thirdCaption && text(".result-figure figcaption").includes("cfg-")), text(".result-figure figcaption"));
check("the run of the stages has no error", $("#pg-result .problems") === null, text("#pg-result .problems"));

// The compaction after the route gives a picture before and a picture after, and the address holds the choice (L88).
location.hash = "pair=lanes-max.maxrects-cp.portfolio%2Bportfolio&compact=1";
check("the address of a compaction starts the run", await until(() => done() && $("#pg-before svg") !== null, RUN_MS), text("#pg-status"));
check("the page has the layout before and after", $("#pg-layout svg") !== null && text("#pg-layout figcaption").includes("compact."), text("#pg-layout figcaption"));
check("the page tells what the compaction moved", /moved\./.test(text("#pg-before figcaption")), text("#pg-before figcaption"));
check("the choice of the compaction is on", ($("#pg-compact") as HTMLInputElement | null)?.checked === true);
check("the address keeps the choice of the compaction", location.hash.includes("compact=1"), location.hash.slice(0, 80));

// A link to the first state changes only the hash. The page follows it: the input, the config and a new run.
location.hash = firstHash;
check("a changed address changes the input", await until(() => text("#pg-size") === firstSize), text("#pg-size"));
check("a changed address changes the config id", await until(() => text(".config-id") === firstConfig), text(".config-id"));
check("a changed address starts the run", await until(() => done() && text(".result-figure figcaption") === firstCaption, RUN_MS), text(".result-figure figcaption"));

// The response explorer in a frame of 1280 px and in a frame of 390 px. A frame has its own viewport, so the page takes its form for a desktop and for a phone.
// A visitor chooses a measure and a dimension. The picture, the points, the fit and the held-out error are those of the choice.
const EXPLORER_WIDTHS: readonly number[] = [1280, 390];
/** The explorer draws in less than a second here. The limit is small, because the site check stops the whole probe after 60 s. */
const EXPLORER_MS = 6000;

for (const width of EXPLORER_WIDTHS) {
  const at = `the explorer at ${width} px`;
  const box = document.createElement("div");
  // The box clips the frame, so the frame does not make the page of the playground wider.
  box.dataset["overflowOk"] = "";
  box.style.cssText = "position: fixed; inset: 0; overflow: hidden; z-index: 9";
  const frame = document.createElement("iframe");
  frame.title = "The response explorer";
  frame.style.cssText = `width: ${width}px; height: 900px; border: 0`;
  frame.src = "response.html";
  box.append(frame);
  document.body.append(box);
  const one = (selector: string): Element | null => frame.contentDocument?.querySelector(selector) ?? null;
  const words = (selector: string): string => one(selector)?.textContent ?? "";
  const count = (selector: string): number => frame.contentDocument?.querySelectorAll(selector).length ?? 0;
  /** This function gives the chart as text: each mark with its position. */
  const picture = (): string => one(".rx-panel svg")?.innerHTML ?? "";
  /** This function selects a dimension for the horizontal axis, as a visitor does. */
  const chooseAcross = (dimension: string): boolean => {
    const control = one('select[data-key="x"]') as HTMLSelectElement | null;
    if (control === null || ![...control.options].some((option) => option.value === dimension && !option.disabled)) return false;
    control.value = dimension;
    control.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  };
  /** This function selects a measure by its label. The measures are radio inputs. */
  const chooseMeasure = (label: string): boolean => {
    const inputs = [...(frame.contentDocument?.querySelectorAll('input[data-key^="measure"]') ?? [])] as HTMLInputElement[];
    const found = inputs.find((input) => input.closest("label")?.textContent?.trim() === label);
    found?.click();
    return found !== undefined;
  };

  // Without a first view, each later check fails too, and each wait takes its full time.
  if (!check(`${at} draws its first view`, await until(() => count(".rx-panel svg .rx-dot") > 0, EXPLORER_MS), words("#facts"))) {
    box.remove();
    continue;
  }
  check(`${at} has the viewport of its width`, frame.contentWindow?.innerWidth === width, frame.contentWindow?.innerWidth);
  check(`${at} names the run of its records`, /of the run \d+ on /.test(words("#facts")), words("#facts"));
  check(`${at} states the held-out error of the first measure`, /^Held-out error\. .*\d/.test(words(".rx-error")), words(".rx-error"));

  // The choice of a dimension: the count of the boxes in place of the packer.
  const first = { picture: picture(), error: words(".rx-error") };
  check(`${at} has the dimension count for the horizontal axis`, chooseAcross("count"), words(".rx-axes"));
  check(`${at} draws another picture for another dimension`, await until(() => picture() !== first.picture && words(".rx-axis-name").includes("count"), EXPLORER_MS), words(".rx-panel svg"));
  check(`${at} shows the points over the count`, count(".rx-panel svg .rx-dot") > 0 && /^\d+ measured point/.test(words(".rx-panel .rx-note")), words(".rx-panel .rx-note"));
  check(`${at} draws the fit over the count, with its band`, count(".rx-panel svg .rx-line") > 0 && count(".rx-panel svg .rx-band, .rx-panel svg .rx-whisker") > 0, words(".rx-legend-box"));

  // The choice of a measure: the time in place of the fill.
  const second = { picture: picture(), error: words(".rx-error") };
  check(`${at} has the measure time`, chooseMeasure("time"), words(".rx-controls").slice(0, 200));
  check(`${at} draws another picture for another measure`, await until(() => picture() !== second.picture, EXPLORER_MS), words(".rx-panel svg"));
  check(`${at} states the held-out error of the other measure`, words(".rx-error") !== second.error && /^Held-out error\. .*\d/.test(words(".rx-error")), words(".rx-error"));
  check(`${at} keeps the points and the fit for the other measure`, count(".rx-panel svg .rx-dot") > 0 && count(".rx-panel svg .rx-line") > 0, words(".rx-legend-box"));
  const root = frame.contentDocument?.documentElement;
  check(`${at} is not wider than its frame`, root !== undefined && root.scrollWidth <= width, root?.scrollWidth);
  box.remove();
}

// The site publishes its measures, with the time of the data.
const kpi = (await fetch("kpi.json")
  .then((response) => (response.ok ? response.json() : undefined))
  .catch(() => undefined)) as { project?: string; at?: string; measures?: unknown[] } | undefined;
check("the file of measures names this project", kpi?.project === "layout-contract", kpi?.project);
check("the file of measures has a data time", !Number.isNaN(Date.parse(kpi?.at ?? "")), kpi?.at);
// The probe checks the names of the measures, not their count, so a new measure changes one list here.
// Each measure of the joint data is present. With no answer from npm, the build leaves out each measure that reads npm.
const kpiIds = (kpi?.measures ?? []).map((measure) => String((measure as { id?: unknown }).id));
const JOINT_MEASURES = ["pairs-in-run", "pairs-shown", "packers-measured", "packers-without-result", "routers-on-compare", "routers-keyed", "pairs-covered", "pairs-keyed", "explorer-live"];
// The build reads the spaces of the engines from data/spaces/ of this package: a count for each engine, and the count of the pairs (L148).
const SPACE_MEASURES = ["space-configs-highways", "space-configs-packing", "space-configs-product"];
// The build gives coverage-shown only when it read the branch sweep-data (L52).
// It gives engines-current-at-start only when npm answered and the shown run has a time of its start.
const OPTIONAL_MEASURES: string[] = ["coverage-shown", "engines-current-at-start"];
const npmIds = kpiIds.filter((id) => id === "engines-current" || id.startsWith("engine-releases-behind-"));
check("the file of measures has each measure of the joint data", JOINT_MEASURES.every((id) => kpiIds.includes(id)), kpiIds.join(", "));
check("the file of measures has the config count of each stored space", SPACE_MEASURES.every((id) => kpiIds.includes(id)), kpiIds.join(", "));
check("the file of measures has each measure that reads npm, or none of them", npmIds.length === 0 || (npmIds.includes("engines-current") && npmIds.length === 3), npmIds.join(", "));
check(
  "the file of measures has no repeated or unknown measure",
  new Set(kpiIds).size === kpiIds.length && kpiIds.every((id) => JOINT_MEASURES.includes(id) || SPACE_MEASURES.includes(id) || OPTIONAL_MEASURES.includes(id) || npmIds.includes(id)),
  kpiIds.join(", "),
);

export {};
