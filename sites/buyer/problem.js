// One problem, one step at a time: look, choose, countersign, do, prove. Each button asks the
// session for a step, and the session decides whether it may be taken.
import { act, app, go, itemOf, problemOf, refresh, toast, ui } from "./app.js";
import { chart } from "./charts.js";
import { SITE_PAYS_FOR_AI } from "./config.js";
import { explain, waysFor } from "./lib/core/respond.js";
import { openAddSupplier, removeSupplier } from "./add-supplier.js";
import { linkedOn, SLOTS, suppliersFor } from "./linked.js";
import { oddPrice } from "./lib/core/quote.js";
import { askPrice, sendOrder, whatsApp } from "./messages.js";
import { askForNote, askForQuotes, requestsFor, supplierOf } from "./supplier.js";
import { brief, button, duration, field, h, inUnit, money, recordsTable, toneOf, TONES, validFor, valuesOf, when } from "./parts.js";
import { recordForm } from "./views.js";

const STEPS = ["Look", "Choose", "Countersign", "Do it", "Prove it"];
/** The step a problem is waiting at. */
export const stepFor = (problem) => ({ investigated: 1, reopened: 1, awaiting: 2, approved: 3, assigned: 3, checking: 4, resolved: 4, cleared: 4 }[problem?.status] ?? 0);

export function drawProblem(place, rule) {
  const { session } = app;
  const { company } = session;
  const result = session.detect().results.find((entry) => entry.rule === rule);
  const item = itemOf(rule);
  const problem = problemOf(rule);
  const due = stepFor(problem);
  const step = Math.min(ui.step ?? due, due);
  const tone = toneOf(result, problem);
  const about = { session, company, rule, result, item, problem };
  const same = place.dataset.rule === rule && place.dataset.step === String(step);
  Object.assign(place.dataset, { rule, step, tone, status: problem?.status ?? "", state: result.state });
  const view = [look, choose, countersign, doIt, prove][step](about);
  place.replaceChildren(
    h("header", {}, h("a", { href: "#floor", class: "back" }, "Back to the floor"),
      h("h1", { tabindex: "-1" }, item.name),
      h("p", { class: "tone" }, tone === "trouble" && problem?.status === "reopened" ? "Reopened" : tone === "trouble" && result.label === "suspected" ? "Suspected" : TONES[tone])),
    h("ol", { class: "steps" }, STEPS.map((name, index) => h("li", { "data-done": index < due || problem?.status === "resolved" }, h("button", { type: "button", disabled: index > due, "aria-current": index === step ? "step" : null, onclick: () => { ui.step = index; refresh(); } }, h("span", { "aria-hidden": "true" }, index < due || problem?.status === "resolved" ? "✓" : String(index + 1)), name)))),
    h("div", { class: "pane" }, view));
  if (!same) place.querySelector("h1").focus({ preventScroll: true });
}

function look({ session, company, result, item, problem, rule }) {
  const facts = result.facts ? explain(company, result) : null;
  const department = company.departments.find(({ id }) => id === result.department);
  return [
    h("p", { class: "lead big" }, `${brief(company, item, result)}.`),
    chart({ company, item, result }),
    h("details", { class: "evidence" }, h("summary", {}, "How do we know?"), h("p", {}, result.reason),
    facts && h("dl", { class: "facts" }, facts.workings.map(([label, value, unit]) => h("div", {}, h("dt", {}, label), h("dd", {}, inUnit(company, item, value, unit))))),
    result.why && h("p", {}, h("strong", {}, result.label === "confirmed" ? "Why this is confirmed. " : "Why this is only suspected. "), result.why),
    facts && h("p", {}, h("strong", {}, "What the records can't tell you. "), facts.unknown),
    h("h3", {}, `The ${result.evidence.length} records behind this`), recordsTable(company, result.evidence), h("p", { class: "small" }, `Checked for ${department.name}. Contact: ${department.contact}.`)),
    result.state === "fails" && !problem
      ? h("div", { class: "actions" }, button("See the fixes", () => act({ do: "investigate", rule }), { class: "primary" }))
      : problem && stepFor(problem) > 0 ? h("div", { class: "actions" }, button("Back to where you were", () => { ui.step = null; refresh(); })) : null,
  ];
}

