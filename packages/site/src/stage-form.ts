// The form of each stage of the space that an engine publishes: `packSpace` of `packing` or `routeSpace` of `highways` (docs/SITE.md).
// The state of the form is a config of the space. Each change gives a new config that obeys the constraints of the space.
import { canonicalConfig, checkConfig, configId, paramActive, type ParamValue, type SpaceStage, type StageChoice, type StageOption, type StrategyConfig, type StrategySpace } from "@mark1russell7/layout-contract";
import { fieldHtml } from "./form.ts";
import { esc } from "./ui.ts";

/** One change of the form. The field `member` gives the place of a member of a meta option, and it is absent for the config itself. */
export type StageChange =
  | { readonly kind: "option"; readonly stage: string; readonly option: string | null; readonly member?: number }
  | { readonly kind: "param"; readonly stage: string; readonly param: string; readonly value: ParamValue; readonly member?: number }
  | { readonly kind: "add" }
  | { readonly kind: "remove"; readonly member: number };

/** The options of each stage of a config, by the name of the stage. The value `null` tells that the config does not use the stage. */
type Picks = Readonly<Record<string, string | null>>;

/** This function gives the option of a choice. */
const optionOfStage = (stage: SpaceStage, id: string | null | undefined): StageOption | undefined => stage.options.find((o) => o.id === id);

/** This function gives the choice of a stage, or `null` when the config does not use the stage. */
const choiceOf = (config: StrategyConfig, stage: string): StageChoice | null => config.stages[stage] ?? null;

/** This function gives the stage of a config that has a meta option, with its option and its choice. */
function metaOf(space: StrategySpace, config: StrategyConfig): { readonly stage: SpaceStage; readonly option: StageOption; readonly choice: StageChoice } | undefined {
  for (const stage of space.stages) {
    const choice = choiceOf(config, stage.name);
    const option = choice === null ? undefined : optionOfStage(stage, choice.option);
    if (choice !== null && option?.members !== undefined) return { stage, option, choice };
  }
  return undefined;
}

/** This function gives the space of a member of a meta option: the same stages without the meta options. */
export function memberSpace(space: StrategySpace): StrategySpace {
  const stages = space.stages.map((s) => ({ ...s, options: s.options.filter((o) => o.members === undefined) })).filter((s) => s.options.length > 0);
  const names = new Set(stages.map((s) => s.name));
  const inside = (space.constraints ?? []).filter((c) => names.has(c.if.stage) && names.has("not" in c.then ? c.then.not.stage : c.then.stage));
  return { ...space, stages, constraints: inside };
}

/** This function tells if the picks obey each constraint. A constraint of a stage with no pick yet does not count. */
function obeys(space: StrategySpace, picks: Picks): boolean {
  return (space.constraints ?? []).every((c) => {
    const ref = "not" in c.then ? c.then.not : c.then;
    if (picks[c.if.stage] === undefined || picks[ref.stage] === undefined || picks[c.if.stage] !== c.if.option) return true;
    return "not" in c.then ? picks[ref.stage] !== ref.option : picks[ref.stage] === ref.option;
  });
}

/**
 * This function gives picks that obey the constraints and hold the pick of one stage. Each other stage keeps its option when it can.
 * A stage that cannot keep its option is not used, or it takes the first option that fits.
 */
function settle(space: StrategySpace, wanted: Picks, fixed: string): Picks | undefined {
  const rest = space.stages.filter((s) => s.name !== fixed);
  const next = (k: number, picks: Picks): Picks | undefined => {
    const stage = rest[k];
    if (stage === undefined) return picks;
    const now = wanted[stage.name];
    const plain = stage.options.filter((o) => o.members === undefined).map((o) => o.id);
    const order = [...(now === undefined || (now === null && stage.optional !== true) ? [] : [now]), ...(stage.optional === true ? [null] : []), ...plain];
    for (const option of new Set(order)) {
      const more = { ...picks, [stage.name]: option };
      const found = obeys(space, more) ? next(k + 1, more) : undefined;
      if (found !== undefined) return found;
    }
    return undefined;
  };
  return next(0, { [fixed]: wanted[fixed] ?? null });
}

/** This function gives the named configs of a space with no meta option, in the order of the space. */
function baseConfigs(space: StrategySpace): StrategyConfig[] {
  return Object.values(space.named ?? {}).filter((c) => metaOf(space, c) === undefined);
}

