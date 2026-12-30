// Words, numbers, dates and small pieces shared by the operations page. None is about one company.

/** Build an element. Children are added as text or nodes, never as HTML. */
export function h(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

export const RECORDS = {
  count: ["Stock count", "Counted"], use: ["Used or sold", "Quantity"], delivery: ["Delivery received", "Quantity"],
  expense: ["Expense", "Amount"], credit: ["Refund or credit", "Amount"], limit_change: ["Limit increase", "Amount"], transfer: ["Transfer in", "Amount"],
  reading: ["Reading", "Reading"], inspection: ["Inspection", ""],
};
const SOURCES = { sample: "Sample", typed: "Added by you", replay: "Simulation" };
export const SETTINGS = {
  minimumDaysCover: "Minimum days of cover", averageOverDays: "Days in the average", minimumDaysRecorded: "Days of use needed",
  staleAfterHours: "Records too old after (hours)", staleAfterDays: "Records too old after (days)",
  failAbovePercent: "Fails above (% of the limit)", limit: "Limit", readingsInARow: "Readings needed in a row", risingBy: "Rise that counts",
};
export const STATES = { fails: ["critical", "Needs attention"], watching: ["warning", "Watching"], not_enough_data: ["unknown", "Not enough data"], passes: ["good", "Within its rule"] };
const ICONS = { critical: "✕", warning: "!", unknown: "?", good: "✓" };
export const badge = (level, text) => h("span", { class: "status", "data-level": level }, h("span", { class: "icon", "aria-hidden": "true" }, ICONS[level]), text);

export const money = ({ currency }, value) => new Intl.NumberFormat("en-NG", { style: "currency", currency, currencyDisplay: "narrowSymbol", maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(value);
const amount = (company, item, value) => (item.kind === "budget" ? money(company, value) : `${value} ${item.unit}`);
/** A value from the engine, in the unit that the engine gave for it. */
export function inUnit(company, item, value, unit) {
  if (unit === "money") return money(company, value);
  if (unit === "item") return `${value} ${item.unit}`;
  if (unit === "days") return duration(value);
  if (unit === "percent") return `${value}% of the limit`;
  return String(value);
}
export function duration(days) {
  if (days === 0) return "None";
  const [value, unit] = days < 1 ? [Math.round(days * 24 * 10) / 10, "hour"] : [Math.round(days * 10) / 10, "day"];
  return `${value} ${unit}${value === 1 ? "" : "s"}`;
}

/** Records are written in the sample's own time zone, so their digits are shown as they are. */
export function when(at) {
  const day = new Date(`${at.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return `${day}, ${at.slice(11, 16)}`;
}
/** A moment as local digits in the sample's time zone, such as 2026-12-29T07:00. */
export function local(time, zone) {
  const [, sign, hours, minutes] = /([+-])(\d\d):(\d\d)/.exec(zone) ?? [null, "+", "0", "0"];
  return new Date(time + (sign === "-" ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) * 60_000).toISOString().slice(0, 16);
}

export function recordsTable(company, records) {
  const newest = [...records].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return h("div", { class: "scroll" }, h("table", {},
    h("thead", {}, h("tr", {}, ...["When", "Record", "Value", "Note", "Source"].map((name) => h("th", { scope: "col" }, name)))),
    h("tbody", {}, ...newest.map((entry) => {
      const item = company.items.find(({ id }) => id === entry.item);
      const from = company.items.find(({ id }) => id === entry.fromItem);
      return h("tr", { "data-entry": entry.id }, h("td", {}, when(entry.at)), h("td", {}, RECORDS[entry.type][0]), h("td", {}, entry.value === undefined ? "" : amount(company, item, entry.value)),
        h("td", {}, [entry.note, from && `From ${from.name}`].filter(Boolean).join(". ")), h("td", {}, SOURCES[entry.source]));
    }))));
}