const costText = (company, response) => (response.kind === "transfer" ? `${money(company, response.amount)} moved` : money(company, response.cost));
const fitsLimits = ({ withinCash, withinOrderLimit }) => withinCash && withinOrderLimit;
const limitText = ({ withinCash, withinOrderLimit }) => (withinCash && withinOrderLimit ? "Within your limits" : `Over ${[!withinCash && "the cash you have free", !withinOrderLimit && "your limit for one order"].filter(Boolean).join(" and ")}`);

function choose({ session, company, rule, result, item, problem }) {
  // The suggested one first. The rest keep the company's own order.
  const responses = session.responses(rule).sort((a, b) => Number(b.suggested) - Number(a.suggested));
  if (!responses.length) return [h("p", { class: "lead" }, "The records are now too old or unclear to compare fixes."), h("p", {}, result.reason), h("div", { class: "actions" }, button("Add a record", () => go("records"), { class: "primary" }))];
  const failed = problem.status === "reopened" && problem.history.at(-1);
  const picked = responses.find(({ id }) => id === ui.picked) ?? responses.find(({ id }) => id === problem.proposed?.id) ?? responses.find(({ suggested }) => suggested) ?? responses.find(fitsLimits) ?? responses[0];
  const sellers = suppliersFor(rule).map(({ supplier }) => supplier);
  // A supplier with no website of this kind is asked by a person, and the answer is written down.
  const byHand = !item.supplier && picked.kind === "order";
  const canAdd = byHand && session.live;
  const asks = sellers.length ? requestsFor({ company, rule, item, response: picked }) : [];
  // Every supplier's offer for the same quantity and delivery.
  const optionOf = ({ option, id }) => option ?? id;
  const offers = sellers.length ? responses.filter((response) => response.quoteId && !problem.quotes[response.id]?.told && optionOf(response) === optionOf(picked)).sort((a, b) => a.cost - b.cost) : [];
  const quote = picked.quoteId && problem.quotes[picked.id];
  // One fix to look at. The others wait behind a click.
  const [best, ...rest] = responses;
  const row = (response) => h("label", { class: "option", "data-response": response.id, "data-risk": response.risk[0], "data-fits": fitsLimits(response) },
    h("input", { type: "radio", name: "response", value: response.id, checked: response === picked, onchange: () => { ui.picked = response.id; refresh(); document.querySelector(`[data-response="${response.id}"] input`)?.focus(); } }),
    h("span", { class: "what" }, h("strong", {}, response.label), response.suggested && h("em", {}, "Suggested"), h("span", {}, response.effect)),
    h("span", { class: "cost" }, costText(company, response), h("small", {}, response.quoteId ? "Supplier's price" : response.kind === "order" ? "Estimate" : "")),
    h("span", { class: "time" }, duration(response.days)),
    h("span", { class: "risk" }, h("b", {}, `${response.risk[0][0].toUpperCase()}${response.risk[0].slice(1)} risk`), response !== best && h("small", {}, response.risk[1])),
    !fitsLimits(response) && h("span", { class: "over" }, limitText(response)));
  const linked = linkedOn(item);
  const roomForMore = canAdd && linked.length < SLOTS.length;
  const addButton = () => button("Add a supplier's website", () => openAddSupplier({ item, company }), { id: "add-supplier", class: linked.length ? "" : "primary" });
  // Before there is a price, asking for one is the next thing to do. After that, signing is.
  const priced = Boolean(picked.quoteId);
  const ahead = asks.length > 0 || roomForMore;
  const take = button("Take this to countersign", () => { ui.picked = null; act({ do: "propose", rule, response: picked.id }); }, { class: priced || !ahead ? "primary" : "quiet", disabled: !fitsLimits(picked) });
  const words = asks.length > 1 ? (offers.length ? "Ask for new prices" : "Ask both suppliers for their prices") : offers.length ? "Ask for a new price" : asks.length ? `Ask ${asks[0].supplier.name} for its price` : "";
  const ask = asks.length > 0 && button(words, (event) => getQuotes({ item, asks, rule, response: picked, trigger: event.currentTarget }), { id: "get-quote", class: priced ? "" : "primary" });
  const agents = asks.length > 0 && !offers.length && SITE_PAYS_FOR_AI && button("Let the AI agents ask", () => document.dispatchEvent(new CustomEvent("ask-agents", { detail: `Get ${asks.length > 1 ? "both suppliers' prices" : "the supplier's price"} for the best fix for ${item.name}` })), { id: "agents-ask" });
  return [
    failed && h("p", { class: "warning" }, `${failed.what}. ${failed.text}`),
    quote?.told && h("div", { class: "quoted" }, h("h3", {}, `What ${quote.supplier} told you`), h("p", {}, `${money(company, quote.total)} for ${quote.quantity} ${item.unit}, in ${duration(quote.leadTimeDays)}. This price is ${validFor(quote.validUntil)}.`), h("p", { class: "small" }, "Somebody typed this in, and nothing was ordered.")),
    ui.refused.length > 0 && h("div", { class: "refused", role: "status" }, h("h3", {}, "Refused"), ui.refused.map(({ supplier, why }) => h("p", {}, h("strong", {}, `${supplier}. `), why)), h("p", { class: "small" }, "Checked by code, not by an AI.")),
    offers.length > 0 && exchange({ company, item, offers, quotes: problem.quotes }),
    !offers.length && chart({ company, item, result, response: picked }),
    h("div", { class: "options", role: "radiogroup", "aria-label": "Fixes" }, [row(best), rest.length > 0 && h("details", { open: rest.includes(picked) }, h("summary", {}, `${rest.length} other ${rest.length === 1 ? "choice" : "choices"}`), rest.map(row))].flat()),
    h("div", { class: "actions" }, priced ? [take, ask] : [ask, agents, !linked.length && roomForMore && addButton(), take]),
    byHand && h("details", { class: "others" }, h("summary", {}, linked.length ? "Your suppliers" : "No website? Ask by message"),
      linked.length > 0 && h("ul", { class: "linked" }, linked.map(({ id, name, network, sku }) => h("li", {}, h("span", {}, h("strong", {}, name), ` ${new URL(network).host}, product ${sku}`), button("Remove", () => removeSupplier(item, id), { class: "quiet", "aria-label": `Remove ${name}` })))),
      h("div", { class: "actions" }, linked.length > 0 && roomForMore && addButton(), whatsApp("Ask your supplier on WhatsApp", askPrice(item, picked), { phone: item.phone })),
      priceForm({ rule, item, response: picked, quote, company })),
  ];
}

