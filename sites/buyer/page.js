// The page's own state and drawing. The buttons and the agents' actions share it, so both
// follow the same rules and show the same results.
import { drawSales, drawStock, projectStock, shortDate } from "./charts.js";
import { SUPPLIERS } from "./config.js";
import { createDesk, days, naira } from "./desk.js";

const response = await fetch(new URL("./data/sample-supermarket.json", import.meta.url));
if (!response.ok) throw new Error("The sample business could not be loaded.");
export const desk = createDesk(await response.json());

const $ = (selector) => document.querySelector(selector);
/** Build an element. Children are added as text or nodes, never as HTML. */
function h(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}
const ICONS = { good: "✓", warning: "!", critical: "✕" };
const status = (level, text) => h("span", { class: "status", "data-level": level }, h("span", { class: "icon", "aria-hidden": "true" }, ICONS[level]), text);
const deliveryOf = (option) => (option.id.startsWith("urgent") ? "urgent" : "standard");

const view = desk.overview();
let decision = null;
let expiryTimer = null;

// Opening the sample business

export function openWorkspace({ focus = true } = {}) {
  if (!$("#workspace").hidden) return;
  $("#landing").hidden = true;
  $("#workspace").hidden = false;
  drawOverview();
  drawOptions();
  fillForm();
  window.scrollTo(0, 0);
  if (focus) $("#business-name").focus({ preventScroll: true });
  let width = window.innerWidth;
  window.addEventListener("resize", () => {
    if (window.innerWidth === width) return;
    width = window.innerWidth;
    drawCharts();
  });
}

function drawOverview() {
  $("#business-name").textContent = view.name;
  $("#business-facts").textContent = `One product checked. Records up to ${shortDate(view.recordsUntil)}.`;
  $("#health").replaceWith(Object.assign(
    status(view.atRisk ? "critical" : "good", view.atRisk ? "1 problem needs your decision" : "No problem found"), { id: "health" }));
  $("#alert-title").textContent = desk.brief.alert.title;
  $("#alert-text").textContent = view.daysEmpty > 0
    ? `Standard delivery takes ${days(view.leadTimes.standard)}. If you wait for it, the shelf is empty for ${days(view.daysEmpty)}, and you miss about ${view.unitsShort} bags of sales at the current pace.`
    : desk.brief.alert.explanation;
  $("#findings").replaceChildren(...view.departments.map(drawDepartment));
}

function drawDepartment(department) {
  const box = h("details", { class: "department", "data-department": department.name });
  box.append(h("summary", {},
    h("span", { class: "name" }, department.name),
    h("span", { class: "finding" }, department.finding),
    status(department.level, department.status)));
  const table = department.daily
    ? h("table", {}, h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Date"), h("th", { scope: "col" }, "Bags sold"))),
      h("tbody", {}, ...department.daily.map(({ date, units }) => h("tr", {}, h("td", {}, shortDate(date)), h("td", {}, String(units))))))
    : h("table", {}, h("tbody", {}, ...department.records.map(([label, value]) => h("tr", {}, h("th", { scope: "row" }, label), h("td", {}, value)))));
  const records = h("div", { class: "records" });
  if (department.daily) records.append(h("div", { class: "chart sales" }));
  records.append(table);
  if (department.note) records.append(h("p", { class: "small" }, department.note));
  records.append(h("p", { class: "small" }, `From the sample business file, under ${department.source}.`));
  box.append(records);
  box.addEventListener("toggle", () => {
    const chart = box.querySelector(".sales");
    if (box.open && chart) drawSales(chart, department);
  });
  return box;
}

// Comparing the options

const optionsNow = () => decision?.options ?? desk.brief.options;
const recommendedNow = () => (decision ? decision.recommendedOptionId : desk.brief.recommendedOptionId);

