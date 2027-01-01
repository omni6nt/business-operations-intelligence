// Checks a supplier's quotation before anybody relies on it, whoever wrote it.
import { isObject } from "./values.js";

const DAY = 24 * 60 * 60 * 1000;

/** Why a quote cannot be used for a request at a moment, or null when it can. */
export function quoteProblem(quote, { sku, quantity, deliveryType }, now) {
  if (!isObject(quote) || quote.sku !== sku || quote.quantity !== quantity || quote.deliveryType !== deliveryType) return "The quote does not match the approved request.";
  if (quote.orderPlaced !== false || quote.synthetic !== true) return "The quote is not marked as a demonstration that orders nothing.";
  for (const key of ["unitPrice", "subtotal", "deliveryFee", "total", "leadTimeDays"]) {
    if (!Number.isFinite(quote[key]) || quote[key] < 0) return `The quote has an invalid ${key}.`;
  }
  if (quote.unitPrice === 0 || quote.leadTimeDays === 0) return "The quote has no price or delivery time.";
  if (quote.subtotal !== quote.unitPrice * quantity || quote.total !== quote.subtotal + quote.deliveryFee) return "The quote's totals do not add up.";
  if (!/^[A-Za-z0-9-]{1,40}$/.test(quote.quoteId ?? "")) return "The quote has no usable reference.";
  const end = Date.parse(quote.validUntil);
  if (Number.isNaN(end)) return "The quote has no expiry.";
  if (end <= now) return "The quote has expired. Ask for a new one.";
  // Nobody holds a price for longer in the demonstration, so treat it as a fault.
  return end > now + DAY ? "The quote's expiry is not believable." : null;
}