let told = "";
const priceForm = ({ rule, item, response, quote, company }) => h("details", { class: "told" }, h("summary", {}, quote ? "They changed the price" : "They answered? Write down their price"), h("form", { "data-step": "price", onsubmit: (event) => {
  event.preventDefault();
  const { supplier, total, days } = valuesOf(event.target);
  told = supplier;
  ui.picked = response.id;
  if (act({ do: "price", rule, response: response.id, supplier, total: Number(total), days: Number(days) }).ok) toast("Written down. The fixes now use this price.");
} }, h("div", { class: "pair" }, field("Supplier", "supplier", { value: told }), field(`Price for all ${response.quantity} ${item.unit} (${company.currency})`, "total", { type: "number", min: "0.01", step: "any" }), field("Days until it arrives", "days", { type: "number", min: "0.1", max: "365", step: "any" })), h("button", { type: "submit" }, "Use this price")));

/** What the websites said to each other, and what each offer would mean here. */
const exchange = ({ company, item, offers, quotes }) => {
  const shown = offers.map((response) => ({ response, quote: quotes[response.id], supplier: supplierOf(item, response.supplierId) }));
  const [{ response: cheapest }, ...others] = shown;
  const odd = ({ quote, response }) => oddPrice(quote.total / quote.quantity, item.deliveries.find(({ id }) => id === response.delivery)?.unitCost ?? quote.unitPrice);
  const good = (response) => response.shouldWork && fitsLimits(response);
  return h("div", { class: "quoted" }, h("h3", {}, `${shown.length > 1 ? "Three" : "Two"} websites just talked`),
    h("div", { class: "offers" }, shown.map(({ response, quote, supplier }) => h("div", { "data-works": good(response), "data-offer": response.id },
      h("span", {}, supplier.name), h("strong", {}, money(company, quote.total)), h("b", {}, `Comes in ${duration(quote.leadTimeDays)}`),
      h("span", { class: "verdict" }, !fitsLimits(response) ? limitText(response) : good(response) ? "In time." : response.risk[1]), odd({ quote, response }) && h("strong", { class: "odd" }, `Much ${odd({ quote, response }) === "low" ? "cheaper" : "dearer"} than you usually pay. Check before you agree.`), h("small", { title: `${quote.sku}. Quote ${quote.quoteId}, ${validFor(quote.validUntil)}.` }, quote.synthetic && "A made-up price. ", h("a", { href: supplier.link, target: "_blank", rel: "noopener" }, "Visit its website"))))),
    !good(cheapest) && others.some(({ response }) => good(response)) && h("p", {}, h("strong", {}, `The cheapest offer is not suggested. ${fitsLimits(cheapest) ? cheapest.risk[1] : limitText(cheapest)}`)),
    h("p", { class: "small" }, "Nothing was ordered."));
};