/** This function gives a list of different members for a meta option. The good members of the list `have` come first. */
function membersFor(space: StrategySpace, option: StageOption, have: readonly StrategyConfig[], count: number): StrategyConfig[] {
  const pool = option.members?.pool;
  if (pool !== undefined) return [...pool[0]!];
  const inner = memberSpace(space);
  const out: StrategyConfig[] = [];
  const ids = new Set<string>();
  for (const c of [...have, ...baseConfigs(space)]) {
    if (out.length >= count) break;
    const stages = Object.fromEntries(inner.stages.map((s) => [s.name, choiceOf(c, s.name)]));
    const member = { space: space.engine, stages };
    if (checkConfig(inner, member).length > 0) continue;
    const id = configId(inner, member);
    if (ids.has(id)) continue;
    ids.add(id);
    out.push(member);
  }
  return out;
}

/** This function gives the config after the choice of an option. The option `null` stops the use of the stage. */
function withOption(space: StrategySpace, config: StrategyConfig, stageName: string, id: string | null): StrategyConfig {
  const stage = space.stages.find((s) => s.name === stageName);
  if (stage === undefined) throw new RangeError(`The space ${space.engine} has no stage "${stageName}".`);
  const option = optionOfStage(stage, id);
  if (id === null ? stage.optional !== true : option === undefined) throw new RangeError(`The stage ${stageName} has no option "${id}".`);
  const meta = metaOf(space, config);
  if (option?.members !== undefined) {
    const have = meta?.choice.members ?? [config];
    const count = Math.min(option.members.max, Math.max(option.members.min, meta === undefined ? 1 : have.length));
    return { space: space.engine, stages: { [stageName]: { option: option.id, params: {}, members: membersFor(space, option, have, count) } } };
  }
  // A meta option replaces the other stages. So a config that leaves it starts from its first member.
  const from = meta === undefined ? config : (meta.choice.members?.[0] ?? baseConfigs(space)[0]!);
  const wanted: Picks = { ...Object.fromEntries(space.stages.map((s) => [s.name, choiceOf(from, s.name)?.option ?? null])), [stageName]: id };
  const picks = settle(space, wanted, stageName);
  if (picks === undefined) throw new RangeError(`No config of the space ${space.engine} has the option ${stageName}=${id}.`);
  const stages = Object.fromEntries(
    Object.entries(picks).map(([name, pick]) => {
      const old = choiceOf(from, name);
      if (pick === null) return [name, null];
      return [name, old?.option === pick ? old : { option: pick, params: {} }];
    }),
  );
  return { space: space.engine, stages };
}

/** This function gives the config after a new value of a param. A param that becomes inactive leaves the config. */
function withParam(space: StrategySpace, config: StrategyConfig, stageName: string, name: string, value: ParamValue): StrategyConfig {
  const choice = choiceOf(config, stageName);
  const stage = space.stages.find((s) => s.name === stageName);
  const option = stage === undefined || choice === null ? undefined : optionOfStage(stage, choice.option);
  if (choice === null || option === undefined || !option.params.some((p) => p.name === name)) throw new RangeError(`The stage ${stageName} has no param "${name}".`);
  const values = paramsOf(option, { ...choice.params, [name]: value });
  return { ...config, stages: { ...config.stages, [stageName]: { ...choice, params: values } } };
}

/** This function gives the values of the active params of an option: the given value, else the default. */
function paramsOf(option: StageOption, given: Readonly<Record<string, ParamValue>>): Record<string, ParamValue> {
  const out: Record<string, ParamValue> = {};
  for (const p of option.params) if (paramActive(p, out)) out[p.name] = Object.hasOwn(given, p.name) ? given[p.name]! : p.default;
  return out;
}

/**
 * This function gives the config after one change of the form.
 * A choice of an option also changes the other stages that a constraint of the space does not let stay.
 */
