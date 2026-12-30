// Draws one problem's path from investigation to a proven fix. Each button asks the session to
// take a step. The session decides whether it may. Nothing here can change a status.
import { explain } from "./lib/core/respond.js";
import { STATUS } from "./lib/workflow.js";
import { duration, h, inUnit, local, money, recordsTable, when } from "./operations-parts.js";

/**
 * @param act takes a step, such as { do: "approve", name, role }, and redraws the page
 * @returns the elements to add to a problem's box
 */
export function drawSteps({ session, company, item, result, problem, act }) {
  const rule = result.rule;
  const step = (fields) => act({ ...fields, rule });
  if (!problem) return [h("div", { class: "actions" }, button("Investigate", () => step({ do: "investigate" }), "primary"))];
  const parts = [h("p", { class: "step" }, "Step: ", h("strong", {}, STATUS[problem.status]))];
  if (result.state === "fails") parts.push(...investigation(company, item, result));

  if (["investigated", "reopened", "awaiting"].includes(problem.status)) {
    const responses = session.responses(rule);
    if (responses.length) parts.push(...compare(company, responses, problem, step));
    else parts.push(h("p", {}, "The records are now too old or unclear to compare responses. Add an up-to-date record first."));
  }
  if (problem.status === "awaiting") parts.push(approval(company, problem, step));
  if (problem.approval) parts.push(approved(company, item, problem, session.zone));
  if (problem.status === "approved") parts.push(assign(company, result, step));
  if (problem.status === "assigned") parts.push(action(session, step));
  if (problem.status === "checking") parts.push(check(session.outcome(rule), step));
  if (problem.approval) parts.push(stop(step));
  parts.push(drawHistory(session, company, problem));
  return parts;
}

function investigation(company, item, result) {
  const { workings, unknown } = explain(company, result);
  return [h("h4", {}, "How this was worked out"),
    h("dl", { class: "workings" }, ...workings.flatMap(([label, value, unit]) => [h("dt", {}, label), h("dd", {}, inUnit(company, item, value, unit))])),
    h("p", {}, `What the records cannot say: ${unknown}`)];
}

const cost = (company, response) => (response.kind === "transfer" ? `${money(company, response.amount)} moved, no new money` : money(company, response.cost));
const RISKS = { high: "High", medium: "Medium", low: "Low" };
const risk = ({ risk: [level, reason] }) => `${RISKS[level]}. ${reason}`;
const withinLimits = ({ withinCash, withinOrderLimit }) => (withinCash && withinOrderLimit ? "Yes" : `No. Over ${[!withinCash && "available cash", !withinOrderLimit && "the limit for one order"].filter(Boolean).join(" and ")}`);

function compare(company, responses, problem, step) {
  const row = (response) => h("tr", { "data-response": response.id },
    h("th", { scope: "row" }, response.label, ...(response.suggested ? [h("span", { class: "suggested" }, "Suggested by the rules")] : [])),
    h("td", {}, cost(company, response)), h("td", {}, duration(response.days)), h("td", {}, response.effect), h("td", {}, risk(response)), h("td", {}, withinLimits(response)),
    h("td", {}, response.withinCash && response.withinOrderLimit
      ? button(problem.proposed?.id === response.id ? "Chosen" : "Choose", () => step({ do: "propose", response: response.id }), "", `Choose: ${response.label}`)
      : "Cannot be approved"));
  return [h("h4", {}, "Compare responses"),
    h("p", { class: "small" }, "Costs and times are estimates from the company's setup. Choosing one does not approve it."),
    h("div", { class: "scroll" }, h("table", { class: "responses" },
      h("thead", {}, h("tr", {}, ...["Response", "Cost", "Time", "Expected result", "Risk", "Within limits", ""].map((name) => h("th", { scope: "col" }, name)))),
      h("tbody", {}, ...responses.map(row))))];
}

const exact = (company, response) => h("dl", {}, ...[["Response", response.label], ["Cost", cost(company, response)], ["Time", duration(response.days)], ["Expected result", response.effect], ["Risk", risk(response)]]
  .flatMap(([label, value]) => [h("dt", {}, label), h("dd", {}, value)]));

function approval(company, problem, step) {
  // The approval carries exactly what is shown here, so it cannot cover anything else.
  const reviewed = problem.proposed;
  const form = h("form", { class: "step-form", "data-step": "approve" }, h("h4", {}, "Approve this exact response"), exact(company, reviewed),
    h("p", { class: "small" }, "Your name and role are self-declared. This page has no sign-in and does not check who you are."),
    field("Your name", "name"), field("Your role", "role"),
    h("div", { class: "actions" }, h("button", { type: "submit", class: "primary" }, "Approve this response")),
    h("details", {}, h("summary", {}, "Reject it instead"), field("Reason", "reason", { maxlength: "200" }, false),
      button("Reject this response", () => step({ do: "reject", ...values(form) }))));
  return onSubmit(form, ({ name, role }) => step({ do: "approve", name, role, proposal: problem.proposals, reviewed }));
}