async function getQuotes({ item, asks, rule, response, trigger }) {
  const words = trigger.textContent;
  try {
    const answers = await askForQuotes({ item, asks, onApproved: () => { trigger.disabled = true; trigger.textContent = asks.length > 1 ? "Asking their websites…" : "Asking their website…"; } });
    if (!answers) return toast("You cancelled. Nobody was contacted.");
    const problems = [];
    const came = [];
    ui.refused = [];
    for (const { supplier, from, quote, problem, refused } of answers) {
      const taken = quote ? act({ do: "quote", rule, response: response.option ?? response.id, supplier, from, quote }, { quiet: true }) : { ok: false, problems: [problem] };
      if (!taken.ok && (quote || refused)) ui.refused.push({ supplier, why: taken.problems.join(" ") });
      if (taken.ok) came.push(supplier); else problems.push(`${asks.length > 1 ? `${supplier}: ` : ""}${taken.problems.join(" ")}`);
    }
    if (came.length) {
      // The rules may now suggest another fix. If they suggest none, show the offer that just came.
      const now = app.session.responses(rule);
      ui.picked = (now.find(({ suggested }) => suggested) ?? now.findLast(({ quoteId }) => quoteId))?.id ?? response.id;
    }
    if (came.length || ui.refused.length) refresh();
    if (problems.length) toast(`${problems.join(" ")} Nothing was ordered.`, "failed");
    else toast(`${came.join(" and ")} answered. The fixes now use ${came.length > 1 ? "their prices" : "its price"}.`);
  } catch (error) {
    toast(`${error.message} Nothing was ordered.`, "failed");
  }
  trigger.disabled = false;
  trigger.textContent = words;
  return undefined;
}

let person = { name: "", role: "Owner" };
const exact = (company, response) => h("dl", {}, [["Cost", costText(company, response)], ["Time", duration(response.days)], ["Expect", response.effect], ["Risk", `${response.risk[0][0].toUpperCase()}${response.risk[0].slice(1)}. ${response.risk[1]}`], ...(fitsLimits(response) ? [] : [["Limits", limitText(response)]])].flatMap(([label, value]) => [h("dt", {}, label), h("dd", {}, value)]));

