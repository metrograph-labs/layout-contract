// The parts that each page of the site shares: the theme button and the build line.
import { parseTheme, setThemeAttribute, setupTheme } from "@mark1russell7/site-pages/chrome";
import { readStored } from "./stored.ts";
import { byId } from "./ui.ts";

/** This function connects the theme button. The page keeps the choice in `localStorage`, when the browser permits it. */
export function initTheme(): void {
  setThemeAttribute(parseTheme(readStored("theme")));
  setupTheme(byId<HTMLButtonElement>("theme"), "theme");
}

/** This function marks the link of the section on the screen for a screen reader and for the style. An empty `aria-current` reads as no mark, so the value is `location`. */
export function markSection(links: readonly HTMLAnchorElement[], id: string): void {
  for (const link of links) {
    if (link.getAttribute("href") === `#${id}`) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
}

/** This function writes the commit and the date of the build in the footer. */
export function initBuild(): void {
  byId("build").textContent = `Built ${__BUILD__.date} from commit ${__BUILD__.sha}.`;
}
