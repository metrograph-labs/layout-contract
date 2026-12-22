// The options of the scripts of the joint bench: `--name value` pairs, read by `parseArgs` of `node:util` in its strict mode.
// Each script gives the table of its options. A name that the table does not have, a name with no value and a text where a number belongs are errors.
// This module stays here until the library of the home (the area of the arguments of command-line tools) exists.
import { parseArgs } from "node:util";

/** One option of a script. The type is `string` by default. */
export interface CliOption {
  /** `number` is a finite number, and `integer` is a whole number. Each has its `min`. The value in the result stays the text of the option. */
  readonly type?: "string" | "number" | "integer";
  /** The least value of a `number` or an `integer`. */
  readonly min?: number;
  /** The values that a `string` option takes. */
  readonly choices?: readonly string[];
  /** With `true`, the option can have no value: `--total` alone gives the empty text. */
  readonly optionalValue?: true;
}

/** The table of the options of a script, by name with no `--`. */
export type CliOptions = Readonly<Record<string, CliOption>>;

/** The options of a command line, by name. The value is the text that the command line gave. */
export type CliArgs = Partial<Record<string, string>>;

/** This function reads the text of a number option, or throws a `RangeError` that names the option. */
function checkNumber(name: string, option: CliOption, text: string): void {
  const value = text.trim() === "" ? Number.NaN : Number(text);
  const min = option.min;
  const kind = option.type === "integer" ? "a whole number" : "a number";
  const bound = min === undefined ? "" : ` of ${min} or more`;
  if (!(option.type === "integer" ? Number.isInteger(value) : Number.isFinite(value)) || (min !== undefined && value < min)) {
    throw new RangeError(`The option --${name} is ${kind}${bound}, not "${text}".`);
  }
}

/**
 * This function reads the options of a command line (the arguments after the command), as `--name value` pairs.
 * It throws a `RangeError` for a name that `options` does not have, for a name with no value, for a value that is not a number where the option is a number, and for a text where the option has `choices`.
 * It throws a `RangeError` for an argument that is not an option. An option that the line gives two times takes the last value.
 */
export function parseCliOptions(options: CliOptions, argv: readonly string[]): CliArgs {
  // A flag with an optional value gets the value "" when the next argument is another option or does not exist.
  const line: string[] = [];
  for (const [i, arg] of argv.entries()) {
    line.push(arg);
    const name = /^--([^=]+)$/.exec(arg)?.[1];
    const next = argv[i + 1];
    if (name !== undefined && options[name]?.optionalValue === true && (next === undefined || next.startsWith("--"))) line.push("");
  }
  let values: Record<string, string | boolean | (string | boolean)[] | undefined>;
  try {
    values = parseArgs({ args: line, options: Object.fromEntries(Object.keys(options).map((name) => [name, { type: "string" as const }])), strict: true, allowPositionals: false }).values;
  } catch (error) {
    const known = Object.keys(options).sort().map((name) => `--${name}`).join(" ");
    throw new RangeError(`${error instanceof Error ? error.message : String(error)} The options are ${known === "" ? "none" : known}.`);
  }
  const args: Record<string, string> = {};
  for (const [name, value] of Object.entries(values)) {
    if (typeof value !== "string") continue;
    const option = options[name]!;
    if (option.type === "number" || option.type === "integer") checkNumber(name, option, value);
    if (option.choices !== undefined && !option.choices.includes(value)) throw new RangeError(`The option --${name} is ${option.choices.join(", ")}, not "${value}".`);
    args[name] = value;
  }
  return args;
}
