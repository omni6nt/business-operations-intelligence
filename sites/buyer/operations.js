// The operations page. It draws what the detection engine reports for the chosen company.
// Which company, items, rules and records exist all comes from the company's setup file.
import { COMPANIES } from "./config.js";
import { ENTRY_TYPES } from "./lib/core/entries.js";
import { Session } from "./lib/session.js";

const $ = (selector) => document.querySelector(selector);
/** Build an element. Children are added as text or nodes, never as HTML. */
function h(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

// Words for each kind of record, rule and state. None of them is about one company.
const RECORDS = {
  count: ["Stock count", "Counted"], use: ["Used or sold", "Quantity"], delivery: ["Delivery received", "Quantity"],
  expense: ["Expense", "Amount"], credit: ["Refund or credit", "Amount"], limit_change: ["Limit increase", "Amount"], transfer: ["Transfer in", "Amount"],
  reading: ["Reading", "Reading"], inspection: ["Inspection", ""],
};
const SOURCES = { sample: "Sample", typed: "Added by you", replay: "Simulation" };
const SETTINGS = {
  minimumDaysCover: "Minimum days of cover", averageOverDays: "Days in the average", minimumDaysRecorded: "Days of use needed",
  staleAfterHours: "Records too old after (hours)", staleAfterDays: "Records too old after (days)",
  failAbovePercent: "Fails above (% of the limit)", limit: "Limit", readingsInARow: "Readings needed in a row", risingBy: "Rise that counts",
};
const STATES = { fails: ["critical", "Needs attention"], watching: ["warning", "Watching"], not_enough_data: ["unknown", "Not enough data"], passes: ["good", "Within its rule"] };
const ICONS = { critical: "✕", warning: "!", unknown: "?", good: "✓" };
const badge = (level, text) => h("span", { class: "status", "data-level": level }, h("span", { class: "icon", "aria-hidden": "true" }, ICONS[level]), text);

const sessions = new Map();
let current = null;
let opening = 0;

async function open(id) {
  const turn = (opening += 1);
  const listed = COMPANIES.find((company) => company.id === id) ?? COMPANIES[0];
  if (!sessions.has(listed.id)) {
    const response = await fetch(new URL(listed.file, import.meta.url));
    if (!response.ok) throw new Error(`${listed.name} could not be loaded.`);
    sessions.set(listed.id, new Session(await response.json()));
  }
  // The visitor may have chosen another company while this one was loading.
  if (turn !== opening) return;
  current = { id: listed.id, session: sessions.get(listed.id) };
  $(`#companies input[value="${listed.id}"]`).checked = true;
  // A link to the page keeps the company.
  history.replaceState(null, "", `?company=${listed.id}`);
  fillForm();
  draw();
}

function draw() {
  const { session } = current;
  const { company } = session;
  const { results, findings } = session.detect();
  $("#company-name").textContent = company.name;
  $("#company-facts").textContent = `${company.industry}. ${results.length} rules checked as of ${when(new Date(session.now + offset()).toISOString())}. ${session.typed.length ? `${session.typed.length} added by you.` : ""}`;
  $("#summary").textContent = findings.length === 0 ? "No problems found" : findings.length === 1 ? "1 problem found" : `${findings.length} problems found`;
  $("#findings").replaceChildren(...findings.map((result) => drawResult(company, result, true)));
  const others = results.filter(({ state }) => state !== "fails");
  $("#others").hidden = others.length === 0;
  $("#other-results").replaceChildren(...others.map((result) => drawResult(company, result, false)));
}

function drawResult(company, result, isFinding) {
  const item = company.items.find(({ id }) => id === result.item);
  const department = company.departments.find(({ id }) => id === result.department);
  const [level, words] = STATES[result.state];
  const box = h("article", { class: "result", "data-rule": result.rule, "data-state": result.state, ...(result.label ? { "data-label": result.label } : {}) });
  box.append(
    h("header", {}, h("h3", {}, item.name), isFinding
      ? badge(result.label === "confirmed" ? "critical" : "warning", result.label === "confirmed" ? "Confirmed" : "Suspected")
      : badge(level, words)),
    h("p", { class: "reason" }, result.reason));
  if (result.why) box.append(h("p", {}, `Why ${result.label}: ${result.why}`));
  if (result.private) {
    const { spent, limit, over } = result.private;
    box.append(h("p", { class: "amounts" }, `${money(company, spent)} spent of ${money(company, limit)}. ${over > 0 ? `${money(company, over)} over.` : `${money(company, -over)} left.`}`));
  }
  box.append(h("p", { class: "small" }, `Department: ${department.name}. Contact: ${department.contact}.`));
  if (isFinding && item.supplierPage) {
    box.append(h("p", {}, h("a", { href: item.supplierPage }, "Try the supplier quote demo"), ". It uses its own earlier sample figures, not the records on this page."));
  }
  const details = h("details", {}, h("summary", {}, `Evidence: ${result.evidence.length} ${result.evidence.length === 1 ? "record" : "records"}`));
  if (result.evidence.length) details.append(evidenceTable(company, result.evidence));
  details.append(h("h4", {}, "Rule settings"), h("dl", {}, ...Object.entries(result.settings).flatMap(([name, value]) => [h("dt", {}, SETTINGS[name] ?? name), h("dd", {}, String(value))])));
  box.append(details);
  return box;
}

function evidenceTable(company, evidence) {
  const newest = [...evidence].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return h("div", { class: "scroll" }, h("table", {},
    h("thead", {}, h("tr", {}, ...["When", "Record", "Value", "Note", "Source"].map((name) => h("th", { scope: "col" }, name)))),
    h("tbody", {}, ...newest.map((entry) => {
      const item = company.items.find(({ id }) => id === entry.item);
      const from = company.items.find(({ id }) => id === entry.fromItem);
      return h("tr", { "data-entry": entry.id }, h("td", {}, when(entry.at)), h("td", {}, RECORDS[entry.type][0]), h("td", {}, entry.value === undefined ? "" : amount(company, item, entry.value)),
        h("td", {}, [entry.note, from && `From ${from.name}`].filter(Boolean).join(". ")), h("td", {}, SOURCES[entry.source]));
    }))));
}

// Adding a record

function fillForm() {
  const { items } = current.session.company;
  $("#item").replaceChildren(...items.map(({ id, name }) => h("option", { value: id }, name)));
  suggestTime();
  fillTypes();
  say("");
}

/** Offer only the records that this kind of item can have, and only the fields each needs. */
function fillTypes() {
  const item = chosenItem();
  $("#type").replaceChildren(...Object.keys(ENTRY_TYPES[item.kind]).map((type) => h("option", { value: type }, RECORDS[type][0])));
  fillFields();
}
function fillFields() {
  const { items, currency } = current.session.company;
  const item = chosenItem();
  const type = $("#type").value;
  const spec = ENTRY_TYPES[item.kind][type];
  $("#value-label").textContent = `${RECORDS[type][1]} (${item.kind === "budget" ? currency : item.unit})`;
  $("#fromItem").replaceChildren(...items.filter(({ kind, id }) => kind === "budget" && id !== item.id).map(({ id, name }) => h("option", { value: id }, name)));
  for (const field of ["value", "note", "fromItem"]) {
    for (const node of document.querySelectorAll(`[data-field="${field}"]`)) node.hidden = !spec[field];
    $(`#${field}`).required = Boolean(spec[field]);
  }
}
const chosenItem = () => current.session.company.items.find(({ id }) => id === $("#item").value);

/** Suggest a minute after the latest record, so that two records rarely share a moment. */
function suggestTime() {
  $("#at").value = new Date(current.session.now + offset() + 60_000).toISOString().slice(0, 16);
}

function submit(event) {
  event.preventDefault();
  const { session } = current;
  const spec = ENTRY_TYPES[chosenItem().kind][$("#type").value];
  const before = stateOfRules();
  const added = session.add({
    item: $("#item").value, type: $("#type").value, at: `${$("#at").value}:00${session.zone}`,
    value: spec.value ? ($("#value").value === "" ? undefined : Number($("#value").value)) : undefined,
    note: spec.note ? $("#note").value.trim() : undefined, fromItem: spec.fromItem ? $("#fromItem").value : undefined,
  });
  if (!added.ok) return say(added.problems.join(" "), "failed");
  draw();
  $("#value").value = "";
  $("#note").value = "";
  suggestTime();
  const { items } = session.company;
  const changes = session.detect().results.filter(({ rule, state }) => before.get(rule) !== state)
    .map(({ item, state }) => `${items.find(({ id }) => id === item).name} is now "${STATES[state][1]}".`);
  return say(`Record added and every rule checked again. ${changes.join(" ") || "No result changed."}`, "added");
}
const stateOfRules = () => new Map(current.session.detect().results.map(({ rule, state }) => [rule, state]));

function say(text, kind = "") {
  $("#message").textContent = text;
  $("#message").dataset.kind = kind;
}

// Numbers and dates, in the company's own currency and time zone

const money = ({ currency }, value) => new Intl.NumberFormat("en-NG", { style: "currency", currency, currencyDisplay: "narrowSymbol", maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(value);
const amount = (company, item, value) => (item.kind === "budget" ? money(company, value) : `${value} ${item.unit}`);
function offset() {
  const [, sign, hours, minutes] = /([+-])(\d\d):(\d\d)/.exec(current.session.zone) ?? [null, "+", "0", "0"];
  return (sign === "-" ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) * 60_000;
}
/** Records are written in the sample's own time zone, so their digits are shown as they are. */
function when(at) {
  const day = new Date(`${at.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return `${day}, ${at.slice(11, 16)}`;
}

$("#companies").append(...COMPANIES.map(({ id, industry }) => h("label", {}, h("input", { type: "radio", name: "company", value: id }), industry)));
const fail = (error) => { $("#company-name").textContent = "This page could not load the company"; $("#company-facts").textContent = error.message; };
$("#companies").addEventListener("change", (event) => open(event.target.value).catch(fail));
$("#item").addEventListener("change", fillTypes);
$("#type").addEventListener("change", fillFields);
$("#add-record").addEventListener("submit", submit);
$("#reset").addEventListener("click", () => {
  current.session.reset();
  draw();
  suggestTime();
  say("Your records were removed. The page shows the sample again.", "added");
});
await open(new URLSearchParams(location.search).get("company")).catch(fail);
