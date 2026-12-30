// Small checks shared by the core. Each returns a plain-language problem, or null when fine.
export const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
export const round = (value, places = 2) => Math.round((value + Number.EPSILON) * 10 ** places) / 10 ** places;
export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;

export function numberProblem(value, { min = 0, max = 1e12, whole = false } = {}) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "must be a number";
  if (whole && !Number.isInteger(value)) return "must be a whole number";
  if (value < min || value > max) return `must be from ${min} to ${max}`;
  return null;
}

export function textProblem(value, { max = 80 } = {}) {
  if (typeof value !== "string" || value.trim() === "") return "must be filled in";
  if (value.length > max) return `must be at most ${max} characters`;
  return null;
}

/** Milliseconds for a full date and time with a time zone, or null. */
export function parseTime(value) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(value)) return null;
  const time = Date.parse(value);
  // Date.parse turns 30 February into 2 March. Refuse it instead.
  const [, year, month, day] = /^(\d{4})-(\d\d)-(\d\d)/.exec(value).map(Number);
  const real = new Date(Date.UTC(year, month - 1, day));
  return Number.isNaN(time) || real.getUTCMonth() !== month - 1 || real.getUTCDate() !== day ? null : time;
}
