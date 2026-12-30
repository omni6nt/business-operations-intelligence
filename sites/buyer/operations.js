// The operations page. It draws what the detection engine reports for the chosen company, and
// each problem's path to a proven fix. Everything specific comes from the company's setup file.
import { COMPANIES } from "./config.js";
import { ENTRY_TYPES } from "./lib/core/entries.js";
import { isOpen, STATUS } from "./lib/workflow.js";
import { badge, h, local, money, RECORDS, recordsTable, SETTINGS, STATES, when } from "./operations-parts.js";
import { drawHistory, drawSteps } from "./operations-steps.js";
import { changedElsewhere, erase, isOurs, load, save } from "./operations-store.js";

const $ = (selector) => document.querySelector(selector);
const samples = new Map();
const sessions = new Map();
let current = null;
let opening = 0;
/** What to say beside a problem after a step: { rule, text, kind }. */
let notice = null;

async function open(id) {
  const turn = (opening += 1);
  const listed = COMPANIES.find((company) => company.id === id) ?? COMPANIES[0];
  if (!samples.has(listed.id)) {
    const response = await fetch(new URL(listed.file, import.meta.url));
    if (!response.ok) throw new Error(`${listed.name} could not be loaded.`);
    samples.set(listed.id, await response.json());
  }
  // The visitor may have chosen another company while this one was loading.
  if (turn !== opening) return;
  const loaded = sessions.has(listed.id) ? { session: sessions.get(listed.id), problem: null } : load(listed.id, samples.get(listed.id));
  sessions.set(listed.id, loaded.session);
  current = { id: listed.id, session: loaded.session };
  notice = null;
  $(`#companies input[value="${listed.id}"]`).checked = true;
  // A link to the page keeps the company.
  history.replaceState(null, "", `?company=${listed.id}`);
  fillForm();
  draw();
  if (loaded.problem) say(loaded.problem, "failed");
}

/** Read what another tab saved, so that both show the same steps. */
function reload() {
  sessions.clear();
  if (!current) return;
  current.session = load(current.id, samples.get(current.id)).session;
  sessions.set(current.id, current.session);
  notice = null;
  suggestTime();
  draw();
}
const ELSEWHERE = "This company was changed in another tab, so nothing was done. The page now shows the latest steps. Try again.";
const UNSAVED = "This browser is not saving, so it will be lost when you reload.";

function act(step) {
  const { id, session } = current;
  let done;
  if (changedElsewhere(id)) {
    reload();
    done = { ok: false, problems: [ELSEWHERE] };
  } else done = session.act(step);
  if (!done.ok) notice = { rule: step.rule, text: done.problems.join(" "), kind: "failed" };
  else {
    const { status } = current.session.problems.findLast(({ rule }) => rule === step.rule);
    notice = { rule: step.rule, text: `Step saved. ${STATUS[status]}.${save(id, session) ? "" : ` ${UNSAVED}`}`, kind: "" };
  }
  // A refusal keeps what was typed.
  if (done.ok || done.problems[0] === ELSEWHERE) { draw(); suggestTime(); }
  tell();
}
/** Show the notice beside its problem, and move the reader there. */
function tell() {
  if (!notice) return;
  const box = [...document.querySelectorAll("[data-rule]")].find((node) => node.dataset.rule === notice.rule);
  const place = box?.querySelector(".notice");
  if (!place) return;
  place.textContent = notice.text;
  place.dataset.kind = notice.kind;
  place.focus({ preventScroll: true });
  place.scrollIntoView({ block: "nearest" });
}

function draw() {
  const { session } = current;
  const { company, problems } = session;
  const { results, findings } = session.detect();
  const openOnes = problems.filter(isOpen);
  // A problem stays listed until it is closed, even if its rule no longer says that it fails.
  const listed = [...findings, ...results.filter(({ rule, state }) => state !== "fails" && openOnes.some((problem) => problem.rule === rule))];
  $("#company-name").textContent = company.name;
  $("#company-facts").textContent = `${company.industry}. ${results.length} rules checked as of ${when(local(session.now, session.zone))}. ${session.typed.length ? `${session.typed.length} added by you.` : ""}`;
  $("#summary").textContent = listed.length === 0 ? "No problems found" : listed.length === 1 ? "1 problem found" : `${listed.length} problems found`;
  $("#findings").replaceChildren(...listed.map((result) => drawResult(company, result, { problem: openOnes.find(({ rule }) => rule === result.rule) })));
  const others = results.filter((result) => !listed.includes(result));
  $("#others").hidden = others.length === 0;
  $("#other-results").replaceChildren(...others.map((result) => drawResult(company, result, null)));
  const closed = problems.filter((problem) => !isOpen(problem)).reverse();
  $("#closed").hidden = closed.length === 0;
  $("#closed-problems").replaceChildren(...closed.map((problem) => drawClosed(company, problem)));
}

