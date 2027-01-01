// Asks a supplier's own website for a price, after one approval of the exact request.
import { SUPPLIERS } from "./config.js";
import { approveRequest } from "./lib/approval.js";
import { requestQuoteFromAgentSite } from "./lib/supplier-agent.js";
import { button, h } from "./parts.js";

export const supplierOf = (item) => SUPPLIERS.find(({ id }) => id === item.supplier?.id) ?? null;

/** Resolves to a checked quote, or null when the person said no. Throws when there is no usable quote. */
export async function askForQuote({ item, request, onApproved }) {
  const supplier = supplierOf(item);
  if (!(await consent({ item, supplier, request }))) return null;
  // Made here, from the button the person pressed, and used up by the request below.
  const approval = approveRequest({ networkUrl: supplier.network, request });
  onApproved();
  const { ActionBridgeClient } = await import("./runtime/action-transport.js");
  return { supplier: supplier.name, quote: await requestQuoteFromAgentSite({ networkUrl: supplier.network, request, approval, Bridge: ActionBridgeClient }) };
}

function consent({ item, supplier, request }) {
  return new Promise((resolve) => {
    const dialog = h("dialog", { class: "consent", id: "supplier-consent", "aria-labelledby": "consent-title" },
      // Start on the title, so a stray Enter approves nothing.
      h("h2", { id: "consent-title", tabindex: "-1", autofocus: true }, `Ask ${supplier.name} for its price?`),
      h("p", {}, "This sends exactly three things to another company's website:"),
      h("dl", {}, h("dt", {}, "Product"), h("dd", {}, `${item.name} (${request.sku})`), h("dt", {}, "Quantity"), h("dd", {}, `${request.quantity} ${item.unit}`), h("dt", {}, "Delivery"), h("dd", {}, request.deliveryType), h("dt", {}, "Goes to"), h("dd", {}, new URL(supplier.network).host)),
      h("p", {}, "Your cash, limits and records stay here. This is a request for a price, not an order."),
      h("div", { class: "actions" }, button("Ask for the price", () => dialog.close("yes"), { class: "primary", value: "yes" }), button("Cancel", () => dialog.close("no"), { value: "no" })));
    dialog.addEventListener("close", () => { dialog.remove(); resolve(dialog.returnValue === "yes"); });
    document.body.append(dialog);
    dialog.showModal();
  });
}
