// The sets of a run of measure vectors, its split over the jobs of CI, and the merge of the parts (`docs/OBJECTIVE.md`, "The answer from stored vectors").
import { readVectorFile, type VectorFile } from "./vectors.ts";

/** The pairs and the inputs of one run of vectors. */
export interface VectorSet {
  readonly packs: readonly string[];
  readonly routers: readonly string[];
  /** The largest count of boxes of an input of the set. */
  readonly maxBoxes: number;
}

const FIRST: VectorSet = {
  packs: ["rows", "skyline", "shelf", "shelf-best", "maxrects-bssf", "maxrects-bl", "maxrects-cp", "select", "rows-graph-bfs", "maxrects-bl-graph-bfs"],
  routers: ["corners", "corners-smooth", "trunks", "shared", "sections", "steiner", "gaps", "interchanges"],
  maxBoxes: 100,
};

/**
 * The named sets. The set `first` made the first file of the site, in some minutes on one core.
 * The set `large` has each pair of `first`, more packers and routers, and the inputs with 1,000 boxes. It runs in CI, in parts.
 * It leaves out the searches of the packers and the routers `streets` and `search`, because each takes 10 seconds or more on 1,000 boxes.
 */
export const VECTOR_SETS: { readonly first: VectorSet; readonly large: VectorSet } = Object.freeze({
  first: FIRST,
  large: {
    packs: [...FIRST.packs, "shelf-next", "shelf-first", "maxrects-blsf", "maxrects-baf", "pack"],
    routers: [...FIRST.routers, "straight", "plugs", "shared-all", "sections-tree"],
    maxBoxes: 1000,
  },
});

/** One part of a run: the part `index` of `count`, from 1. */
export interface VectorPart {
  readonly index: number;
  readonly count: number;
}

/** This function reads a part from its text, for example `3/8`. */
export function readPart(text: string): VectorPart {
  const [index, count] = (/^(\d+)\/(\d+)$/.exec(text)?.slice(1) ?? []).map(Number);
  if (index === undefined || count === undefined || index < 1 || index > count) throw new RangeError(`A part is a text such as 3/8, not "${text}".`);
  return { index, count };
}

/** This function gives the inputs of one part. It deals the inputs by their count of boxes, so each part has its share of the large inputs. */
export function partOf<T>(rows: readonly T[], boxes: (row: T) => number, part: VectorPart): T[] {
  return [...rows].sort((a, b) => boxes(b) - boxes(a)).filter((_, i) => i % part.count === part.index - 1);
}

/**
 * This function joins the parts of one run into one file. The inputs come in the order of `ids`, so the file is equal to the file of a run with no parts.
 * It throws when a part is damaged, when two parts are from different runs, and when an input is absent, extra or in two parts.
 */
export function mergeVectorFiles(parts: readonly unknown[], ids: readonly string[]): VectorFile {
  const files = parts.map((part, i) => {
    const file = readVectorFile(part);
    if (Array.isArray(file)) throw new RangeError(`The part ${i + 1} is not valid: ${file.join(", ")}.`);
    return file;
  });
  const [head] = files;
  if (head === undefined) throw new RangeError("There are no parts.");
  const runOf = ({ corpus, date, versions, measures, configs }: VectorFile): string => JSON.stringify([corpus, date, Object.entries(versions).sort(), measures, configs]);
  const other = files.findIndex((f) => runOf(f) !== runOf(head));
  if (other > 0) throw new RangeError(`The part ${other + 1} is from another run than the part 1.`);
  const places = new Map<string, readonly [file: number, input: number]>();
  files.forEach((file, f) => {
    file.inputs.forEach(({ id }, i) => {
      if (places.has(id)) throw new RangeError(`The input ${id} is in two parts.`);
      places.set(id, [f, i]);
    });
  });
  const absent = ids.filter((id) => !places.has(id));
  if (absent.length > 0) throw new RangeError(`${absent.length} inputs have no part, for example ${absent[0]}.`);
  if (places.size !== ids.length) throw new RangeError(`The parts have ${places.size} inputs, and the run has ${ids.length}.`);
  const order = ids.map((id) => places.get(id)!);
  const join = (read: (file: VectorFile) => readonly (readonly (number | null)[])[]): (number | null)[][] => {
    const tables = files.map(read);
    return head.configs.map((_, c) => order.map(([f, i]) => tables[f]![c]![i]!));
  };
  return { ...head, inputs: order.map(([f, i]) => files[f]!.inputs[i]!), hard: join((f) => f.hard), values: head.measures.map((_, m) => join((f) => f.values[m]!)) };
}
