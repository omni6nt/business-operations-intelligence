import { PRODUCTS } from "./pricing.js";

export const SUPPLIER = Object.freeze({ name: "Harbour Wholesale (fictional)", currency: "NGN" });
const VALID_MS = 10 * 60 * 1000;

// The demo supplier keeps no database, so a quote's reference carries its own order line and a
// check character. That catches mistakes. It is not a security measure.
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const checkOf = (text) => LETTERS[[...text].reduce((sum, letter, index) => sum + letter.charCodeAt(0) * (index + 1), 0) % LETTERS.length];
/** A reference for one exact order line, such as HW-RU40-7K2Q9. */
export function referenceFor({ sku, quantity, deliveryType }, random = crypto.randomUUID()) {
  const line = `${sku[0]}${deliveryType[0].toUpperCase()}${quantity}-${random.replaceAll("-", "").slice(0, 4).toUpperCase()}`;
  return `HW-${line}${checkOf(line)}`;
}
function readReference(text) {
  const [, letter, delivery, quantity] = /^HW-([A-Z])([A-Z])(\d{1,3})-[0-9A-F]{4}[A-Z2-9]$/.exec(text) ?? [];
  if (!letter || checkOf(text.slice(3, -1)) !== text.at(-1)) return null;
  const sku = Object.keys(PRODUCTS).find((code) => code[0] === letter);
  const deliveryType = sku && Object.keys(PRODUCTS[sku].deliveries).find((id) => id[0].toUpperCase() === delivery);
  return deliveryType && Number(quantity) >= 1 && Number(quantity) <= PRODUCTS[sku].max ? { sku, quantity: Number(quantity), deliveryType } : null;
}

/** What the supplier says left its warehouse for one of its own quotes. The buyer should not take its word for it. */
export function createDeliveryNote({ quoteId }) {
  const line = typeof quoteId === "string" ? readReference(quoteId) : null;
  if (!line) return { ok: false, reason: "That is not one of this supplier's references." };
  return { ok: true, note: { noteId: `DN${quoteId.slice(2)}`, quoteId, supplier: SUPPLIER.name, sku: line.sku, productName: PRODUCTS[line.sku].name, quantity: line.quantity, synthetic: true } };
}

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
