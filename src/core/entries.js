// Operational records. An entry is one dated fact about one watched item. Entries are only
// ever added, so a finding can always point back to the facts behind it.
import { isObject, numberProblem, parseTime, textProblem } from "./values.js";

/** Which facts can be recorded about each kind of item. */
export const ENTRY_TYPES = Object.freeze({
  stock: Object.freeze({
    count: { value: { min: 0, max: 1e7 } },
    use: { value: { min: 0, max: 1e7 } },
    delivery: { value: { min: 0.001, max: 1e7 } },
  }),
  budget: Object.freeze({
    expense: { value: { min: 0.01, max: 1e12 }, note: true },
    credit: { value: { min: 0.01, max: 1e12 }, note: true },
    limit_change: { value: { min: 0.01, max: 1e12 }, note: true },
    transfer: { value: { min: 0.01, max: 1e12 }, fromItem: true },
  }),
  equipment: Object.freeze({
    reading: { value: { min: -100, max: 1000 } },
    inspection: { note: true },
  }),
});
export const SOURCES = Object.freeze(["sample", "replay", "typed"]);

/** Every reason an entry cannot be accepted. An empty list means it can. */
export function entryProblems(company, entry, now) {
  if (!isObject(entry)) return ["The record is not readable."];
  const item = company.items.find(({ id }) => id === entry.item);
  if (!item) return ["The record is about something this company does not watch."];
  const spec = Object.hasOwn(ENTRY_TYPES[item.kind], entry.type) ? ENTRY_TYPES[item.kind][entry.type] : null;
  if (!spec) return [`"${String(entry.type).slice(0, 40)}" is not a kind of record for ${item.name}.`];
  const problems = [];
  if (textProblem(entry.id, { max: 60 })) problems.push("The record needs an id.");
  if (!SOURCES.includes(entry.source)) problems.push("The record needs a known source.");
  const at = parseTime(entry.at);
  if (at === null) problems.push("The record needs a full date and time.");
  else if (at > now) problems.push("The record is dated in the future.");
  if (spec.value) {
    const problem = numberProblem(entry.value, spec.value);
    if (problem) problems.push(`The amount ${problem}.`);
  }
  if (spec.note || entry.note !== undefined) {
    const problem = textProblem(entry.note, { max: 200 });
    if (problem) problems.push(`The note ${problem}.`);
  }
  if (spec.fromItem) {
    const from = company.items.find(({ id }) => id === entry.fromItem);
    if (!from || from.kind !== "budget" || from.id === item.id) problems.push("A transfer needs another budget to take the money from.");
  }
  const known = ["id", "item", "type", "value", "at", "source", "note", "fromItem"];
  if (Object.keys(entry).some((key) => !known.includes(key))) problems.push("The record has a field that is not recognised.");
  return problems;
}

/** Entries about one item up to a moment, oldest first. Equal times keep the order recorded. */
export function entriesAbout(entries, itemId, { until = Infinity, types = null } = {}) {
  return entries
    .filter((entry) => entry.item === itemId && Date.parse(entry.at) <= until && (!types || types.includes(entry.type)))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