function drawOptions() {
  const recommended = recommendedNow();
  const recommendedOption = optionsNow().find(({ id }) => id === recommended);
  const quotedType = decision?.request.deliveryType;
  $("#recommendation").textContent = decision
    ? recommended ? "The recommended order arrives in time and fits both limits, using the supplier's quoted terms." : "None of these orders now arrives in time and fits both limits."
    : recommendedOption ? `${recommendedOption.quantity} bags with ${deliveryOf(recommendedOption)} delivery is recommended. It arrives before stock runs out and fits both your cash and your budget.`
      : desk.brief.recommendationNote;
  const cell = (passed, yes, no) => h("span", { class: "check", "data-passed": String(passed) }, h("span", { class: "icon", "aria-hidden": "true" }, passed ? "✓" : "✕"), passed ? yes : no);
  $("#options").replaceChildren(...optionsNow().map((option) => {
    const type = deliveryOf(option);
    const quoted = type === quotedType;
    const button = h("button", { type: "button", class: "choose" }, "Use this order");
    button.append(h("span", { class: "visually-hidden" }, `: ${option.quantity} bags, ${type} delivery`));
    button.addEventListener("click", () => {
      setOrder({ quantity: option.quantity, deliveryType: type });
      $("#order-heading").scrollIntoView({ block: "start" });
      $("#order-heading").focus({ preventScroll: true });
    });
    const card = h("article", { class: "option", "data-option": option.id, "data-recommended": String(option.id === recommended) },
      h("h3", {}, `${option.quantity} bags, ${type} delivery`),
      h("p", { class: "tag" }, option.id === recommended ? "Recommended" : ""),
      h("p", { class: "cost" }, naira(option.totalCost)),
      h("p", { class: "small" }, quoted ? (option.quantity === decision.request.quantity ? "Quoted by the supplier" : "At the quoted terms") : "Estimate"),
      h("div", { class: "chart mini" }),
      h("dl", {},
        h("dt", {}, "Arrives"), h("dd", {}, cell(option.arrivesBeforeStockout, `Day ${option.leadTimeDays}, in time`, `Day ${option.leadTimeDays}, too late`)),
        h("dt", {}, "Stock lasts until"), h("dd", {}, `About day ${Math.round(option.projectedStockoutDay * 10) / 10}`),
        h("dt", {}, "Your cash"), h("dd", {}, cell(option.affordableByCash, "Fits", "Not enough")),
        h("dt", {}, "Your budget"), h("dd", {}, cell(option.withinBudget, "Fits", "Over"))),
      button);
    return card;
  }));
  $("#options-basis").textContent = `The small charts show bags on the shelf by day. Red marks an empty shelf before the delivery arrives. ${decision
    ? `${quotedType === "urgent" ? "Urgent" : "Standard"} orders use the unit price, delivery fee and delivery time from the quote. The supplier may price other quantities differently.`
    : "Costs are estimates until a supplier quotes."}`;
  drawCharts();
}

function drawCharts() {
  const { currentStock: stock, averageDailySales: perDay, leadTimes, daysUntilStockout } = view;
  const horizon = Math.min(14, Math.ceil(Math.max(leadTimes.standard, daysUntilStockout)) + 1);
  drawStock($("#runway"), {
    projection: projectStock({ stock, perDay, horizon }), horizon, max: stock,
    arrivals: [
      { day: leadTimes.urgent, label: ["Urgent", `day ${leadTimes.urgent}`] },
      { day: leadTimes.standard, label: ["Standard", `day ${leadTimes.standard}`] },
    ].filter(({ day }) => day <= horizon),
    label: `Stock falls from ${stock} bags today to zero in ${days(daysUntilStockout)}. Urgent delivery would arrive on day ${leadTimes.urgent}, and standard delivery on day ${leadTimes.standard}.`,
  });
  const options = optionsNow();
  const last = Math.min(14, Math.ceil(Math.max(...options.map((option) => option.projectedStockoutDay))));
  const max = Math.max(...options.map((option) => option.stockAtArrival + option.quantity), stock);
  for (const option of options) {
    const projection = projectStock({ stock, perDay, horizon: last, arrivalDay: option.leadTimeDays, quantity: option.quantity });
    projection.gaps = projection.gaps.filter(([from]) => from < option.leadTimeDays);
    drawStock($(`[data-option="${option.id}"] .mini`), {
      projection,
      horizon: last, max, compact: true,
      label: `With this order, stock lasts until about day ${option.projectedStockoutDay}${option.arrivesBeforeStockout ? "" : ", after a gap with an empty shelf"}.`,
    });
  }
  const sales = $('[data-department="Sales"][open] .sales');
  if (sales) drawSales(sales, view.departments[0]);
}

