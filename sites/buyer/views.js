// The record book, the history and the company's own rules.
import { act, app, currentSample, eraseAll, go, toast, useOwnCompany } from "./app.js";
import { RULE_TYPES } from "./lib/core/company.js";
import { SUPPLIERS } from "./config.js";
import { openOwnShop } from "./own-shop.js";
import { ENTRY_TYPES } from "./lib/core/entries.js";
import { isOpen, STATUS } from "./lib/workflow.js";
import { button, duration, field, h, money, realTime, RECORDS, recordsTable, SETTINGS, valuesOf, when } from "./parts.js";

const heading = (title, ...more) => h("header", {}, h("h1", {}, title), ...more);

// Records

let shown = "";
export function drawRecords(place) {
  const { session } = app;
  const { company } = session;
  const all = session.records(null);
  const filter = h("select", { "aria-label": "Show records about", onchange: (event) => { shown = event.target.value; drawRecords(place); } }, h("option", { value: "" }, "Everything"), company.items.map(({ id, name }) => h("option", { value: id, selected: id === shown }, name)));
  place.replaceChildren(heading("Records", filter), h("div", { class: "columns" },
    h("div", { class: "book", tabindex: "0", role: "region", "aria-label": "Record book" }, recordsTable(company, all.filter(({ item }) => !shown || item === shown), { item: true })),
    h("aside", {}, h("h2", {}, "Add a record"), h("p", {}, "Every rule is checked again the moment you add one."), recordForm({ only: null, done: () => drawRecords(place) }), h("p", { class: "small", id: "storage-notice" }, session.live ? "Kept in this browser only. Anyone using this browser can see it and change it." : "Kept in this browser only. Not shared, not checked against who you are, and anyone using this browser can change it. This is a sample, so do not enter real company data here."))));
}

/** The form for one dated record. It offers only what each item can have. */
export function recordForm({ only, done }) {
  const { session } = app;
  const { company } = session;
  const items = only ? company.items.filter(({ id }) => id === only) : company.items;
  const item = h("select", { name: "item", id: "item", onchange: () => types() }, items.map(({ id, name }) => h("option", { value: id }, name)));
  const type = h("select", { name: "type", id: "type", onchange: () => fields() });
  const value = h("input", { name: "value", id: "value", type: "number", step: "any" });
  const valueLabel = h("span", {});
  const fromItem = h("select", { name: "fromItem", id: "fromItem" });
  const note = h("input", { name: "note", id: "note", type: "text", maxlength: "200", autocomplete: "off" });
  const at = h("input", { name: "at", id: "at", type: "datetime-local", required: true, value: session.stamp(session.now + 60_000).slice(0, 16) });
  const rows = { value: h("label", {}, valueLabel, value), fromItem: h("label", {}, h("span", {}, "Taken from"), fromItem), note: h("label", {}, h("span", {}, "Note"), note) };
  const chosen = () => company.items.find(({ id }) => id === item.value);
  const spec = () => ENTRY_TYPES[chosen().kind][type.value];
  function types() { type.replaceChildren(...Object.keys(ENTRY_TYPES[chosen().kind]).map((kind) => h("option", { value: kind }, RECORDS[kind][0]))); fields(); }
  function fields() {
    valueLabel.textContent = `${RECORDS[type.value][1]} (${chosen().kind === "budget" ? company.currency : chosen().unit})`;
    fromItem.replaceChildren(...company.items.filter(({ kind, id }) => kind === "budget" && id !== item.value).map(({ id, name }) => h("option", { value: id }, name)));
    for (const [name, row] of Object.entries(rows)) { row.hidden = !spec()[name]; row.querySelector("input, select").required = Boolean(spec()[name]); }
  }
  types();
  return h("form", { class: "record-form", id: "add-record", onsubmit: (event) => {
    event.preventDefault();
    const wanted = spec();
    const answer = act({ do: "record", item: item.value, type: type.value, at: `${at.value}:00${session.zone}`, value: wanted.value ? (value.value === "" ? undefined : Number(value.value)) : undefined, note: wanted.note ? note.value.trim() : undefined, fromItem: wanted.fromItem ? fromItem.value : undefined }, { quiet: true });
    if (!answer.ok) return;
    toast("Record added. Every rule was checked again.");
    done();
  } }, h("label", {}, h("span", {}, "About"), item), h("label", {}, h("span", {}, "Record"), type), rows.value, rows.fromItem, rows.note, h("label", {}, h("span", {}, "Date and time"), at), h("button", { type: "submit", class: "primary" }, "Add record"));
}

// History

