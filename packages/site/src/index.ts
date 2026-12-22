// The entry of the site: it reads the data files at build time, and it fills the four sections.
// The sweep section reads the branch `sweep-data` at runtime, because the build does not read that branch.
import contract from "@mark1russell7/layout-contract/package.json";
import { marked } from "marked";
import countSources from "virtual:count-sources";
import coverageText from "../content/coverage.md?raw";
import jointText from "../content/joint.md?raw";
import leadText from "../content/lead.md?raw";
import spaceText from "../content/space.md?raw";
import sweepText from "../content/sweep.md?raw";
import { initBuild, initTheme } from "./chrome.ts";
import { checkJoint, checkNews, checkSpaceFile, type JointData, type NewsData, type SpaceFile } from "./data.ts";
import { renderAtlas } from "./atlas.ts";
import { checkCompaction, compactionHtml, type CompactionData } from "./compaction.ts";
import { renderEfficacy } from "./efficacy.ts";
import { checkExactReference, exactReferenceHtml, type ExactReferenceData } from "./exact-reference.ts";
import { renderJoint } from "./joint.ts";
import { renderNews } from "./news.ts";
import { renderSpace, type SpaceEntry } from "./space.ts";
import { renderSweep } from "./sweep.ts";
import "./style.css";
import { byId, esc } from "./ui.ts";

// The Vite config examines each file at build time. The page examines them again, and it shows a bad file.
const jointFiles = import.meta.glob<unknown>("../data/joint/*.json", { eager: true, import: "default" });
const spaceFiles = import.meta.glob<unknown>(["../data/spaces/*.json", "../data/examples/*.json"], { eager: true, import: "default" });
const exactFiles = import.meta.glob<unknown>("../data/joint-exact.json", { eager: true, import: "default" });
const compactFiles = import.meta.glob<unknown>("../data/joint-compact.json", { eager: true, import: "default" });
const newsFiles = import.meta.glob<unknown>("../data/news.json", { eager: true, import: "default" });

const problems: string[] = [];
function good<T>(files: Record<string, unknown>, check: (v: unknown) => string[]): [string, T][] {
  return Object.entries(files).flatMap(([path, value]): [string, T][] => {
    const found = check(value);
    if (found.length === 0) return [[path.replace(/^\.\.\//, ""), value as T]];
    problems.push(`${path.replace(/^\.\.\//, "")}: ${found.join("; ")}`);
    return [];
  });
}

const md = (text: string): string => marked.parse(text, { async: false });

byId("lead").innerHTML = md(leadText);
byId("joint-about").innerHTML = md(jointText);
byId("space-about").innerHTML = md(spaceText);
byId("sweep").innerHTML = md(sweepText);
byId("coverage-about").innerHTML = md(coverageText);

renderJoint(byId("joint"), good<JointData>(jointFiles, checkJoint).map(([, v]) => v), countSources);
byId("joint-exact").innerHTML = good<ExactReferenceData>(exactFiles, checkExactReference).map(([, data]) => exactReferenceHtml(data)).join("");
byId("joint-compact").innerHTML = good<CompactionData>(compactFiles, checkCompaction).map(([, data]) => compactionHtml(data)).join("");
renderSpace(
  byId("space"),
  good<SpaceFile>(spaceFiles, checkSpaceFile).map(([path, file]): SpaceEntry => ({ path, file })),
  contract.version,
);
renderNews(byId("news"), good<NewsData>(newsFiles, checkNews)[0]?.[1]);
const epochs = renderSweep(byId("coverage"), (url, init) => fetch(url, init));
void renderEfficacy(byId("efficacy"), (url, init) => fetch(url, init), epochs);
void renderAtlas(byId("atlas"), (url, init) => fetch(url, init), epochs);

if (problems.length > 0) {
  const box = byId("problems");
  box.hidden = false;
  box.innerHTML = `<strong>Some data files are not good:</strong><ul>${problems.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>`;
}

initBuild();
initTheme();

// The navigation marks the section on the screen.
const links = [...document.querySelectorAll<HTMLAnchorElement>(".nav a")].filter((a) => a.getAttribute("href")?.startsWith("#") === true);
const observer = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      for (const a of links) a.toggleAttribute("aria-current", a.hash === `#${e.target.id}`);
    }
  },
  { rootMargin: "-40% 0px -55% 0px" },
);
for (const a of links) {
  const target = document.querySelector(a.hash);
  if (target) observer.observe(target);
}
