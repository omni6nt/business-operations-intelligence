export const SUPPLIER = Object.freeze({
  name: "Harbour Wholesale (fictional)",
  sku: "RICE-001",
  productName: "25 kg bag of rice",
  currency: "NGN",
  pricing: Object.freeze({
    urgent: Object.freeze({ unitPrice: 3200, deliveryFee: 18000, leadTimeDays: 1 }),
    standard: Object.freeze({ unitPrice: 2500, deliveryFee: 8000, leadTimeDays: 4 })
  })
});

export function createQuote({ sku, quantity, deliveryType }, { now = new Date(), id = "DEMO-QUOTE-001" } = {}) {
  if (sku !== SUPPLIER.sku) return { ok: false, status: 404, reason: "This supplier does not list that product." };
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 500) {
    return { ok: false, status: 400, reason: "Quantity must be a whole number between 1 and 500 bags." };
  }
  if (!Object.hasOwn(SUPPLIER.pricing, deliveryType)) {
    return { ok: false, status: 400, reason: "Choose urgent or standard delivery." };
  }

  const terms = SUPPLIER.pricing[deliveryType];
  const subtotal = quantity * terms.unitPrice;
  const total = subtotal + terms.deliveryFee;
  const validUntil = new Date(now.getTime() + 10 * 60 * 1000).toISOString();

  return {
    ok: true,
    quote: {
      quoteId: id,
      supplier: SUPPLIER.name,
      sku: SUPPLIER.sku,
      productName: SUPPLIER.productName,
      quantity,
      deliveryType,
      currency: SUPPLIER.currency,
      unitPrice: terms.unitPrice,
      subtotal,
      deliveryFee: terms.deliveryFee,
      total,
      leadTimeDays: terms.leadTimeDays,
      validUntil,
      synthetic: true,
      orderPlaced: false
    }
  };
}
