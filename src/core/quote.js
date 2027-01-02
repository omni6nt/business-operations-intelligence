// Checks a supplier's quotation before anybody relies on it, whoever wrote it.
import { isObject } from "./values.js";

const DAY = 24 * 60 * 60 * 1000;

/** Why a quote cannot be used for a request at a moment, or null when it can. */
export function quoteProblem(quote, { sku, quantity, deliveryType, currency }, now) {
  if (isObject(quote) && quote.sku === sku && Number.isFinite(quote.quantity) && quote.quantity !== quantity) return `The quote does not match the approved request: it is for ${quote.quantity}, not the ${quantity} you asked for.`;
  if (!isObject(quote) || quote.sku !== sku || quote.quantity !== quantity || quote.deliveryType !== deliveryType) return "The quote does not match the approved request.";
  if (quote.orderPlaced !== false) return "The quote claims that something was already ordered. You only asked for a price.";
  if (currency !== undefined && quote.currency !== currency) return `The quote is not in ${currency}, so its price cannot be compared.`;
  for (const key of ["unitPrice", "subtotal", "deliveryFee", "total", "leadTimeDays"]) {
    if (!Number.isFinite(quote[key]) || quote[key] < 0) return `The quote has an invalid ${key}.`;
  }
  if (quote.unitPrice === 0 || quote.leadTimeDays === 0) return "The quote has no price or delivery time.";
  if (quote.subtotal !== quote.unitPrice * quantity || quote.total !== quote.subtotal + quote.deliveryFee) return "The quote's totals do not add up. Its total is not the price and the delivery fee that it states.";
  if (!/^[A-Za-z0-9-]{1,40}$/.test(quote.quoteId ?? "")) return "The quote has no usable reference.";
  const end = Date.parse(quote.validUntil);
  if (Number.isNaN(end)) return "The quote has no expiry.";
  if (end <= now) return "The quote has expired. Ask for a new one.";
  return end > now + 90 * DAY ? "The quote's expiry is not believable." : null;
}

/** Why a supplier's delivery note cannot be used for an approved order, or null when it can. */
export function noteProblem(note, { quoteId, quantity }) {
  if (!isObject(note) || note.quoteId !== quoteId) return "The delivery note is for a different quote.";
  if (!/^[A-Za-z0-9-]{1,40}$/.test(note.noteId ?? "")) return "The delivery note has no usable reference.";
  if (!Number.isSafeInteger(note.quantity) || note.quantity < 1) return "The delivery note has no usable quantity.";
  return note.quantity > quantity ? "The delivery note is for more than was approved." : null;
}

/** Only the fields that are used, so that nothing else a supplier sends is kept or shown. The name is the one the owner agreed to. */
export const cleanQuote = (quote, supplier) => ({ supplier, ...Object.fromEntries(["quoteId", "sku", "quantity", "deliveryType", "currency", "unitPrice", "subtotal", "deliveryFee", "total", "leadTimeDays", "validUntil", "orderPlaced"].map((key) => [key, quote[key]])), synthetic: quote.synthetic === true });

/** A price far from what the company usually pays is worth a second look, however good it is. */
export const oddPrice = (unitPrice, usual) => (unitPrice < usual * 0.6 ? "low" : unitPrice > usual * 1.5 ? "high" : null);
