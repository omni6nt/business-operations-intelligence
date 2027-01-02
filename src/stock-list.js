// Turns a table copied from a spreadsheet into a company that Countersign can check. One row per
// product, one column per past day of sales. Nothing is guessed: what is missing is reported.
import { Session } from "./session.js";
import { DAY, HOUR, round } from "./core/values.js";

const MOST_PRODUCTS = 30;
const MOST_DAYS = 31;
const COLUMNS = [
  ["name", /^(product|item|name|goods|description)s?\b/i],
  ["count", /^(in stock|stock|count|on hand|qty|quantity|left|balance)\b/i],
  ["days", /(delivery|lead|arriv|restock)/i],
  ["cost", /(price|cost)/i],
  ["unit", /^units?$/i],
  ["phone", /(phone|whatsapp|mobile)/i],
];
/** A number that WhatsApp can open, or null. A local number gets its country code only where that is certain. */
export function phoneFrom(text, currency) {
  const digits = String(text ?? "").replace(/\D/g, "");
  if (currency === "NGN" && /^0?[789]\d{9}$/.test(digits)) return `234${digits.slice(-10)}`;
  return /^[1-9]\d{9,14}$/.test(digits) ? digits : null;
}
export const EXAMPLE = [
  ["Product", "In stock", "Delivery days", "Cost each", "Fri", "Sat", "Sun", "Mon"],
  ["Rice 5kg", "18", "3", "9800", "7", "9", "8", "6"],
  ["Cooking oil 1L", "60", "2", "2900", "5", "6", "4", "5"],
  ["Sugar 1kg", "9", "4", "1900", "3", "4", "2", "3"],
].map((row) => row.join("\t")).join("\n");

