// The fixture of the page tests: the HTML of a page in a small DOM, with a worker that answers when the test asks.
import { readFileSync } from "node:fs";
import { Event as DomEvent, parseHTML } from "linkedom";
import { vi } from "vitest";
import { operate } from "../src/jobs.ts";
import type { RunJob, WorkerMessage } from "../src/protocol.ts";

/** The worker of a page test. It keeps each job, and it sends a message only when the test asks. */
export class FakeWorker {
  static made: FakeWorker[] = [];
  onmessage: ((e: MessageEvent<WorkerMessage>) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  onmessageerror: ((e: MessageEvent) => void) | null = null;
  readonly posted: RunJob[] = [];
  ended = false;
  constructor() {
    FakeWorker.made.push(this);
  }
  postMessage(job: RunJob): void {
    this.posted.push(job);
  }
  terminate(): void {
    this.ended = true;
  }
  /** This function operates the last job with the code of the true worker, and sends its messages to the page. */
  answer(): void {
    const messages: WorkerMessage[] = [];
    operate(this.posted.at(-1)!, (m) => messages.push(m));
    for (const data of messages) this.onmessage?.({ data } as MessageEvent<WorkerMessage>);
  }
}

/** The options of a page. `store` is `refused` for a browser that refuses `localStorage`. */
export interface PageOptions {
  readonly hash?: string;
  readonly store?: "refused";
  readonly clipboard?: { writeText(text: string): Promise<void> };
}

/** The parts of a page that a test uses. */
export interface TestPage {
  readonly document: Document;
  /** The text of the hash of the address. */
  hash(): string;
  /** This function follows a link to another hash of the same page. */
  go(hash: string): void;
  get<T extends HTMLElement = HTMLElement>(selector: string): T;
  click(selector: string): void;
  /** This function sets the value of a control, and sends an event of the control. */
  set(selector: string, value: string, event?: "input" | "change"): void;
}

/** This function gives a page its globals. The test imports the module of the page after this call. */
export function openPage(name: string, options: PageOptions = {}): TestPage {
  const { window, document } = parseHTML(readFileSync(new URL(`../${name}.html`, import.meta.url), "utf8"));
  // The DOM of the test reads the value of a list only. A browser also sets it, and it shows the first option when no option is selected.
  Object.defineProperty(window.HTMLSelectElement.prototype, "value", {
    configurable: true,
    get(this: HTMLSelectElement) {
      return ([...this.querySelectorAll("option")].find((o) => o.hasAttribute("selected")) ?? this.querySelector("option"))?.getAttribute("value") ?? "";
    },
    set(this: HTMLSelectElement, value: string) {
      for (const o of this.querySelectorAll("option")) o.toggleAttribute("selected", o.getAttribute("value") === value);
    },
  });
  // The DOM of the test has no state of a checkbox.
  Object.defineProperty(window.HTMLInputElement.prototype, "checked", {
    configurable: true,
    get(this: HTMLInputElement) {
      return this.hasAttribute("checked");
    },
    set(this: HTMLInputElement, value: boolean) {
      this.toggleAttribute("checked", value);
    },
  });
  const location = { hash: options.hash ?? "" };
  const listeners = new Set<() => void>();
  const store = new Map<string, string>();
  FakeWorker.made = [];
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("location", location);
  vi.stubGlobal("addEventListener", (_type: string, listener: () => void) => listeners.add(listener));
  vi.stubGlobal("history", { replaceState: (_state: unknown, _title: string, hash: string) => void (location.hash = hash) });
  vi.stubGlobal("navigator", { clipboard: options.clipboard });
  vi.stubGlobal("requestAnimationFrame", (f: () => void) => setTimeout(f, 0));
  vi.stubGlobal("cancelAnimationFrame", (id: ReturnType<typeof setTimeout>) => clearTimeout(id));
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("__BUILD__", { sha: "abc1234", date: "2026-01-01" });
  vi.unstubAllEnvs();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      if (options.store === "refused") throw new Error("The browser refuses the store.");
      return { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value), removeItem: (key: string) => void store.delete(key) };
    },
  });
  const get = <T extends HTMLElement>(selector: string): T => {
    const el = document.querySelector(selector);
    if (el === null) throw new Error(`The page has no ${selector}.`);
    return el as unknown as T;
  };
  const send = (el: HTMLElement, type: string): void => void el.dispatchEvent(new DomEvent(type, { bubbles: true }) as unknown as Event);
  return {
    document: document as unknown as Document,
    hash: () => location.hash,
    go(hash) {
      location.hash = hash;
      for (const listener of listeners) listener();
    },
    get,
    click: (selector) => send(get(selector), "click"),
    set(selector, value, event = "change") {
      const el = get<HTMLInputElement>(selector);
      el.value = value;
      send(el, event);
    },
  };
}