function countersign({ company, rule, problem }) {
  // The approval carries exactly what is on this slip, so it cannot cover anything else.
  const reviewed = problem.proposed;
  const sendBack = h("form", { "data-step": "reject", onsubmit: (event) => { event.preventDefault(); const { reason } = valuesOf(event.target); const given = valuesOf(form); act({ do: "reject", rule, name: given.name || "Not given", role: given.role || "Not given", reason }); } },
    field("Why are you sending it back?", "reason", { maxlength: "200" }), h("button", { type: "submit" }, "Send it back"));
  const form = h("form", { "data-step": "approve", onsubmit: async (event) => {
    event.preventDefault();
    const given = valuesOf(form);
    const answer = act({ do: "approve", rule, ...given, proposal: problem.proposals, reviewed }, { quiet: true });
    if (!answer.ok) return;
    person = given;
    slip.append(stamp("Countersigned", `${given.name}, ${given.role}`));
    for (const control of form.elements) control.disabled = true;
    setTimeout(() => { ui.step = null; refresh(); }, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1100);
  } }, h("div", { class: "pair" }, field("Your name", "name", { value: person.name }), field("Your role", "role", { value: person.role })),
  h("button", { type: "submit", class: "primary" }, "Countersign this fix"));
  const slip = h("div", { class: "slip" }, h("h2", {}, reviewed.label), exact(company, reviewed), form);
  return [slip,
    h("p", { class: "small" }, "This approves one fix, once. Your name is not verified."),
    h("details", { class: "send-back" }, h("summary", {}, "Not this one"), sendBack)];
}
const stamp = (words, by) => h("p", { class: "stamp", role: "status" }, h("strong", {}, words), h("span", {}, by));

function doIt({ session, company, rule, item, result, problem }) {
  const { approval, assigned } = problem;
  const order = approval.response.supplierId && session.live ? h("p", {}, "Countersign places no orders. Order it yourself from ", h("a", { href: supplierOf(item, approval.response.supplierId)?.link, target: "_blank", rel: "noopener" }, supplierOf(item, approval.response.supplierId)?.name ?? "the supplier"), ", and say this quote: ", h("strong", {}, approval.response.quoteId), ".") : approval.response.kind === "order" && !item.supplier && h("div", { class: "send" }, whatsApp("Send this order on WhatsApp", sendOrder({ company, item, approval, quote: problem.quotes[approval.response.id] }), { phone: item.phone }), h("p", { class: "small" }, "WhatsApp opens with the order written out. Nothing goes until you press send there."));
  // A real business writes things down as they happen. A sample has its own day.
  const done = session.live ? Math.max(Date.now(), approval.at + 60_000) : session.now + 15 * 60_000;
  const signed = h("div", { class: "slip signed" }, h("p", { class: "small" }, `Approval ${approval.number}`), h("h2", {}, approval.response.label), h("p", {}, `${costText(company, approval.response)}. Countersigned by ${approval.name}, ${approval.role}, on ${when(session.stamp(approval.at))}, ${session.live ? "by this device's clock" : "by the sample's clock"}.`), stamp("Countersigned", `${approval.name}, ${approval.role}`));
  if (!assigned) {
    return [signed, order, h("form", { "data-step": "assign", onsubmit: (event) => { event.preventDefault(); act({ do: "assign", rule, department: valuesOf(event.target).department }); } },
      h("h2", {}, "Who will do it?"),
      h("div", { class: "people" }, company.departments.map(({ id, name, contact }) => h("label", {}, h("input", { type: "radio", name: "department", value: id, checked: id === result.department }), h("strong", {}, contact), h("span", {}, name)))),
      h("button", { type: "submit", class: "primary" }, "Give it to them"), h("p", { class: "small" }, "Tell them yourself. No message is sent.")), stop({ rule })];
  }
  return [order, h("form", { "data-step": "action", onsubmit: (event) => { event.preventDefault(); const { name, note, at } = valuesOf(event.target); act({ do: "action", rule, name, note, at: `${at}:00${session.zone}` }); } },
    h("h2", {}, "What was done?"),
    h("div", { class: "pair" }, field("Done by", "name", { value: assigned.contact }), field("When", "at", { type: "datetime-local", value: session.stamp(done).slice(0, 16) })),
    field("What they did", "note", { maxlength: "200", value: `${approval.response.label}, as approved` }),
    h("button", { type: "submit", class: "primary" }, "Write it down")), stop({ rule })];
}

