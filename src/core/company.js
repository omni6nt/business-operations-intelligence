// A company's own setup: departments, watched items, rules and limits. The setup decides what
// is checked and when it fails. The code in this folder knows nothing about any one company.
import { overspending } from "./rules/overspending.js";
import { risingReading } from "./rules/rising-reading.js";
import { stockShortage } from "./rules/stock-shortage.js";
import { isObject, numberProblem, parseTime, textProblem } from "./values.js";

export const RULE_TYPES = Object.freeze({
  stock_shortage: stockShortage,
  overspending,
  rising_reading: risingReading,
});

/** Every reason a setup cannot be used, each naming where it is. An empty list means it can. */
export function companyProblems(company) {
  if (!isObject(company)) return ["The company setup is not readable."];
  const problems = [];
  const add = (where, problem) => { if (problem) problems.push(`${where} ${problem}.`); };
  const list = (name) => {
    if (Array.isArray(company[name]) && company[name].length > 0 && company[name].every(isObject)) return company[name];
    problems.push(`${name} must list at least one.`);
    return [];
  };
  const unique = (name, values) => { if (new Set(values).size !== values.length) problems.push(`${name} must all be different.`); };

  add("Company name", textProblem(company.name));
  add("Industry", textProblem(company.industry));
  add("Currency", /^[A-Z]{3}$/.test(company.currency ?? "") ? null : "must be a three-letter code");
  for (const limit of ["cash", "singleOrder"]) add(`Limit ${limit}`, numberProblem(company.limits?.[limit]));

  const departments = list("departments");
  unique("Department ids", departments.map(({ id }) => id));
  unique("Department names", departments.map(({ name }) => String(name).trim().toLowerCase()));
  for (const { id, name, contact } of departments) {
    add(`Department ${id}: id`, idProblem(id));
    add(`Department ${id}: name`, textProblem(name, { max: 40 }));
    add(`Department ${id}: contact`, textProblem(contact, { max: 60 }));
  }

  const items = list("items");
  unique("Item ids", items.map(({ id }) => id));
  for (const item of items) {
    const where = `Item ${item.id}`;
    add(`${where}: id`, idProblem(item.id));
    add(`${where}: name`, textProblem(item.name, { max: 60 }));
    add(`${where}: unit`, textProblem(item.unit, { max: 20 }));
    if (item.kind === "stock") stockProblems(item, where, add);
    else if (item.kind === "budget") budgetProblems(item, where, add);
    else if (item.kind === "equipment") equipmentProblems(item, where, add);
    else problems.push(`${where}: kind is not recognised.`);
  }

  const rules = list("rules");
  unique("Rule ids", rules.map(({ id }) => id));
  for (const rule of rules) {
    const where = `Rule ${rule.id}`;
    add(`${where}: id`, idProblem(rule.id));
    add(`${where}: enabled`, typeof rule.enabled === "boolean" ? null : "must be on or off");
    if (!departments.some(({ id }) => id === rule.department)) problems.push(`${where}: its department does not exist.`);
    const type = Object.hasOwn(RULE_TYPES, rule.type) ? RULE_TYPES[rule.type] : null;
    if (!type) { problems.push(`${where}: type is not recognised.`); continue; }
    const item = items.find(({ id }) => id === rule.item);
    if (!item) problems.push(`${where}: it watches something that does not exist.`);
    else if (item.kind !== type.itemKind) problems.push(`${where}: this type of rule cannot watch ${item.name}.`);
    for (const [name, range] of Object.entries(type.settings)) add(`${where}: ${name}`, numberProblem(rule[name], range));
    const known = ["id", "type", "item", "department", "enabled", ...Object.keys(type.settings)];
    for (const key of Object.keys(rule)) if (!known.includes(key)) problems.push(`${where}: ${key} is not a setting of this rule.`);
  }
  return problems;
}

/** Change one part of a setup. Returns the new setup, or the reasons it was refused. */
export function changeCompany(company, change) {
  const next = structuredClone(company);
  change(next);
  const problems = companyProblems(next);
  return problems.length ? { ok: false, problems } : { ok: true, company: next };
}

