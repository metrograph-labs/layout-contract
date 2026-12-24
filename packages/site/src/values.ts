// The checks of the numbers in the data files. Each check of a file uses them, so two files do not read one number in two ways.

/** This function tells if a value is a count: a whole number from 0. */
export const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;

/** This function tells if a value is a ratio: a finite number above 0. */
export const isRatio = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;