// The owner's exact order

function fillForm() {
  $("#supplier").replaceChildren(...SUPPLIERS.map(({ id, name }) => h("option", { value: id }, name)));
  $("#product").replaceChildren(h("option", { value: desk.orders().sku }, `${view.product} (${desk.orders().sku})`));
  const first = desk.brief.options.find(({ id }) => id === desk.brief.recommendedOptionId) ?? desk.brief.options[0];
  setOrder({ quantity: first.quantity, deliveryType: deliveryOf(first) });
  $("#order-form").addEventListener("input", drawEstimate);
}

function setOrder({ quantity, deliveryType }) {
  const form = $("#order-form");
  form.elements.quantity.value = quantity;
  form.elements.deliveryType.value = deliveryType;
  drawEstimate();
}

/** What the form says now, or null when it is not a valid order. */
export function readOrder() {
  const { quantity, deliveryType, supplier } = $("#order-form").elements;
  const amount = Number(quantity.value);
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 500 || !deliveryType.value) return null;
  return {
    supplier: SUPPLIERS.find(({ id }) => id === supplier.value),
    request: desk.orderRequest({ quantity: amount, deliveryType: deliveryType.value }),
  };
}

function drawEstimate() {
  const order = readOrder();
  if (!order) return $("#estimate").replaceChildren(h("dt", {}, "Bags"), h("dd", {}, "Enter a whole number from 1 to 500"));
  const estimate = desk.estimate(order.request);
  const rows = [
    ["Total", naira(estimate.totalCost)],
    ["Arrives", `Day ${estimate.leadTimeDays}, ${estimate.arrivesBeforeStockout ? "in time" : "too late"}`],
    ["Stock lasts until", `About day ${Math.round(estimate.projectedStockoutDay * 10) / 10}`],
    ["Your limits", estimate.affordableByCash && estimate.withinBudget ? "Fits cash and budget" : estimate.affordableByCash ? "Over budget" : estimate.withinBudget ? "Not enough cash" : "Over cash and budget"],
  ];
  return $("#estimate").replaceChildren(...rows.flatMap(([label, value]) => [h("dt", {}, label), h("dd", {}, value)]));
}

