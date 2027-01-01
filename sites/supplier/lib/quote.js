import { PRODUCTS } from "./pricing.js";

export const SUPPLIER = Object.freeze({ name: "Harbour Wholesale (fictional)", currency: "NGN" });
const VALID_MS = 10 * 60 * 1000;

/** Price one exact request. It creates no order, reserves nothing and takes no payment. */
export function createQuote({ sku, quantity, deliveryType }, { now = new Date(), id = "DEMO-QUOTE-001" } = {}) {
  const product = typeof sku === "string" && Object.hasOwn(PRODUCTS, sku) ? PRODUCTS[sku] : null;
  if (!product) return { ok: false, status: 404, reason: "This supplier does not list that product." };
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > product.max) {
    return { ok: false, status: 400, reason: `Quantity must be a whole number between 1 and ${product.max} ${product.unit}.` };
  }
  const terms = typeof deliveryType === "string" && Object.hasOwn(product.deliveries, deliveryType) ? product.deliveries[deliveryType] : null;
  if (!terms) return { ok: false, status: 400, reason: `Choose ${Object.keys(product.deliveries).join(" or ")} delivery.` };

  const unitPrice = quantity >= product.bulk.from ? Math.min(product.bulk.unitPrice, terms.unitPrice) : terms.unitPrice;
  const subtotal = quantity * unitPrice;
  return {
    ok: true,
    quote: {
      quoteId: id, supplier: SUPPLIER.name, sku, productName: product.name, quantity, deliveryType, currency: SUPPLIER.currency,
      unitPrice, subtotal, deliveryFee: terms.deliveryFee, total: subtotal + terms.deliveryFee, leadTimeDays: terms.leadTimeDays,
      validUntil: new Date(now.getTime() + VALID_MS).toISOString(), synthetic: true, orderPlaced: false,
    },
  };
}