function approved(company, item, { approval: given, assigned, action: done }, zone) {
  const box = h("div", { class: "approved" }, h("h4", {}, `Approval ${given.number}`),
    h("p", {}, h("strong", {}, given.response.label), `. ${cost(company, given.response)}.`),
    h("p", {}, `Approved by ${given.name}, ${given.role} (self-declared), at ${when(local(given.at, zone))} on the sample's clock. Real time: ${realTime(given.device)}.`),
    h("p", { class: "small" }, "This covers one action. It does not place an order, make a payment or contact anyone."));
  if (given.response.kind === "quote" && item.supplierPage) box.append(h("p", {}, h("a", { href: item.supplierPage }, "Open the supplier quote demo"), ". It asks for its own approval, and uses its own earlier sample figures."));
  if (assigned) box.append(h("p", {}, `Assigned to ${assigned.contact}, ${company.departments.find(({ id }) => id === assigned.department).name}. This page does not notify them.`));
  if (done) box.append(h("p", {}, `Done by ${done.name} at ${when(local(done.at, zone))}: ${done.note}`));
  return box;
}

function assign(company, result, step) {
  const select = h("select", { name: "department" }, ...company.departments.map(({ id, name, contact }) => h("option", { value: id, ...(id === result.department ? { selected: "" } : {}) }, `${contact}, ${name}`)));
  return onSubmit(h("form", { class: "step-form", "data-step": "assign" }, h("h4", {}, "Assign it"), h("label", {}, "Who is responsible", select),
    h("div", { class: "actions" }, h("button", { type: "submit", class: "primary" }, "Assign"))), ({ department }) => step({ do: "assign", department }));
}

function action(session, step) {
  return onSubmit(h("form", { class: "step-form", "data-step": "action" }, h("h4", {}, "Record what was done"),
    h("p", { class: "small" }, "This page did not do anything itself. Record what a person did."),
    field("Done by", "name"), field("What was done", "note", { maxlength: "200" }),
    field("When it was done", "at", { type: "datetime-local", value: local(session.now + 60_000, session.zone) }),
    h("div", { class: "actions" }, h("button", { type: "submit", class: "primary" }, "Record the action"))),
  ({ name, note, at }) => step({ do: "action", name, note, at: `${at}:00${session.zone}` }));
}

function check({ outcome, required, reason }, step) {
  const ready = outcome !== "waiting";
  const run = button("Check the result", () => step({ do: "check" }), "primary");
  run.disabled = !ready;
  return h("div", { class: "proof" }, h("h4", {}, "Prove that it worked"),
    h("p", {}, "Add these records below. Only records added after the action, and dated after it, count as proof."),
    h("ul", {}, ...required.map(({ text, met }) => h("li", { "data-met": met }, `${met ? "Recorded" : "Still needed"}: ${text}.`))),
    h("p", {}, ready ? "There is enough evidence. The rule decides the result." : reason), h("div", { class: "actions" }, run));
}

function stop(step) {
  const form = h("form", { class: "step-form", "data-step": "stop" }, field("Your name", "name"), field("Your role", "role"), field("Reason", "reason", { maxlength: "200" }),
    h("div", { class: "actions" }, h("button", { type: "submit" }, "Stop and reopen")));
  return h("details", {}, h("summary", {}, "Stop this response"), h("p", { class: "small" }, "The problem opens again. Stopping never marks it as resolved."), onSubmit(form, (given) => step({ do: "stop", ...given })));
}

/** Every step, oldest first, with the records behind each result. */
export function drawHistory(session, company, problem) {
  return h("details", { class: "history" }, h("summary", {}, `History: ${problem.history.length} ${problem.history.length === 1 ? "step" : "steps"}`),
    h("ol", {}, ...problem.history.map(({ at, device, what, by, text, doneAt, response, evidence }) => {
      const line = h("li", {}, h("p", {}, h("strong", {}, what), by ? ` by ${by}` : "", `. ${text}${/[.!?]$/.test(text) ? "" : "."}`),
        h("p", { class: "small" }, `${when(local(doneAt ?? at, session.zone))} on the sample's clock. Real time: ${realTime(device)}.`));
      if (response) line.append(h("p", { class: "small" }, `Cost: ${cost(company, response)}. Time: ${duration(response.days)}. Risk: ${risk(response)}`));
      if (evidence?.length) line.append(h("details", {}, h("summary", {}, `Records used: ${evidence.length}`), recordsTable(company, session.records(evidence))));
      return line;
    })));
}

const realTime = (device) => new Date(device).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

function button(text, onClick, className = "", label = "") {
  const node = h("button", { type: "button", ...(className ? { class: className } : {}), ...(label ? { "aria-label": label } : {}) }, text);
  node.addEventListener("click", onClick);
  return node;
}
const field = (label, name, attributes = {}, required = true) => h("label", {}, label, h("input", { type: "text", name, maxlength: "60", autocomplete: "off", ...(required ? { required: "" } : {}), ...attributes }));
const values = (form) => Object.fromEntries(new FormData(form));
function onSubmit(form, run) {
  form.addEventListener("submit", (event) => { event.preventDefault(); run(values(form)); });
  return form;
}