function prove({ session, company, rule, item, problem, result }) {
  if (problem.status === "resolved") {
    const proof = problem.history.at(-1);
    return [h("div", { class: "slip proven" }, h("p", { class: "small" }, "Closed with proof"), h("h2", {}, problem.approval.response.label), h("p", {}, proof.text), stamp("Proven", "by new records")),
      problem.claim && sides({ item, claim: problem.claim, missing: 0 }),
      chart({ company, item, result }),
      h("details", { class: "evidence", open: true }, h("summary", {}, `The ${proof.evidence.length} records that prove it`), recordsTable(company, session.records(proof.evidence))),
      h("div", { class: "actions" }, h("a", { class: "button primary", href: "#floor" }, "Back to the floor"), h("a", { class: "button", href: "#history" }, "See the full history"))];
  }
  if (problem.status === "cleared") return [h("p", { class: "lead" }, problem.history.at(-1).text), h("div", { class: "actions" }, h("a", { class: "button primary", href: "#floor" }, "Back to the floor"))];
  const { outcome, required, reason, missing } = session.outcome(rule);
  const { response } = problem.approval;
  const { claim } = problem;
  const supplier = response.quoteId ? supplierOf(item, response.supplierId) : null;
  const byHand = problem.quotes[response.id]?.told ? problem.quotes[response.id] : null;
  const real = session.live && response.kind === "order";
  const ways = waysFor(company, rule, response);
  // Once the delivery and the count are in, only the two sides are left to compare.
  const recorded = required[0].met && required[1]?.met;
  const ready = outcome !== "waiting";
  const next = (works) => { const made = act({ do: "simulate", rule, works }, { quiet: true }); if (made.ok) { refresh(); toast(`${made.count} simulated records were added.`); } };
  return [
    h("p", { class: "lead" }, ready ? "The new records are in. The rule decides, not a person and not an AI." : missing ? "The two sides do not agree, so this stays open." : recorded && (supplier || byHand) && !claim ? "Your side is recorded. What does the supplier say?" : "Someone says it is done. That is not proof yet."),
    claim && recorded && sides({ item, claim, missing }),
    !(claim && recorded) && h("details", {}, h("summary", {}, "What counts as proof?"), h("ul", { class: "needed" }, required.map(({ text, met }) => h("li", { "data-met": met }, text))), !ready && !missing && h("p", {}, reason)),
    ready ? h("div", { class: "actions" }, button("Check the result", () => check(rule), { class: "primary" }))
      : recorded && supplier && !claim ? h("div", { class: "actions" }, button(`Ask ${supplier.name} what it delivered`, (event) => getNote({ item, response, rule, trigger: event.currentTarget }), { class: "primary", id: "get-note" }))
      : recorded && byHand && !claim ? paperForm({ rule, item, response, supplier: byHand.supplier })
      : real ? arrival({ session, rule, item, problem, missing })
      : missing ? [h("div", { class: "simulate" }, h("h2", {}, "See what happens next"), h("p", {}, "Call the supplier. In this sample, you can let them arrive."), h("div", { class: "actions" }, button("The missing ones arrive", () => next("rest"), { class: "primary" }))), h("details", {}, h("summary", {}, "Or add the records yourself"), recordForm({ only: item.id, done: refresh }))]
      : [h("div", { class: "simulate" }, h("h2", {}, "See what happens next"), h("p", {}, "This is a sample shop, so jump to the delivery. Its records are made up."), h("div", { class: "actions" }, button("It goes to plan", () => next(true), { class: "primary" }), ways.includes("short") && button("A few are missing", () => next("short")), button("Something goes wrong", () => next(false)))),
        h("details", {}, h("summary", {}, "Or add the records yourself"), recordForm({ only: item.id, done: refresh }))],
    stop({ rule }),
  ];
}
/** For a real shop: what came in, and what is there now. Three numbers make the records that the proof needs. */
function arrival({ session, rule, item, problem, missing }) {
  const last = session.records(null).filter((entry) => entry.item === item.id && entry.type === "count").at(-1);
  const most = missing || problem.approval.response.quantity;
  const number = (label, name, more = {}) => field(label, name, { type: "number", min: "0", step: "any", ...more });
  return h("form", { "data-step": "arrival", onsubmit: (event) => {
    event.preventDefault();
    const { came, sold, counted } = valuesOf(event.target);
    const from = Math.max(Date.now(), session.now, problem.action.at) + 1000;
    const records = [["use", sold], ["delivery", came], ["count", counted]].filter(([type, value]) => type !== "use" || Number(value) > 0);
    for (const [index, [type, value]] of records.entries()) if (!act({ do: "record", item: item.id, type, at: session.stamp(from + index * 1000), value: Number(value) }, { quiet: true }).ok) return;
    refresh();
  } }, h("h2", {}, missing ? "Did the missing ones come?" : "Has it arrived? Count it."),
  h("div", { class: "pair" }, number(`How many ${item.unit} came`, "came", { min: "1", max: String(most) }), number(`Sold since the count of ${last.value} on ${when(last.at)}`, "sold", { value: "0" }), number("How many are there now", "counted")),
  h("button", { type: "submit", class: "primary" }, "Record it"));
}
const paperForm = ({ rule, item, response, supplier }) => h("form", { "data-step": "paper", onsubmit: (event) => { event.preventDefault(); act({ do: "paper", rule, quantity: Number(valuesOf(event.target).quantity) }); } },
  h("h2", {}, `What does ${supplier}'s delivery note say?`), h("p", {}, "It is compared with your own count. Neither one is enough alone."),
  h("div", { class: "pair" }, field(`${item.unit[0].toUpperCase()}${item.unit.slice(1)} on the note`, "quantity", { type: "number", min: "1", max: String(response.quantity) })), h("button", { type: "submit", class: "primary" }, "Compare them"));

