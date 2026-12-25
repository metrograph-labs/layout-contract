// The parts of the inputs with a large cost (`docs/JOINT-BENCH.md`, "The parts of a large input"). A part holds whole pack entries of one input, and each part goes to a shard of its own.
import { partsOfPair } from "./pair-id.ts";
import { planShards, type PlanItem, type ShardPlan } from "./plan.ts";
import { doneKey, SHARD_DEADLINE_MINUTES } from "./shard-run.ts";

/** The planned time of a part, in milliseconds: one half of the deadline of a shard. The other half is for the error of the plan, which can be more than a factor of 1.3. */
export const PART_LIMIT_MS: number = (SHARD_DEADLINE_MINUTES / 2) * 60_000;

/** One missing pair of an input with its planned time in milliseconds. */
export interface PlannedPair {
  readonly pair: string;
  readonly cost: number;
}

/** One input of a plan with parts. The cost of the input is the sum of the costs of its pairs. */
export interface PlannedInput {
  readonly id: string;
  readonly spec: string;
  readonly pairs: readonly PlannedPair[];
}

/** One part of an input: its number from 1, the count of the parts, and its pairs. An input below the limit is one part with each pair. */
export interface InputPart {
  readonly input: string;
  readonly part: number;
  readonly parts: number;
  readonly pairs: readonly string[];
}

/** The plan of the shards, and the part of each id of the plan. The id of an input with one part is the id of the input. */
export interface PartPlan {
  readonly plan: ShardPlan;
  readonly parts: ReadonlyMap<string, InputPart>;
}

/** The work of one shard: its inputs in the order of the run, the pairs that it leaves out, and the parts of its divided inputs. */
export interface ShardParts {
  readonly inputs: readonly string[];
  /** The pairs with a record, and the pairs of its inputs that another shard runs. The keys are from `doneKey`. */
  readonly done: ReadonlySet<string>;
  /** The parts of this shard, only for an input with more than one part. */
  readonly divided: ReadonlyMap<string, readonly InputPart[]>;
}

const costOf = (pairs: readonly PlannedPair[]): number => pairs.reduce((sum, p) => sum + p.cost, 0);

/** This function divides one input into parts of approximately `limit` milliseconds or less. The pairs of one pack entry stay in one part, because they share the pack. */
function divide(input: PlannedInput, limit: number, most: number): readonly (readonly PlannedPair[])[] {
  const packs = Map.groupBy(input.pairs, ({ pair }) => partsOfPair(pair).pack);
  const count = Math.min(packs.size, most, Math.ceil(costOf(input.pairs) / limit));
  if (count <= 1) return [input.pairs];
  const items = [...packs].map(([pack, pairs]): PlanItem => ({ id: pack, spec: pack, cost: costOf(pairs) }));
  // The pairs keep the order of the run, so a part does not depend on the order of its packs in the plan.
  return planShards(items, count).shards.map((ids) => new Set(ids)).filter((ids) => ids.size > 0).map((ids) => input.pairs.filter(({ pair }) => ids.has(partsOfPair(pair).pack)));
}

/**
 * This function gives the inputs to `count` shards, and it divides each input with a cost over `limit` milliseconds.
 * One input has at most `count` parts. An input with one pack entry has one part, also when its cost is over the limit.
 */
export function planParts(inputs: readonly PlannedInput[], count: number, limit: number = PART_LIMIT_MS): PartPlan {
  if (!(Number.isFinite(limit) && limit > 0)) throw new RangeError(`The limit of a part is a finite number above 0, not ${limit}.`);
  const parts = new Map<string, InputPart>();
  const items: PlanItem[] = [];
  for (const input of inputs) {
    const lists = divide(input, limit, count);
    lists.forEach((pairs, i) => {
      const id = lists.length === 1 ? input.id : `${input.id}#${i + 1}`;
      if (parts.has(id)) throw new RangeError(`The input ${id} is in the plan two times.`);
      parts.set(id, { input: input.id, part: i + 1, parts: lists.length, pairs: pairs.map((p) => p.pair) });
      items.push({ id, spec: input.spec, cost: costOf(pairs) });
    });
  }
  return { plan: planShards(items, count), parts };
}

/** This function gives the work of one shard. A pair of another shard is in `done`, so the shard does not run it and does not count it as missing. */
export function shardParts({ plan, parts }: PartPlan, shard: number, done: ReadonlySet<string>, pairs: readonly string[]): ShardParts {
  const own = new Map<string, InputPart[]>();
  for (const id of plan.shards[shard] ?? []) {
    const part = parts.get(id);
    if (part === undefined) throw new RangeError(`The plan has no part with the id ${id}.`);
    own.set(part.input, [...(own.get(part.input) ?? []), part]);
  }
  const out = new Set(done);
  const divided = new Map<string, readonly InputPart[]>();
  for (const [input, list] of own) {
    if (list[0]!.parts === 1) continue;
    divided.set(input, list);
    const mine = new Set(list.flatMap((part) => part.pairs));
    for (const pair of pairs) if (!mine.has(pair)) out.add(doneKey(input, pair));
  }
  return { inputs: [...own.keys()], done: out, divided };
}