/** Cells of a pasted table. Spreadsheets copy with tabs; saved files use commas or semicolons, and quotes. */
export function cellsOf(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  const first = lines[0] ?? "";
  const mark = first.includes("\t") ? "\t" : (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ";" : ",";
  return lines.map((line) => {
    const cells = [];
    let cell = "";
    let quoted = false;
    for (let at = 0; at < line.length; at += 1) {
      const letter = line[at];
      if (quoted && letter === '"' && line[at + 1] === '"') { cell += '"'; at += 1; } else if (letter === '"' && (quoted || cell.trim() === "")) quoted = !quoted;
      else if (letter === mark && !quoted) { cells.push(cell.trim()); cell = ""; } else cell += letter;
    }
    return [...cells, cell.trim()];
  });
}
/** 1,250.50 and ₦9,800 are numbers. An empty cell is null, and anything else is NaN. */
const numberIn = (cell = "") => {
  const text = cell.replace(/^[^\d.-]+(?=[\d.])/, "").replace(/[\s,](?=\d{3}(\D|$))/g, "");
  return cell === "" || cell === "-" ? null : /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
};

/**
 * @param text the table, with a heading row
 * @param about { name, currency, cash, cover } cover: fewest days of stock to keep
 * @param now the moment of the stock count, in milliseconds
 * @param zone such as "+01:00"
 * @returns {{ ok: false, problems: string[] } | { ok: true, sample: object, products: number, days: number }}
 */
export function companyFromTable(text, { name, currency, cash, cover = 3 }, { now, zone }) {
  const [heading = [], ...rows] = cellsOf(String(text));
  const where = {};
  for (const [key, pattern] of COLUMNS) {
    const at = heading.findIndex((cell, index) => pattern.test(cell) && !Object.values(where).includes(index));
    if (at >= 0) where[key] = at;
  }
  const problems = [];
  for (const [key, label] of [["name", "Product"], ["count", "In stock"], ["days", "Delivery days"], ["cost", "Cost each"]]) if (where[key] === undefined) problems.push(`There is no "${label}" column. The first row must hold the headings.`);
  const sales = heading.map((_, index) => index).filter((index) => !Object.values(where).includes(index) && heading[index] !== "");
  if (sales.length < 3) problems.push("Add at least 3 columns of daily sales, oldest first, ending with yesterday.");
  if (sales.length > MOST_DAYS) problems.push(`Use at most ${MOST_DAYS} days of sales.`);
  if (!rows.length) problems.push("Add at least one product under the headings.");
  if (rows.length > MOST_PRODUCTS) problems.push(`Use at most ${MOST_PRODUCTS} products.`);
  if (problems.length) return { ok: false, problems };

  const stamp = stampIn(zone);
  const items = [];
  const entries = [];
  const table = [];
  rows.forEach((row, index) => {
    const product = row[where.name] ?? "";
    const line = `Row ${index + 2}${product ? ` (${product.slice(0, 40)})` : ""}`;
    const value = (key, label, { min = 0 } = {}) => {
      const number = numberIn(row[where[key]]);
      if (number === null || Number.isNaN(number) || number < min) { problems.push(`${line}: "${label}" must be a number${min ? ` above 0` : ""}.`); return min || 0; }
      return number;
    };
    if (!product) problems.push(`${line}: the product has no name.`);
    const count = value("count", "In stock");
    const days = value("days", "Delivery days", { min: 0.1 });
    const cost = value("cost", "Cost each", { min: 0.01 });
    const sold = sales.map((column) => {
      const number = numberIn(row[column]);
      if (Number.isNaN(number)) problems.push(`${line}: "${heading[column]}" must be a number, or empty when nobody wrote it down.`);
      return number;
    });
    const known = sold.filter((number) => number !== null && !Number.isNaN(number));
    const perDay = known.length ? known.reduce((sum, number) => sum + number, 0) / known.length : 0;
    const id = `product-${index + 1}`;
    const enough = (forDays) => Math.max(1, Math.ceil(perDay * forDays));
    // Two sizes to compare: enough to meet the rule again, and about a week more.
    const quantities = [...new Set([enough(Math.max(days, cover) + days + 1), enough(Math.max(days, cover) + days + 7)])];
    const phone = phoneFrom(row[where.phone], currency);
    table.push({ name: product, count, sold });
    items.push({ id, kind: "stock", ...(phone ? { phone } : {}), name: product.slice(0, 60), unit: (row[where.unit] || "units").slice(0, 20), deliveries: [{ id: "usual", name: "Usual", days, fee: 0, unitCost: cost }], orderOptions: quantities.map((quantity) => ({ quantity, delivery: "usual" })) });
    sold.forEach((number, day) => {
      // An empty day is unknown, not zero, so no record is made for it.
      if (number !== null && !Number.isNaN(number)) entries.push({ id: `${id}-sold-${day + 1}`, item: id, type: "use", at: stamp(now - (sales.length - day) * DAY), value: round(number), source: "typed" });
    });
    entries.push({ id: `${id}-count`, item: id, type: "count", at: stamp(now - HOUR / 60), value: round(count), source: "typed" });
  });
  if (problems.length) return { ok: false, problems: problems.slice(0, 8) };

  const sample = {
    live: true, startsAt: stamp(now),
    company: {
      name: String(name ?? "").trim() || "My business", industry: "Shop", currency, limits: { cash, singleOrder: cash },
      departments: [{ id: "stock", name: "Stock", contact: "Whoever looks after stock" }], items,
      rules: items.map(({ id }) => ({ id: `${id}-cover`, type: "stock_shortage", item: id, department: "stock", enabled: true, minimumDaysCover: cover, averageOverDays: Math.max(7, sales.length + 1), minimumDaysRecorded: 3, staleAfterHours: 72 })),
    },
    entries,
  };
  try { new Session(sample); } catch (error) { return { ok: false, problems: [error.message] }; }
  return { ok: true, sample, products: items.length, days: sales.length, table: { headings: sales.map((index) => heading[index]), rows: table } };
}

const stampIn = (zone) => (time) => {
  const [, sign, hours, minutes] = /([+-])(\d\d):(\d\d)/.exec(zone) ?? [null, "+", "0", "0"];
  const shift = (sign === "-" ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) * 60_000;
  return `${new Date(Math.floor(time / 60_000) * 60_000 + shift).toISOString().slice(0, 19)}${zone}`;
};