/** The supplier's word beside the company's own count. */
const sides = ({ item, claim, missing }) => h("div", { class: "sides", "data-agree": missing === 0 },
  h("div", {}, h("span", {}, `${claim.supplier} says`), h("strong", {}, `${claim.quantity} ${item.unit}`), h("small", {}, `Delivery note ${claim.noteId}`)),
  h("b", { "aria-hidden": "true" }, missing === 0 ? "=" : "≠"),
  h("div", {}, h("span", {}, "Your count shows"), h("strong", {}, `${claim.quantity - missing} ${item.unit}`), h("small", {}, missing === 0 ? "They agree" : `${missing} missing`)));

async function getNote({ item, response, rule, trigger }) {
  const words = trigger.textContent;
  try {
    const answer = await askForNote({ item, response, onApproved: () => { trigger.disabled = true; trigger.textContent = "Asking their website…"; } });
    if (!answer) return toast("You cancelled. Nobody was contacted.");
    act({ do: "note", rule, ...answer });
  } catch (error) {
    toast(error.message, "failed");
  }
  trigger.disabled = false;
  trigger.textContent = words;
  return undefined;
}
function check(rule) {
  const answer = act({ do: "check", rule });
  if (!answer.ok) return;
  toast(answer.problem.status === "resolved" ? "Proven fixed. The records are in the history." : "It did not work, so the problem is open again. Everything you did is kept.", answer.problem.status === "resolved" ? "" : "failed");
}

const stop = ({ rule }) => h("details", { class: "stop" }, h("summary", {}, "Stop this fix"), h("form", { "data-step": "stop", onsubmit: (event) => { event.preventDefault(); act({ do: "stop", rule, ...valuesOf(event.target) }); } },
  h("p", { class: "small" }, "The problem opens again. Stopping never marks it as fixed."), h("div", { class: "pair" }, field("Your name", "name", { value: person.name }), field("Your role", "role", { value: person.role })), field("Reason", "reason", { maxlength: "200" }), h("button", { type: "submit" }, "Stop and reopen")));
