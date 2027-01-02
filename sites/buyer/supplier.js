// Asks a supplier's own website for a price, after one approval of the exact request.
import { approveRequest } from "./lib/approval.js";
import { quoteRequest, sellersOf } from "./lib/core/respond.js";
import { requestDeliveryNote, requestQuoteFromAgentSite } from "./lib/supplier-agent.js";
import { isConfirmed, supplierFrom } from "./linked.js";
import { button, h } from "./parts.js";
import { confirmSite } from "./store.js";

export const supplierOf = (item, id = item.supplier?.id) => supplierFrom(sellersOf(item).find((entry) => entry.id === id));
/** Every supplier to ask about one fix, each with the exact request for it. */
export const requestsFor = ({ company, rule, item, response }) => sellersOf(item).map(({ id }) => ({ supplier: supplierOf(item, id), request: quoteRequest(company, rule, response, id) })).filter(({ supplier, request }) => supplier && request);

/**
 * One card shows each exact request and where it goes. Every request then has its own approval.
 * Resolves to null when the person said no, or to one answer for each: a checked quote, or why there is none.
 */
export async function askForQuotes({ item, asks, onApproved }) {
  const [{ supplier: first, request }] = asks;
  const several = asks.length > 1;
  if (!(await consent({
    title: several ? "Ask both suppliers for their prices?" : `Ask ${first.name} for its price?`, yes: several ? "Ask for both prices" : "Ask for the price",
    says: several ? "This sends exactly three things to each of these websites:" : "This sends exactly three things to another company's website:",
    facts: [...(several ? [] : [["Product", `${item.name} (${request.sku})`]]), ["Quantity", `${request.quantity} ${item.unit}`], ["Delivery", request.deliveryType],
      ...(several ? asks.map(({ supplier, request: { sku } }) => ["Product", `${item.name}, as ${sku}, to ${hostOf(supplier)}`]) : [["Goes to", hostOf(first)]])],
    promise: "Your cash, limits and records stay here. This is a request for a price, not an order.", check: asks.map(({ supplier }) => supplier),
  }))) return null;
  // Made here, from the button the person pressed, and used up by the requests below.
  const approved = asks.map((ask) => ({ ...ask, approval: approveRequest({ networkUrl: ask.supplier.network, request: ask.request }) }));
  onApproved();
  const { ActionBridgeClient } = await import("./runtime/action-transport.js");
  return Promise.all(approved.map(({ supplier, request: exact, approval }) => requestQuoteFromAgentSite({ networkUrl: supplier.network, request: exact, approval, Bridge: ActionBridgeClient })
    .then((quote) => ({ supplier: supplier.name, from: supplier.id, quote }), (error) => ({ supplier: supplier.name, problem: error.message, refused: error.refused === true }))));
}

/** What the supplier says it delivered. Resolves to null when the person said no. */
export async function askForNote({ item, response, onApproved }) {
  const supplier = supplierOf(item, response.supplierId);
  const request = { quoteId: response.quoteId };
  if (!(await consent({
    title: `Ask ${supplier.name} what it delivered?`, says: "This sends exactly one thing to another company's website:", yes: "Ask what it delivered",
    facts: [["Quote", response.quoteId], ["Goes to", hostOf(supplier)]], promise: "Your own count is not sent. Its answer is compared with your count here.", check: [supplier],
  }))) return null;
  const approval = approveRequest({ networkUrl: supplier.network, request });
  onApproved();
  const { ActionBridgeClient } = await import("./runtime/action-transport.js");
  return { supplier: supplier.name, note: await requestDeliveryNote({ networkUrl: supplier.network, request, quantity: response.quantity, approval, Bridge: ActionBridgeClient }) };
}

const hostOf = ({ network }) => new URL(network).host;

function consent({ title, says, yes, facts, promise, check }) {
  // A shop that came from a file or another phone can name a website that nobody has agreed to here.
  const fresh = check.filter((supplier) => !isConfirmed(supplier));
  return new Promise((resolve) => {
    const dialog = h("dialog", { class: "consent", id: "supplier-consent", "aria-labelledby": "consent-title" },
      // Start on the title, so a stray Enter approves nothing.
      h("h2", { id: "consent-title", tabindex: "-1", autofocus: true }, title),
      h("p", {}, says),
      h("dl", {}, facts.flatMap(([label, value]) => [h("dt", {}, label), h("dd", {}, value)])),
      fresh.length > 0 && h("p", { class: "warning" }, `You have not used ${fresh.map(hostOf).join(" or ")} on this device before. Go on only if you know this address.`),
      h("p", {}, promise),
      h("div", { class: "actions" }, button(yes, () => dialog.close("yes"), { class: "primary", value: "yes" }), button("Cancel", () => dialog.close("no"), { value: "no" })));
    dialog.addEventListener("close", () => { dialog.remove(); const agreed = dialog.returnValue === "yes"; if (agreed) for (const { network } of fresh) confirmSite(new URL(network).origin); resolve(agreed); });
    document.body.append(dialog);
    dialog.showModal();
  });
}
