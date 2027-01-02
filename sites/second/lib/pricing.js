// Oakmere Foods' products and terms. It is fictional, and every figure here is invented.
// It is cheaper than the demo's other supplier, and slower. That is the point: the lowest
// price is not always the one that gets there before the shelf is empty.
export const SUPPLIER = Object.freeze({ name: "Oakmere Foods (fictional)", currency: "NGN", reference: "OF", quoteField: "oakmere_quote" });

const freeze = (value) => { for (const part of Object.values(value)) if (part && typeof part === "object") freeze(part); return Object.freeze(value); };

/** `bulk`: a lower unit price from this quantity. */
export const PRODUCTS = freeze({
  "OAK-25": {
    name: "25 kg sack of long-grain rice", unit: "sacks", max: 500, bulk: { from: 40, unitPrice: 36200 },
    deliveries: {
      urgent: { name: "Next van", unitPrice: 37400, deliveryFee: 12000, leadTimeDays: 3 },
      standard: { name: "Weekly round", unitPrice: 36900, deliveryFee: 5000, leadTimeDays: 6 },
    },
  },
  "RICE-5": {
    name: "5 kg bag of long-grain rice", unit: "bags", max: 500, bulk: { from: 40, unitPrice: 8900 },
    deliveries: {
      urgent: { name: "Courier", unitPrice: 9300, deliveryFee: 6000, leadTimeDays: 2 },
      standard: { name: "Weekly round", unitPrice: 9100, deliveryFee: 2500, leadTimeDays: 6 },
    },
  },
  "BEAN-10": {
    name: "10 kg sack of brown beans", unit: "sacks", max: 300, bulk: { from: 30, unitPrice: 20600 },
    deliveries: {
      urgent: { name: "Next van", unitPrice: 21900, deliveryFee: 9000, leadTimeDays: 3 },
      standard: { name: "Weekly round", unitPrice: 21400, deliveryFee: 4000, leadTimeDays: 6 },
    },
  },
});
