// The page "Response explorer": the shared explorer of site-pages on the record of the newest joint run with a data file.
import { mountExplorer } from "@mark1russell7/site-pages/explorer";
import "@mark1russell7/site-pages/explorer.css";
import { marked } from "marked";
import aboutText from "../content/response.md?raw";
import { initBuild, initTheme } from "./chrome.ts";
import { firstView, newestResponse, type ResponseFile, sampleText } from "./response-data.ts";
import "./style.css";
import { byId } from "./ui.ts";

initTheme();
initBuild();
byId("about").innerHTML = marked.parse(aboutText, { async: false });

/** The addresses of the data files. Each file is an asset of its own, so the page loads one file and the other pages load none. */
const urls = import.meta.glob<string>("../data/response/*.json", { eager: true, query: "?url", import: "default" });
const facts = byId("facts");

/** This function loads the newest data file and mounts the explorer. A failed read shows its reason. */
async function show(): Promise<void> {
  const newest = newestResponse(Object.keys(urls));
  if (newest === undefined) {
    facts.textContent = "There is no record yet. The next joint run gives the first one.";
    return;
  }
  facts.textContent = "The record loads.";
  const response = await fetch(urls[newest]!);
  if (!response.ok) throw new Error(`The server gave the status ${response.status}.`);
  const file = (await response.json()) as ResponseFile;
  facts.textContent = sampleText(file);
  const initial = firstView(file.record);
  mountExplorer(byId("explorer"), file.record, initial === undefined ? {} : { initial });
}

show().catch((error: unknown) => {
  facts.setAttribute("role", "alert");
  facts.textContent = `The record did not load: ${error instanceof Error ? error.message : String(error)}`;
});
