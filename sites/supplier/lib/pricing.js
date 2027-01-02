// The demo supplier's products and commercial terms. Change them here: the quotes, the
// supplier's page and its agent all follow. After a change, build again.
//
// Harbour Wholesale is fictional and these are not its real prices, or anyone's. The price of
// rice is set at a published market reference so that the demonstration is believable. Every
// other figure is invented. See docs/pricing.md.
export const PRICE_REFERENCE = Object.freeze({
  description: "Average price of a 25 kg bag of imported long-grain rice in Nigeria, December 2026",
  amount: 39593.75,
  publisher: "Legit.ng",
  published: "2026-12-20",
  url: "https://legit.ng/business-economy/industry/1747677-rice-prices-nigeria-rise-december-imported-long-grain-hits-n79555-50kg-bag",
});

/** The reference, rounded to the nearest ₦100. */
const RICE = Math.round(PRICE_REFERENCE.amount / 100) * 100;

/** Who quotes. `reference`: the two letters its references start with. `quoteField`: the private field its agent answers in. */
export const SUPPLIER = Object.freeze({ name: "Harbour Wholesale (fictional)", currency: "NGN", reference: "HW", quoteField: "supplier_quote" });

const freeze = (value) => { for (const part of Object.values(value)) if (part && typeof part === "object") freeze(part); return Object.freeze(value); };

/** `bulk`: a lower unit price from this quantity. */
export const PRODUCTS = freeze({
  "RICE-001": {
    name: "25 kg bag of rice", unit: "bags", max: 500, bulk: { from: 40, unitPrice: 38800 },
    deliveries: {
      urgent: { name: "Urgent", unitPrice: RICE, deliveryFee: 18000, leadTimeDays: 1 },
      standard: { name: "Standard", unitPrice: RICE, deliveryFee: 8000, leadTimeDays: 4 },
    },
  },
  "FILM-002": {
    name: "Roll of packaging film", unit: "rolls", max: 200, bulk: { from: 25, unitPrice: 57500 },
    deliveries: {
      express: { name: "Express", unitPrice: 61000, deliveryFee: 35000, leadTimeDays: 2 },
      road: { name: "Road", unitPrice: 58000, deliveryFee: 15000, leadTimeDays: 5 },
    },
  },
});