const idProblem = (id) => (/^[a-z][a-z0-9-]{0,39}$/.test(id ?? "") ? null : "must be a short lower-case id");

/** Such as https://supplier.example/quotes. Plain http is for a supplier on the same computer. */
function isNetwork(text) {
  let url;
  try { url = new URL(text); } catch { return false; }
  return text.length <= 300 && !url.username && !url.password && !url.search && !url.hash && (url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)));
}

function stockProblems(item, where, add) {
  // An optional supplier that can be asked for a price, and its code for the item.
  if (item.supplier !== undefined) {
    add(`${where}: supplier`, /^[a-z][a-z0-9_]{0,39}$/.test(item.supplier?.id ?? "") ? null : "needs an id");
    add(`${where}: supplier's product code`, /^[A-Z0-9-]{1,40}$/.test(item.supplier?.sku ?? "") ? null : "must be capital letters, digits and hyphens");
  }
  // Others that sell the same thing, under their own codes.
  if (item.alsoSoldBy !== undefined) {
    const others = Array.isArray(item.alsoSoldBy) ? item.alsoSoldBy : [null];
    const ids = [item.supplier?.id, ...others.map((other) => other?.id)];
    add(`${where}: other suppliers`, others.length <= 5 && others.every((other) => /^[a-z][a-z0-9_]{0,39}$/.test(other?.id ?? "") && /^[A-Z0-9-]{1,40}$/.test(other?.sku ?? "")) && new Set(ids).size === ids.length ? null : "need an id and a product code, each its own");
    for (const { name, network, delivery } of others.filter((other) => other?.network !== undefined)) {
      add(`${where}: linked supplier`, textProblem(name, { max: 60 }) ?? (isNetwork(network) ? null : "needs the https address of its network") ?? (/^[a-z][a-z0-9_-]{0,39}$/.test(delivery ?? "") ? null : "needs a delivery type"));
    }
  }
  const deliveries = Array.isArray(item.deliveries) ? item.deliveries : [];
  if (deliveries.length === 0) add(`${where}: deliveries`, "must list at least one");
  for (const delivery of deliveries) {
    add(`${where}: delivery id`, idProblem(delivery.id));
    add(`${where}: delivery name`, textProblem(delivery.name, { max: 40 }));
    add(`${where}: delivery days`, numberProblem(delivery.days, { min: 0.1, max: 365 }));
    add(`${where}: delivery fee`, numberProblem(delivery.fee));
    add(`${where}: unit cost`, numberProblem(delivery.unitCost, { min: 0.01 }));
  }
  const options = Array.isArray(item.orderOptions) ? item.orderOptions : [];
  if (options.length === 0) add(`${where}: order options`, "must list at least one");
  for (const { quantity, delivery } of options) {
    add(`${where}: order quantity`, numberProblem(quantity, { min: 1, max: 100000, whole: true }));
    add(`${where}: order delivery`, deliveries.some(({ id }) => id === delivery) ? null : "must be one of the item's deliveries");
  }
}

function budgetProblems(item, where, add) {
  add(`${where}: approved limit`, numberProblem(item.approvedLimit, { min: 1 }));
  const from = parseTime(item.period?.from);
  const to = parseTime(item.period?.to);
  add(`${where}: period`, from === null || to === null || from >= to ? "needs a start before its end" : null);
}

function equipmentProblems(item, where, add) {
  const checks = Array.isArray(item.checks) ? item.checks : [];
  if (checks.length === 0) add(`${where}: checks`, "must list at least one");
  for (const check of checks) {
    add(`${where}: check id`, idProblem(check.id));
    add(`${where}: check label`, textProblem(check.label, { max: 80 }));
    add(`${where}: check cost`, numberProblem(check.cost));
    add(`${where}: check hours`, numberProblem(check.hours, { max: 720 }));
    add(`${where}: check inspects`, typeof check.inspects === "boolean" ? null : "must be yes or no");
  }
}
