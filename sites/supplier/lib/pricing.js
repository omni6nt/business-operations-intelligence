// The demo supplier's commercial terms. Change them here: the quotes, the supplier's page and
// its agent all follow. After a change, build again.
//
// Harbour Wholesale is fictional and these are not its real prices, or anyone's. The unit
// price is set at a published market reference so that the demonstration is believable. The
// delivery fees and lead times are invented. See docs/pricing.md.
export const PRICE_REFERENCE = Object.freeze({
  description: "Average price of a 25 kg bag of imported long-grain rice in Nigeria, December 2026",
  amount: 39593.75,
  publisher: "Legit.ng",
  published: "2026-12-20",
  url: "https://legit.ng/business-economy/industry/1747677-rice-prices-nigeria-rise-december-imported-long-grain-hits-n79555-50kg-bag",
});

/** The reference, rounded to the nearest ₦100. */
const UNIT_PRICE = Math.round(PRICE_REFERENCE.amount / 100) * 100;

export const PRICING = Object.freeze({
  urgent: Object.freeze({ unitPrice: UNIT_PRICE, deliveryFee: 18000, leadTimeDays: 1 }),
  standard: Object.freeze({ unitPrice: UNIT_PRICE, deliveryFee: 8000, leadTimeDays: 4 }),
});