export function changeConfig(space: StrategySpace, config: StrategyConfig, change: StageChange): StrategyConfig {
  const meta = metaOf(space, config);
  if ((change.kind === "option" || change.kind === "param") && change.member === undefined)
    return change.kind === "option" ? withOption(space, config, change.stage, change.option) : withParam(space, config, change.stage, change.param, change.value);
  if (meta === undefined) throw new RangeError("The config has no members.");
  const members = [...(meta.choice.members ?? [])];
  const inner = memberSpace(space);
  const rule = meta.option.members!;
  if (change.kind === "add") members.splice(0, members.length, ...membersFor(space, meta.option, members, Math.min(rule.max, members.length + 1)));
  else if (change.kind === "remove") {
    if (members.length > rule.min) members.splice(change.member, 1);
  } else {
    const { member, ...own } = change;
    members[member!] = changeConfig(inner, members[member!]!, own);
  }
  return { ...config, stages: { ...config.stages, [meta.stage.name]: { ...meta.choice, members } } };
}

/** This function gives the names of the stages that have different options in two configs, without the stage of the change. */
export function movedStages(space: StrategySpace, before: StrategyConfig, after: StrategyConfig, stage: string): string[] {
  return space.stages.map((s) => s.name).filter((n) => n !== stage && choiceOf(before, n)?.option !== choiceOf(after, n)?.option);
}

/** This function gives the first config of the form: the named config of a strategy, else the first named config of the space. */
export function firstConfig(space: StrategySpace, strategy: string): StrategyConfig {
  const named = space.named ?? {};
  return canonicalConfig(space, Object.hasOwn(named, strategy) ? named[strategy]! : baseConfigs(space)[0]!);
}

/** This function gives the HTML of the list of options of one stage. An option that also changes other stages names them. */
function pickHtml(space: StrategySpace, config: StrategyConfig, stage: SpaceStage): string {
  const now = choiceOf(config, stage.name)?.option ?? null;
  const row = (id: string | null, text: string): string => `<option value="${esc(id ?? "")}"${id === now ? " selected" : ""}>${esc(text)}</option>`;
  const options = stage.options.map((o) => {
    if (o.id === now) return row(o.id, o.id);
    if (o.members !== undefined) return row(o.id, `${o.id} (combines strategies)`);
    const moved = movedStages(space, config, withOption(space, config, stage.name, o.id), stage.name);
    return row(o.id, moved.length === 0 ? o.id : `${o.id} (changes ${moved.join(", ")})`);
  });
  return `<label class="field option-pick"><span class="field-name">${esc(stage.name)}</span><select data-pick>${stage.optional === true ? row(null, "not used") : ""}${options.join("")}</select></label>`;
}

/** This function gives the HTML of one stage: the list of its options, and a control for each active param of the chosen option. */
function stageHtml(space: StrategySpace, config: StrategyConfig, stage: SpaceStage, prefix: string): string {
  const choice = choiceOf(config, stage.name);
  const option = choice === null ? undefined : optionOfStage(stage, choice.option);
  const values = option === undefined ? {} : paramsOf(option, choice?.params ?? {});
  const fields = (option?.params ?? []).filter((p) => Object.hasOwn(values, p.name)).map((p) => fieldHtml(p, values[p.name]!, `${prefix}${stage.name}.${p.name}`));
  return `<div class="stage" data-stage="${esc(stage.name)}">${pickHtml(space, config, stage)}${fields.length === 0 ? "" : `<div class="fields">${fields.join("")}</div>`}</div>`;
}

/**
 * This function gives the HTML of the form of each stage of a space. A meta option hides the other stages and shows the stages of each member.
 * The members of an option with a pool have no controls, because the engine gives the list.
 */
export function stagesHtml(space: StrategySpace, config: StrategyConfig, prefix: string): string {
  const meta = metaOf(space, config);
  if (meta === undefined) return space.stages.map((s) => stageHtml(space, config, s, prefix)).join("");
  const head = stageHtml(space, config, meta.stage, prefix);
  const members = meta.choice.members ?? [];
  const rule = meta.option.members!;
  if (rule.pool !== undefined) return `${head}<p class="hint">The engine gives the ${members.length} members of <code>${esc(meta.option.id)}</code>.</p>`;
  const inner = memberSpace(space);
  const blocks = members.map((m, k) => {
    const drop = members.length > rule.min ? `<button type="button" class="secondary" data-remove-member="${k}">Remove member ${k + 1}</button>` : "";
    return `<fieldset class="member" data-member="${k}"><legend>Member ${k + 1} of ${esc(meta.option.id)}</legend>${stagesHtml(inner, m, `${prefix}${k}.`)}${drop}</fieldset>`;
  });
  return `${head}${blocks.join("")}${members.length < rule.max ? `<p><button type="button" class="secondary" data-add-member>Add a member</button></p>` : ""}`;
}
