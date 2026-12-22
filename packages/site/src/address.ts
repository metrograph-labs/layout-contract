// The state of a page in the hash of the address: a page reads it at the load, and at each change by a link or by the back button.
import { followHash } from "@mark1russell7/site-pages/chrome";

/**
 * This function gives the params of the hash of the address to `read`, at the start and at each change of the hash.
 * A second link to the same page in the same tab changes only the hash, and the browser does not load the page again.
 * `history.replaceState` sends no event, so a page can write its own hash with no second read.
 *
 * The function parses `location.hash` and not the text of `followHash`. That text is decoded, so `URLSearchParams` changes the `+` of a pair name to a space.
 * After the start, it ignores a hash with no `=`. Such a hash is an anchor, for example `#main` of the skip link, and it holds no state.
 * It gives the function that stops the calls.
 */
export function followAddress(read: (params: URLSearchParams) => void): () => void {
  let started = false;
  return followHash(() => {
    const text = location.hash.slice(1);
    if (started && text !== "" && !text.includes("=")) return;
    started = true;
    read(new URLSearchParams(text));
  });
}
