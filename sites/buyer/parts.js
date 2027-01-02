// Words, numbers, dates and small pieces shared by every view. None is about one company.

/** Build an element. Children are added as text or nodes, never as HTML. `onclick` and the like take functions. */
export function h(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  set(node, attributes);
  node.append(...children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}
/** The same for drawings. */
export function s(tag, attributes = {}, ...children) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  set(node, attributes);
  node.append(...children.flat(Infinity).filter(Boolean));
  return node;
}
function set(node, attributes) {
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === null) continue;
    // data-met="false" means something. A missing one would not.
    if (typeof value === "boolean" && name.startsWith("data-")) { node.setAttribute(name, String(value)); continue; }
    if (value === false) continue;
    if (typeof value === "function") node.addEventListener(name.slice(2), value);
    else node.setAttribute(name, value === true ? "" : value);
  }
}
export const $ = (selector, root = document) => root.querySelector(selector);
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, calm() ? 0 : ms); });

export const RECORDS = {
  count: ["Stock count", "Counted"], use: ["Used or sold", "Quantity"], delivery: ["Delivery received", "Quantity"],
  expense: ["Expense", "Amount"], credit: ["Refund or credit", "Amount"], limit_change: ["Limit increase", "Amount"], transfer: ["Transfer in", "Amount"],
  reading: ["Reading", "Reading"], inspection: ["Inspection", ""],
};
export const SOURCES = { sample: "Sample", typed: "Added by you", replay: "Simulation" };
export const SETTINGS = {
  minimumDaysCover: ["Minimum cover", "days"], averageOverDays: ["Average use over", "days"], minimumDaysRecorded: ["Days of use needed", "days"],
  staleAfterHours: ["Records too old after", "hours"], staleAfterDays: ["Records too old after", "days"],
  failAbovePercent: ["Problem above", "% of the limit"], limit: ["Limit", ""], readingsInARow: ["Readings in a row", "readings"], risingBy: ["Rise that counts", ""],
};
/** How each state of a rule or a problem looks and reads. */
export const TONES = {
  trouble: "Needs you", sign: "Waiting for your countersignature", moving: "In progress", proven: "Proven fixed", healthy: "Within its rule", watching: "Watching", unknown: "Not enough data", cleared: "No longer detected",
};
export function toneOf(result, problem) {
  if (problem) return { awaiting: "sign", approved: "moving", assigned: "moving", checking: "moving", resolved: "proven", cleared: "cleared" }[problem.status] ?? "trouble";
  return { fails: "trouble", watching: "watching", not_enough_data: "unknown", passes: "healthy" }[result.state];
}

export const money = ({ currency }, value) => new Intl.NumberFormat("en-NG", { style: "currency", currency, currencyDisplay: "narrowSymbol", maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(value);
export const plain = (value) => new Intl.NumberFormat("en-NG", { maximumFractionDigits: 1 }).format(value);
export const amount = (company, item, value) => (item.kind === "budget" ? money(company, value) : `${plain(value)} ${item.unit}`);
/** A value from the engine, in the unit that the engine gave for it. */
export function inUnit(company, item, value, unit) {
  if (unit === "money") return money(company, value);
  if (unit === "item") return `${plain(value)} ${item.unit}`;
  if (unit === "days") return duration(value);
  if (unit === "percent") return `${value}% of the limit`;
  return String(value);
}
export function duration(days) {
  if (days === 0) return "Right away";
  const [value, unit] = days < 1 / 24 ? [Math.round(days * 24 * 60), "minute"] : days < 1 ? [Math.round(days * 24 * 10) / 10, "hour"] : [Math.round(days * 10) / 10, "day"];
  return `${value} ${unit}${value === 1 ? "" : "s"}`;
}
/** Records are written in the sample's own time zone, so their digits are shown as they are. */
export function when(at, { year = false } = {}) {
  const day = new Date(`${at.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC", ...(year ? { year: "numeric" } : {}) });
  return `${day}, ${at.slice(11, 16)}`;
}
export const realTime = (device) => new Date(device).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** How long a real offer still stands. A sample has its own day, so a date beside it would only confuse. */
export const validFor = (until) => { const left = Date.parse(until) - Date.now(); return left <= 0 ? "no longer valid" : `good for the next ${duration(left < 3_600_000 ? Math.ceil(left / 60_000) / 1440 : left / 86_400_000)}`; };

/** One finding in a few words, by the kind of rule. */
export function brief(company, item, result) {
  const { facts } = result;
  if (!facts) return "I need newer records";
  if (result.type === "stock_shortage") return facts.daysCover === null ? "Nothing is being used" : facts.onHand === 0 ? `None left, delivery takes ${duration(facts.slowestDeliveryDays)}` : `Lasts ${duration(facts.daysCover)}, delivery takes ${duration(facts.slowestDeliveryDays)}`;
  if (result.type === "overspending") { const { over } = result.private; return over > 0 ? `${money(company, over)} over its limit` : `${money(company, -over)} left`; }
  const last = facts.values.at(-1);
  return result.state === "passes" ? `${last} ${item.unit}, normal` : facts.rise > 0 ? `${last} ${item.unit} and climbing` : `${last} ${item.unit}, too high`;
}

export function recordsTable(company, records, { item: showItem = false } = {}) {
  const newest = [...records].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const nameOf = (id) => company.items.find((item) => item.id === id).name;
  return h("div", { class: "scroll" }, h("table", { class: "records" },
    h("thead", {}, h("tr", {}, ["When", showItem && "About", "Record", "Value", "Note", "Source"].filter(Boolean).map((name) => h("th", { scope: "col" }, name)))),
    h("tbody", {}, newest.map((entry) => h("tr", { "data-entry": entry.id, "data-source": entry.source },
      h("td", {}, when(entry.at)), showItem && h("td", {}, nameOf(entry.item)), h("td", {}, RECORDS[entry.type][0]),
      h("td", { class: "number" }, entry.value === undefined ? "" : amount(company, company.items.find(({ id }) => id === entry.item), entry.value)),
      h("td", {}, [entry.note, entry.fromItem && `From ${nameOf(entry.fromItem)}`].filter(Boolean).join(". ")), h("td", {}, h("span", { class: "source" }, SOURCES[entry.source])))))));
}
export const button = (text, onclick, attributes = {}) => h("button", { type: "button", onclick, ...attributes }, text);
export const field = (label, name, attributes = {}) => h("label", {}, h("span", {}, label), h("input", { type: "text", name, maxlength: "60", autocomplete: "off", required: true, ...attributes }));
export const valuesOf = (form) => Object.fromEntries(new FormData(form));
