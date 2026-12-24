// The values of the pages in `localStorage`. A browser can refuse the store, and the read of the property `localStorage` then throws.

/** This function gives the stored value of a key. The result is `null` for a key with no value and for a browser that refuses the store. */
export function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
