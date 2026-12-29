// The page's own state and drawing. The buttons and the agents' actions share it, so both
// follow the same rules and show the same results.
import { createDesk } from "./desk.js";
import { SUPPLIER_NAME } from "./config.js";

const response = await fetch(new URL("./data/sample-supermarket.json", import.meta.url));
if (!response.ok) throw new Error("The sample business could not be loaded.");
export const desk = createDesk(await response.json());

const naira = (value) => `₦${value.toLocaleString("en-NG")}`;
const element = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });

/** Draw the alert, the four findings and the options. */
export function showBrief(onAsk) {
  const { alert, departmentFindings, options, recommendedOptionId, recommendationNote } = desk.brief;
  document.querySelector("#alert-title").textContent = alert.title;
  document.querySelector("#alert-text").textContent = alert.explanation;
  document.querySelector("#findings").replaceChildren(...departmentFindings.map(({ department, finding }) => {
    const item = element("li", "");
    item.append(element("strong", `${department}: `), finding);
    return item;
  }));
  document.querySelector("#recommendation").textContent = recommendationNote;
  document.querySelector("#options").replaceChildren(...options.map((option) => {
    const item = element("li", "");
    item.dataset.option = option.id;
    const title = element("strong", option.label);
    if (option.id === recommendedOptionId) title.append(" (recommended)");
    const button = element("button", `Ask ${SUPPLIER_NAME} for a quote`);
    button.type = "button";
    button.addEventListener("click", () => onAsk(option.id));
    item.append(title, element("p", `Estimated ${naira(option.totalCost)}, ${option.leadTimeDays} day(s) delivery. ${option.riskNote}`), button);
    return item;
  }));
}

/** Show a checked quote. Everything here is a number or our own words, never supplier text. */
export function showQuote(result) {
  const box = document.querySelector("#quote");
  box.dataset.state = result.ok ? (result.suitable ? "suitable" : "unsuitable") : "failed";
  if (!result.ok) {
    box.textContent = `No usable quote. ${result.reason}`;
    return;
  }
  const yes = (value) => (value ? "yes" : "no");
  box.textContent = [
    `${SUPPLIER_NAME} quoted ${result.quantity} bags with ${result.deliveryType} delivery: ${naira(result.total)}, ${result.leadTimeDays} day(s).`,
    `Arrives before stock runs out: ${yes(result.arrivesBeforeStockout)}. Fits your cash: ${yes(result.affordableByCash)}. Fits your budget: ${yes(result.withinBudget)}.`,
    `Valid until ${new Date(result.validUntil).toLocaleTimeString()}.`,
    result.notice,
  ].join(" ");
}

export function showStatus(text) {
  const box = document.querySelector("#quote");
  box.dataset.state = "waiting";
  box.textContent = text;
}

/** Ask the owner to approve one exact request. Resolves to true only on the confirm button. */
export function askOwner(request, supplierHost) {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.id = "supplier-consent";
    dialog.setAttribute("aria-labelledby", "supplier-consent-title");
    const title = element("h2", `Ask ${SUPPLIER_NAME} for a quote?`);
    title.id = "supplier-consent-title";
    // Start on the title, so a stray Enter approves nothing.
    title.tabIndex = -1;
    title.autofocus = true;
    const sent = document.createElement("ul");
    sent.append(
      element("li", `Product: ${request.sku}`),
      element("li", `Quantity: ${request.quantity} bags`),
      element("li", `Delivery: ${request.deliveryType}`),
    );
    const yes = element("button", "Ask for a quote");
    yes.value = "yes";
    const no = element("button", "Cancel");
    no.value = "no";
    for (const button of [yes, no]) button.addEventListener("click", () => dialog.close(button.value));
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(dialog.returnValue === "yes");
    });
    dialog.append(title, element("p", `This contacts ${supplierHost} and sends only:`), sent,
      element("p", "Your cash, budget and sales are not sent. This is not an order."), yes, no);
    document.body.append(dialog);
    dialog.showModal();
  });
}
