// Follows a shared Google Sheet: finds it from its link, and turns what changed in it since the
// last reading into dated records. Nothing is guessed: what cannot be placed is reported.
import { DAY } from "./core/values.js";

/** The sheet and tab that a link points to, or null. */
export function sheetFrom(link) {
  const id = /^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]{20,100})(?:[/?#]|$)/.exec(String(link).trim())?.[1];
  return id ? { id, gid: /[?&#]gid=(\d{1,12})/.exec(link)?.[1] ?? "0" } : null;
}

/**
 * @param before, after the `table` of two readings, from companyFromTable()
 * @param now the real time, in milliseconds
 * @returns {{ steps: object[], notes: string[] }} steps for Session.act(), oldest first
 */
export function updatesFrom({ session, before, after, now }) {
  const notes = [];
  const nameOf = ({ name }) => name.trim().toLowerCase();
  const old = new Map(before.rows.map((row) => [nameOf(row), row]));
  const fresh = new Map(after.rows.map((row) => [nameOf(row), row]));
  const only = (one, other) => [...one.keys()].filter((name) => !other.has(name)).map((name) => one.get(name).name);
  const [added, gone] = [only(fresh, old), only(old, fresh)];
  if (added.length) notes.push(`New in the sheet: ${added.join(", ")}. Connect it again to include ${added.length === 1 ? "it" : "them"}.`);
  if (gone.length) notes.push(`No longer in the sheet: ${gone.join(", ")}.`);

  const from = newDaysFrom(before.headings, after.headings);
  if (from === null) notes.push(`The column "${before.headings.at(-1)}" is gone, so the new days of sales could not be told apart. Connect the sheet again.`);
  const steps = [];
  for (const item of session.company.items) {
    const row = fresh.get(nameOf(item));
    const last = old.get(nameOf(item));
    if (!row || !last || JSON.stringify([row, after.headings]) === JSON.stringify([last, before.headings])) continue;
    const lastUse = session.records(null).filter((entry) => entry.item === item.id && entry.type === "use").map(({ at }) => Date.parse(at)).sort((a, b) => a - b).at(-1) ?? now - DAY;
    const sold = from === null ? [] : row.sold.slice(from);
    sold.forEach((value, index) => {
      // One column is one day later than the last, but never later than now.
      if (value !== null) steps.push({ do: "record", item: item.id, type: "use", at: session.stamp(Math.min(lastUse + (index + 1) * DAY, now - 120_000 + index * 1000)), value });
    });
    if (row.count !== last.count || sold.some((value) => value !== null)) steps.push({ do: "record", item: item.id, type: "count", at: session.stamp(now), value: row.count });
  }
  return { steps, notes };
}
/** Where the new days start: after all the old columns, or after the last of them when old ones were dropped. */
function newDaysFrom(before, after) {
  if (before.every((heading, index) => heading === after[index])) return before.length;
  const at = after.lastIndexOf(before.at(-1));
  return at < 0 ? null : at + 1;
}