/** Show the owner one exact request. Resolves to true only when they press the approve button. */
export function askOwner({ supplier, request }) {
  return new Promise((resolve) => {
    // Start on the title, so a stray Enter approves nothing.
    const title = h("h2", { id: "supplier-consent-title", tabindex: "-1", autofocus: "" }, `Send this to ${supplier.name}?`);
    const yes = h("button", { value: "yes", class: "primary" }, "Approve and ask for a quote");
    const no = h("button", { value: "no" }, "Cancel");
    const dialog = h("dialog", { id: "supplier-consent", "aria-labelledby": "supplier-consent-title" }, title,
      h("dl", {},
        h("dt", {}, "Goes to"), h("dd", {}, new URL(supplier.network).host),
        h("dt", {}, "Product"), h("dd", {}, `${view.product} (${request.sku})`),
        h("dt", {}, "Quantity"), h("dd", {}, `${request.quantity} bags`),
        h("dt", {}, "Delivery"), h("dd", {}, request.deliveryType)),
      h("p", {}, "Only the product code, quantity and delivery type are sent. Your cash, budget and sales stay on this page."),
      h("p", {}, h("strong", {}, "This asks for a price. It is not an order.")),
      h("div", { class: "actions" }, yes, no));
    for (const button of [yes, no]) button.addEventListener("click", () => dialog.close(button.value));
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(dialog.returnValue === "yes");
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

// The supplier's answer and what it means

function show(state, title, text, ...detail) {
  clearInterval(expiryTimer);
  $("#decision").dataset.state = state;
  $("#decision-title").textContent = title;
  $("#decision-text").textContent = text;
  $("#decision-detail").replaceChildren(...detail);
  $("#announce").textContent = `${title}. ${text}`;
}

/** Say something about a request that has no quote. An older quote's figures are dropped. */
export function showMessage(state, title, text) {
  openWorkspace({ focus: false });
  if (decision) {
    decision = null;
    drawOptions();
  }
  show(state, title, text);
}

/** Check a supplier's quote, redo the comparison with its terms, and show the result. */
export function receiveQuote(request, quote, supplierName) {
  openWorkspace({ focus: false });
  const result = desk.decide(request, quote);
  if (!result.ok) return showMessage("failed", "No usable quote", `${result.reason} Nothing was ordered.`);
  decision = result;
  drawOptions();
  const { order, alternative, checks } = result;
  const expiry = h("dd", { id: "expiry" });
  show(result.suitable ? "suitable" : "unsuitable", result.title, result.text,
    h("ul", { class: "checks" }, ...checks.map(({ label, passed, detail }) =>
      h("li", { "data-passed": String(passed) }, h("span", { class: "icon", "aria-hidden": "true" }, passed ? "✓" : "✕"), h("strong", {}, `${label}: ${passed ? "yes" : "no"}`), h("span", {}, detail)))),
    h("div", { class: "quote" },
      h("h3", {}, `Quotation from ${supplierName}`),
      h("p", { class: "stamp" }, "Not an order. Nothing has been bought, reserved or paid for."),
      h("dl", {},
        h("dt", {}, "Reference"), h("dd", {}, quote.quoteId),
        h("dt", {}, `${request.quantity} bags at ${naira(quote.unitPrice)}`), h("dd", {}, naira(quote.subtotal)),
        h("dt", {}, `${request.deliveryType === "urgent" ? "Urgent" : "Standard"} delivery, ${days(quote.leadTimeDays)}`), h("dd", {}, naira(quote.deliveryFee)),
        h("dt", { class: "total" }, "Total"), h("dd", { class: "total" }, naira(quote.total)),
        h("dt", {}, "Valid until"), expiry)),
    h("div", { class: "next" }, h("h3", {}, "What next"), h("p", {}, result.suitable
      ? `If you want these ${order.quantity} bags, order them from ${supplierName} yourself before the quote expires. This page cannot order for you.`
      : alternative
        ? `${alternative.quantity} bags with ${deliveryOf(alternative)} delivery would arrive in time and fit your limits${deliveryOf(alternative) === request.deliveryType ? " at the quoted terms" : ", on estimates"}. Ask for a quote on that order.`
        : "Change the quantity or delivery above and ask again, or raise the matter with your supplier.")));
  trackExpiry(expiry, quote.validUntil);
  return undefined;
}

function trackExpiry(element, validUntil) {
  const end = Date.parse(validUntil);
  const at = new Date(end).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const update = () => {
    const seconds = Math.ceil((end - Date.now()) / 1000);
    if (seconds > 0) {
      element.textContent = `${at}, ${seconds >= 60 ? `${Math.floor(seconds / 60)} min ${seconds % 60} s` : `${seconds} s`} left`;
      return;
    }
    showMessage("expired", "This quote has expired", "The price no longer holds, so the figures above are back to estimates. Ask the supplier again. Nothing was ordered.");
  };
  update();
  expiryTimer = setInterval(update, 1000);
}
