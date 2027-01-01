// The supplier's own quotation form. It uses the same endpoint that other sites may use.
import { PRODUCTS } from "./lib/pricing.js";

const form = document.querySelector("#quote-form");
const output = document.querySelector("#quote-result");
const money = (value) => new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", currencyDisplay: "narrowSymbol", maximumFractionDigits: 0 }).format(value);
const node = (tag, text, className = "") => Object.assign(document.createElement(tag), { textContent: text, className });

function deliveries() {
  const { deliveries: terms, max } = PRODUCTS[form.elements.sku.value];
  form.elements.deliveryType.replaceChildren(...Object.entries(terms).map(([id, { name, leadTimeDays }]) => new Option(`${name}, ${leadTimeDays} ${leadTimeDays === 1 ? "day" : "days"}`, id)));
  form.elements.quantity.max = max;
}
form.elements.sku.addEventListener("change", deliveries);
deliveries();

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    const { sku, quantity, deliveryType } = form.elements;
    const response = await fetch("/api/quote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sku: sku.value, quantity: Number(quantity.value), deliveryType: deliveryType.value }) });
    const answer = await response.json();
    if (!answer.ok) throw new Error(answer.reason || "No quotation could be prepared.");
    const { quote } = answer;
    const list = document.createElement("dl");
    const rows = [[`${quote.quantity} × ${quote.productName}`, money(quote.subtotal)], ["Delivery", money(quote.deliveryFee)], ["Arrives in", `${quote.leadTimeDays} ${quote.leadTimeDays === 1 ? "day" : "days"}`], ["Total", money(quote.total), "total"]];
    list.append(...rows.flatMap(([name, value, type = ""]) => [node("dt", name, type), node("dd", value, type)]));
    output.replaceChildren(node("h3", `Quotation ${quote.quoteId}`), list, node("p", `Good until ${new Date(quote.validUntil).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}. This is not an order. Nothing is reserved.`));
  } catch (error) {
    output.replaceChildren(node("p", error.message));
  } finally {
    button.disabled = false;
  }
});
