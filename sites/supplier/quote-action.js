// The supplier's one agent capability. It uses the same createQuote as POST /api/quote, so
// both give the same prices. It creates no order and takes nothing about the buyer.
import { createQuote, SUPPLIER } from "./lib/quote.js";

/** Private field that carries the exact quote back, beside the text a model writes. */
export const QUOTE_FIELD = "supplier_quote";

/** @param availability "local-only" for this page, "bridge" for the sites in callerOrigins. */
export function quoteAction(availability, callerOrigins = []) {
  return {
    name: "get_quote",
    description:
      `Calculate a quotation for ${SUPPLIER.productName} (SKU ${SUPPLIER.sku}). A quotation is not an order: it reserves nothing, takes no payment and does not guarantee delivery. Changes nothing.`,
    effect: "read",
    availability,
    callerOrigins,
    inputSchema: {
      type: "object",
      properties: {
        sku: { type: "string", maxLength: 40, description: `Product code, such as ${SUPPLIER.sku}.` },
        quantity: { type: "integer", minimum: 1, maximum: 500, description: "Number of bags." },
        deliveryType: { type: "string", enum: Object.keys(SUPPLIER.pricing) },
      },
      required: ["sku", "quantity", "deliveryType"],
      additionalProperties: false,
    },
    slyData: { writes: [QUOTE_FIELD] },
    execute: ({ sku, quantity, deliveryType }) => {
      const result = createQuote({ sku, quantity, deliveryType }, { id: `HW-${crypto.randomUUID().slice(0, 8).toUpperCase()}` });
      if (!result.ok) return { ok: false, reason: result.reason };
      return { ok: true, quote: result.quote, sly_data: { [QUOTE_FIELD]: result.quote } };
    },
  };
}
