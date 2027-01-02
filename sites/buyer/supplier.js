// Asks a supplier's own website for a price, after one approval of the exact request.
import { SUPPLIERS } from "./config.js";
import { approveRequest } from "./lib/approval.js";
import { requestDeliveryNote, requestQuoteFromAgentSite } from "./lib/supplier-agent.js";
import { button, h } from "./parts.js";

export const supplierOf = (item) => SUPPLIERS.find(({ id }) => id === item.supplier?.id) ?? null;

/** Resolves to a checked quote, or null when the person said no. Throws when there is no usable quote. */
export async function askForQuote({ item, request, onApproved }) {
  const supplier = supplierOf(item);
  if (!(await consent({
    title: `Ask ${supplier.name} for its price?`, says: "This sends exactly three things to another company's website:", yes: "Ask for the price", supplier,
    facts: [["Product", `${item.name} (${request.sku})`], ["Quantity", `${request.quantity} ${item.unit}`], ["Delivery", request.deliveryType]],
    promise: "Your cash, limits and records stay here. This is a request for a price, not an order.",
  }))) return null;
  // Made here, from the button the person pressed, and used up by the request below.
  const approval = approveRequest({ networkUrl: supplier.network, request });
  onApproved();
  const { ActionBridgeClient } = await import("./runtime/action-transport.js");
  return { supplier: supplier.name, quote: await requestQuoteFromAgentSite({ networkUrl: supplier.network, request, approval, Bridge: ActionBridgeClient }) };
}

/** What the supplier says it delivered. Resolves to null when the person said no. */
export async function askForNote({ item, response, onApproved }) {
  const supplier = supplierOf(item);
  const request = { quoteId: response.quoteId };
  if (!(await consent({
    title: `Ask ${supplier.name} what it delivered?`, says: "This sends exactly one thing to another company's website:", yes: "Ask what it delivered", supplier,
    facts: [["Quote", response.quoteId]], promise: "Your own count is not sent. Its answer is compared with your count here.",
  }))) return null;
  const approval = approveRequest({ networkUrl: supplier.network, request });
  onApproved();
  const { ActionBridgeClient } = await import("./runtime/action-transport.js");
  return { supplier: supplier.name, note: await requestDeliveryNote({ networkUrl: supplier.network, request, quantity: response.quantity, approval, Bridge: ActionBridgeClient }) };
}

function consent({ title, says, yes, facts, promise, supplier }) {
  return new Promise((resolve) => {
    const dialog = h("dialog", { class: "consent", id: "supplier-consent", "aria-labelledby": "consent-title" },
      // Start on the title, so a stray Enter approves nothing.
      h("h2", { id: "consent-title", tabindex: "-1", autofocus: true }, title),
      h("p", {}, says),
      h("dl", {}, [...facts, ["Goes to", new URL(supplier.network).host]].flatMap(([label, value]) => [h("dt", {}, label), h("dd", {}, value)])),
      h("p", {}, promise),
      h("div", { class: "actions" }, button(yes, () => dialog.close("yes"), { class: "primary", value: "yes" }), button("Cancel", () => dialog.close("no"), { value: "no" })));
    dialog.addEventListener("close", () => { dialog.remove(); resolve(dialog.returnValue === "yes"); });
    document.body.append(dialog);
    dialog.showModal();
  });
}
