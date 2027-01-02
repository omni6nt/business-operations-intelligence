// The supplier's one agent capability. It uses the same createQuote as POST /api/quote, so
// both give the same prices. It creates no order and takes nothing about the buyer.
import { PRODUCTS, SUPPLIER } from "./lib/pricing.js";
import { createDeliveryNote, createQuote, referenceFor } from "./lib/quote.js";

/** Private field that carries the exact quote back, beside the text a model writes. */
export const QUOTE_FIELD = SUPPLIER.quoteField;

/** @param availability "local-only" for this page, "bridge" for the sites in callerOrigins. */
export function quoteAction(availability, callerOrigins = []) {
  const listed = Object.entries(PRODUCTS).map(([sku, { name, deliveries }]) => `${sku} (${name}; delivery ${Object.keys(deliveries).join(" or ")})`).join(", ");
  return {
    name: "get_quote",
    description: `Calculate a quotation. Products: ${listed}. A quotation is not an order: it reserves nothing, takes no payment and does not guarantee delivery. Changes nothing.`,
    effect: "read",
    availability,
    callerOrigins,
    inputSchema: {
      type: "object",
      properties: {
        sku: { type: "string", enum: Object.keys(PRODUCTS), description: "Product code." },
        quantity: { type: "integer", minimum: 1, maximum: 500, description: "How many." },
        deliveryType: { type: "string", enum: [...new Set(Object.values(PRODUCTS).flatMap(({ deliveries }) => Object.keys(deliveries)))] },
      },
      required: ["sku", "quantity", "deliveryType"],
      additionalProperties: false,
    },
    slyData: { writes: [QUOTE_FIELD] },
    execute: ({ sku, quantity, deliveryType }) => {
      const request = { sku, quantity, deliveryType };
      const result = createQuote(request, { id: referenceFor(request) });
      if (!result.ok) return { ok: false, reason: result.reason };
      return { ok: true, quote: result.quote, sly_data: { [QUOTE_FIELD]: result.quote } };
    },
  };
}

/** For the buyer's page only. Agents do not get it: a delivery is checked by a person's count, not by a chat. */
export const deliveryNoteAction = (callerOrigins) => ({
  name: "get_delivery_note", availability: "bridge", callerOrigins, effect: "read",
  description: "What this supplier says it delivered against one of its own quote references. Demonstration data: it answers as if the order had been placed and sent. Changes nothing.",
  inputSchema: { type: "object", required: ["quoteId"], additionalProperties: false, properties: { quoteId: { type: "string", maxLength: 40, description: "The reference on the quote." } } },
  execute: ({ quoteId }) => createDeliveryNote({ quoteId }),
});

/** What this supplier sells, so that a buyer can match its own products to these codes. The public page shows the same. */
export const productsAction = (callerOrigins) => ({
  name: "list_products", availability: "bridge", callerOrigins, effect: "read",
  description: "List what this supplier sells: product codes, names, units and delivery types. Changes nothing.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  execute: () => ({ ok: true, currency: SUPPLIER.currency, products: Object.entries(PRODUCTS).map(([sku, { name, unit, deliveries }]) => ({ sku, name, unit, deliveries: Object.entries(deliveries).map(([id, { name: title, leadTimeDays }]) => ({ id, name: title, leadTimeDays })) })) }),
});