/** @param open { problem } when it is listed as a problem, whether or not work on it has begun. */
function drawResult(company, result, open) {
  const item = company.items.find(({ id }) => id === result.item);
  const department = company.departments.find(({ id }) => id === result.department);
  const [level, words] = STATES[result.state];
  const box = h("article", { class: "result", "data-rule": result.rule, "data-state": result.state, "data-status": open?.problem?.status ?? "", ...(result.label ? { "data-label": result.label } : {}) });
  box.append(
    h("header", {}, h("h3", {}, item.name), result.state === "fails"
      ? badge(result.label === "confirmed" ? "critical" : "warning", result.label === "confirmed" ? "Confirmed" : "Suspected")
      : badge(level, words)),
    h("p", { class: "reason" }, result.reason));
  if (result.why) box.append(h("p", {}, `Why ${result.label}: ${result.why}`));
  if (result.private) {
    const { spent, limit, over } = result.private;
    box.append(h("p", { class: "amounts" }, `${money(company, spent)} spent of ${money(company, limit)}. ${over > 0 ? `${money(company, over)} over.` : `${money(company, -over)} left.`}`));
  }
  box.append(h("p", { class: "small" }, `Department: ${department.name}. Contact: ${department.contact}.`));
  if (open && !open.problem && item.supplierPage) {
    box.append(h("p", {}, h("a", { href: item.supplierPage }, "Try the supplier quote demo"), ". It uses its own earlier sample figures, not the records on this page."));
  }
  const details = h("details", { class: "evidence" }, h("summary", {}, `Evidence: ${result.evidence.length} ${result.evidence.length === 1 ? "record" : "records"}`));
  if (result.evidence.length) details.append(recordsTable(company, result.evidence));
  details.append(h("h4", {}, "Rule settings"), h("dl", {}, ...Object.entries(result.settings).flatMap(([name, value]) => [h("dt", {}, SETTINGS[name] ?? name), h("dd", {}, String(value))])));
  box.append(details);
  if (open) {
    box.append(h("p", { class: "notice", role: "status", tabindex: "-1" }),
      ...drawSteps({ session: current.session, company, item, result, problem: open.problem, act }));
  } else box.append(h("p", { class: "notice", role: "status", tabindex: "-1" }));
  return box;
}

function drawClosed(company, problem) {
  const rule = company.rules.find(({ id }) => id === problem.rule);
  const item = company.items.find(({ id }) => id === rule.item);
  return h("article", { class: "result", "data-closed": problem.rule, "data-status": problem.status },
    h("header", {}, h("h3", {}, item.name), badge(problem.status === "resolved" ? "good" : "unknown", STATUS[problem.status])),
    h("p", {}, problem.history.at(-1).text), drawHistory(current.session, company, problem));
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
  $("#at").value = local(current.session.now + 60_000, current.session.zone);
}

function submit(event) {
  event.preventDefault();
  if (changedElsewhere(current.id)) {
    reload();
    return say(ELSEWHERE, "failed");
  }
  const { session } = current;
  const spec = ENTRY_TYPES[chosenItem().kind][$("#type").value];
  const before = stateOfRules();
  const added = session.add({
    item: $("#item").value, type: $("#type").value, at: `${$("#at").value}:00${session.zone}`,
    value: spec.value ? ($("#value").value === "" ? undefined : Number($("#value").value)) : undefined,
    note: spec.note ? $("#note").value.trim() : undefined, fromItem: spec.fromItem ? $("#fromItem").value : undefined,
  });
  if (!added.ok) return say(added.problems.join(" "), "failed");
  const saved = save(current.id, session);
  notice = null;
  draw();
  $("#value").value = "";
  $("#note").value = "";
  suggestTime();
  const { items } = session.company;
  const changes = session.detect().results.filter(({ rule, state }) => before.get(rule) !== state)
    .map(({ item, state }) => `${items.find(({ id }) => id === item).name} is now "${STATES[state][1]}".`);
  return say(`Record added and every rule checked again. ${changes.join(" ") || "No result changed."}${saved ? "" : ` ${UNSAVED}`}`, saved ? "added" : "failed");
}
const stateOfRules = () => new Map(current.session.detect().results.map(({ rule, state }) => [rule, state]));

function say(text, kind = "") {
  $("#message").textContent = text;
  $("#message").dataset.kind = kind;
}

$("#companies").append(...COMPANIES.map(({ id, industry }) => h("label", {}, h("input", { type: "radio", name: "company", value: id }), industry)));
const fail = (error) => { $("#company-name").textContent = "This page could not load the company"; $("#company-facts").textContent = error.message; };
$("#companies").addEventListener("change", (event) => open(event.target.value).catch(fail));
$("#item").addEventListener("change", fillTypes);
$("#type").addEventListener("change", fillFields);
$("#add-record").addEventListener("submit", submit);
$("#reset").addEventListener("click", () => {
  const erased = erase(COMPANIES.map(({ id }) => id));
  for (const session of sessions.values()) session.reset();
  notice = null;
  draw();
  suggestTime();
  if (erased) say("Your records and history were erased for every sample company.", "added");
  else say("This browser did not let the page erase its saved data. Clear this site's data in the browser's settings.", "failed");
});
addEventListener("storage", ({ key }) => { if (isOurs(key)) reload(); });
await open(new URLSearchParams(location.search).get("company")).catch(fail);
