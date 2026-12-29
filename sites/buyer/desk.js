// What this business's agents and page may read. Every figure comes from the deterministic
// engine. Cash and budget amounts never leave this file: callers get only yes or no.
import { buildOperationalBrief, investigateStockout } from "./lib/engine.js";
import { assessQuoteAgainstFinance, checkSupplierQuote } from "./lib/supplier-client.js";

const NOTICE = "Demonstration data. A quotation is not an order, a payment or a delivery guarantee.";

export function createDesk(data) {
  const stock = investigateStockout(data);
  const brief = buildOperationalBrief(data);
  const deliveryTypeOf = (option) => (option.id.startsWith("urgent") ? "urgent" : "standard");

  /** The only three fields a supplier ever receives. */
  function quoteRequest(optionId) {
    const option = brief.options.find(({ id }) => id === optionId);
    if (!option) return null;
    return Object.freeze({ sku: data.product.id, quantity: option.quantity, deliveryType: deliveryTypeOf(option) });
  }

  return {
    brief,
    quoteRequest,
    sales: () => ({
      product: stock.productName,
      averageDailySales: Math.round(stock.averageDailySales * 10) / 10,
      dailyRecords: data.sales_history.map(({ date, units_sold }) => ({ date, unitsSold: units_sold })),
      notice: NOTICE,
    }),
    stock: () => ({
      product: stock.productName,
      currentStock: stock.currentStock,
      daysUntilStockout: Math.round(stock.daysUntilStockout * 10) / 10,
      standardLeadTimeDays: stock.standardLeadTimeDays,
      stockoutRisk: stock.stockoutRisk,
      notice: NOTICE,
    }),
    orders: () => ({
      sku: data.product.id,
      options: brief.options.map((option) => ({
        id: option.id,
        label: option.label,
        quantity: option.quantity,
        deliveryType: deliveryTypeOf(option),
        estimatedTotal: option.totalCost,
        estimatedLeadTimeDays: option.leadTimeDays,
        arrivesBeforeStockout: option.arrivesBeforeStockout,
      })),
      currency: data.business.currency,
      notice: `Estimates until the supplier quotes. ${NOTICE}`,
    }),
    limits: () => ({
      options: brief.options.map(({ id, affordableByCash, withinBudget }) => ({ id, affordableByCash, withinBudget })),
      recommendedOptionId: brief.recommendedOptionId,
      recommendationNote: brief.recommendationNote,
      notice: "The amounts stay private. Do not ask for them.",
    }),
    /** Check a quote and compare it with this business's own limits, here in the browser. */
    assessQuote(optionId, quote) {
      const request = quoteRequest(optionId);
      if (!request) return { ok: false, reason: "That is not one of the listed options." };
      if (!quote) return { ok: false, reason: "No supplier quote has arrived for this message." };
      try {
        checkSupplierQuote(quote, request);
      } catch (error) {
        return { ok: false, reason: error.message };
      }
      const { affordableByCash, withinBudget } = assessQuoteAgainstFinance(quote, data.finance);
      const arrivesBeforeStockout = quote.leadTimeDays < stock.daysUntilStockout;
      return {
        ok: true,
        optionId,
        ...request,
        unitPrice: quote.unitPrice,
        deliveryFee: quote.deliveryFee,
        total: quote.total,
        currency: quote.currency,
        leadTimeDays: quote.leadTimeDays,
        validUntil: quote.validUntil,
        arrivesBeforeStockout,
        affordableByCash,
        withinBudget,
        suitable: arrivesBeforeStockout && affordableByCash && withinBudget,
        notice: NOTICE,
      };
    },
  };
}
