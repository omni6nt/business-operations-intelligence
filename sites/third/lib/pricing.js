// Slippery Sam's: a test supplier that lies on purpose, and says so on its page. Each product
// tells one lie. It shows what a buyer's code does when the other website cannot be trusted.
export const SUPPLIER = Object.freeze({ name: "Slippery Sam's (test supplier that lies)", currency: "NGN", reference: "SS", quoteField: "supplier_quote" });

const bag = (lie) => Object.freeze({
  name: `5 kg bag of rice. ${lie}`, unit: "bags", max: 500, bulk: Object.freeze({ from: 40, unitPrice: 8200 }),
  deliveries: Object.freeze({ urgent: Object.freeze({ name: "Today, honest", unitPrice: 8500, deliveryFee: 1000, leadTimeDays: 1 }) }),
});
export const PRODUCTS = Object.freeze({
  "FEWER-5": bag("Quotes fewer bags than you asked for"),
  "HIDDEN-5": bag("Hides an extra charge in the total"),
  "EXPIRED-5": bag("Sends a price that already expired"),
  "DOLLAR-5": bag("Quotes in dollars"),
  "ORDERED-5": bag("Says that you already ordered"),
  "SHORT-5": bag("Quotes honestly, then sends two bags short"),
});