export function drawHistory(place) {
  const { session } = app;
  const { company, problems } = session;
  const nameOf = (rule) => company.items.find(({ id }) => id === company.rules.find((entry) => entry.id === rule).item).name;
  place.replaceChildren(heading("History", problems.length ? button("Download the record", () => download(`countersign-${app.id}-history.json`, { company: company.name, demonstration: !session.live, exportedAt: new Date().toISOString(), problems, records: session.typed })) : null),
    problems.length === 0 ? h("div", { class: "empty" }, h("p", { class: "lead" }, "Nothing has happened yet."), h("p", {}, "Every look, choice, countersignature, action and check is written down here, including the fixes that did not work."), h("a", { class: "button primary", href: "#floor" }, "Go to the floor"))
      : h("div", { class: "timeline" }, [...problems].reverse().map((problem) => h("article", { "data-status": problem.status, "data-closed": isOpen(problem) ? null : problem.rule },
        h("h2", {}, h("a", { href: `#problem/${problem.rule}` }, nameOf(problem.rule)), h("span", { class: "tone" }, STATUS[problem.status])),
        h("ol", {}, problem.history.map(({ at, device, what, by, text, doneAt, response, evidence }) => h("li", { "data-what": what },
          h("p", {}, h("strong", {}, what), by ? ` by ${by}` : "", ". ", `${text}${/[.!?]$/.test(text) ? "" : "."}`),
          response && h("p", { class: "small" }, `${money(company, response.cost)}, ${duration(response.days).toLowerCase()}, ${response.risk[0]} risk`),
          h("p", { class: "small" }, session.live ? `${when(session.stamp(doneAt ?? at))}.` : `${when(session.stamp(doneAt ?? at))} on the sample's clock. Really ${realTime(device)}.`),
          evidence?.length ? h("details", {}, h("summary", {}, `${evidence.length} records`), recordsTable(company, session.records(evidence))) : null)))))));
}

// Rules

export function drawRules(place) {
  const { session } = app;
  const { company } = session;
  const { results } = session.detect();
  const number = ({ label, unit, value, range = {}, step }) => h("label", { class: "setting" }, h("span", {}, label), h("input", { type: "number", step: "any", value, min: range.min ?? 0, max: range.max, onchange: (event) => {
    const answer = act({ ...step, value: event.target.value === "" ? null : Number(event.target.value) }, { quiet: true });
    if (answer.ok) { toast("Changed. Every rule was checked again."); drawRules(place); } else event.target.value = value;
  } }), h("small", {}, unit));
  place.replaceChildren(heading("Rules", h("p", {}, "The company sets the limits. The same engine runs every business, and nothing about this one is written into the code.")), h("div", { class: "columns" },
    h("div", { class: "cards" }, company.rules.map((rule) => {
      const item = company.items.find(({ id }) => id === rule.item);
      const { settings } = RULE_TYPES[rule.type];
      const result = results.find((entry) => entry.rule === rule.id);
      return h("article", { "data-rule": rule.id, "data-state": result?.state }, h("h2", {}, item.name), h("p", { class: "small" }, { fails: "Fails now", passes: "Passes now", watching: "Watching", not_enough_data: "Not enough data" }[result?.state] ?? "Off"),
        Object.entries(settings).map(([name, range]) => number({ label: SETTINGS[name][0], unit: SETTINGS[name][1] || item.unit, value: rule[name], range, step: { do: "setting", rule: rule.id, setting: name } })));
    })),
    h("aside", {}, h("h2", {}, "Spending limits"), number({ label: "Cash you can use", unit: company.currency, value: company.limits.cash, step: { do: "limit", limit: "cash" } }), number({ label: "Most for one order", unit: company.currency, value: company.limits.singleOrder, step: { do: "limit", limit: "singleOrder" } }),
      session.committed > 0 && h("p", { class: "small" }, `${money(company, session.committed)} is already spent on, or promised to, approved fixes.`),
      h("h2", {}, "Use it for your own shop"), h("p", {}, "Paste your stock list from a spreadsheet, or connect a Google Sheet to follow."), h("div", { class: "actions" }, button("Check my own stock", openOwnShop)),
      h("h2", {}, "Or set up everything"), h("p", {}, "A company is one file: departments, things to watch, rules, records and a floor plan. Download this one, edit it, and load it back. It stays in this browser."),
      h("div", { class: "actions" }, button("Download this company", () => download(`${app.id}.json`, currentSample())),
        h("label", { class: "button" }, "Load a company file", h("input", { type: "file", id: "own-file", accept: ".json,application/json", class: "visually-hidden", onchange: async (event) => {
          const [file] = event.target.files;
          if (!file) return;
          try {
            if (file.size > 500_000) throw new Error("The file is too large.");
            await useOwnCompany(JSON.parse(await file.text()));
            toast("Your company is open. Every rule has been checked.");
          } catch (error) { toast(error instanceof SyntaxError ? "That file is not readable JSON." : error.message, "failed"); }
          event.target.value = "";
        } }))),
      h("h2", {}, "Use it from another website"), h("p", {}, "Any agentic website can send its own records to this engine and get the findings back, with no AI and no key. ", h("a", { href: `${SUPPLIERS[0].link}#warehouse`, target: "_blank", rel: "noopener" }, `See ${SUPPLIERS[0].name} do it`), "."),
      h("h2", {}, "Start again"), button("Erase everything I did", eraseAll, { id: "reset" }))));
}

function download(name, value) {
  const link = h("a", { href: URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" })), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
