// What this business's agents and page may read. Every figure comes from the deterministic
// engine. The agents' methods give cash and budget only as yes or no. The owner's methods,
// marked below, show amounts and are used by the page alone.
import { buildOperationalBrief, compareReplenishmentOptions, evaluateOrder, investigateStockout } from "./lib/engine.js";
import { assessQuoteAgainstFinance, checkSupplierQuote } from "./lib/supplier-client.js";

const NOTICE = "Demonstration data. A quotation is not an order, a payment or a delivery guarantee.";
const oneDecimal = (value) => Math.round(value * 10) / 10;

export function createDesk(data) {
  const stock = investigateStockout(data);
  const brief = buildOperationalBrief(data);
  const deliveryTypeOf = (option) => (option.id.startsWith("urgent") ? "urgent" : "standard");

  /** The only three fields a supplier ever receives. */
  function quoteRequest(optionId) {
    const option = brief.options.find(({ id }) => id === optionId);
    return option ? orderRequest({ quantity: option.quantity, deliveryType: deliveryTypeOf(option) }) : null;
  }
  function orderRequest({ quantity, deliveryType }) {
    return Object.freeze({ sku: data.product.id, quantity, deliveryType });
  }

  return {
    brief,
    quoteRequest,
    orderRequest,
    sales: () => ({
      product: stock.productName,
      averageDailySales: oneDecimal(stock.averageDailySales),
      dailyRecords: data.sales_history.map(({ date, units_sold }) => ({ date, unitsSold: units_sold })),
      notice: NOTICE,
    }),
    stock: () => ({
      product: stock.productName,
      currentStock: stock.currentStock,
      daysUntilStockout: oneDecimal(stock.daysUntilStockout),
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

    /** OWNER ONLY. The business, and one checked status for each department. */
    overview: () => overview(data, stock, brief),
    /** OWNER ONLY. Evaluate an order of any size, on estimates. */
    estimate: (order) => evaluateOrder(data, order),
    /** OWNER ONLY. Redo the comparison and the recommendation with a supplier's actual terms. */
    decide: (request, quote) => decide(data, stock, request, quote),
  };
}

function overview(data, stock, brief) {
  const { product, supplier, finance } = data;
  const records = data.sales_history;
  const latest = records.at(-1);
  const average = stock.averageDailySales;
  const inTime = [["urgent", supplier.urgent_lead_time_days], ["standard", supplier.standard_lead_time_days]]
    .filter(([, days]) => days < stock.daysUntilStockout).map(([type]) => type);
  const fits = brief.options.filter((option) => option.affordableByCash && option.withinBudget).length;
  const findings = Object.fromEntries(brief.departmentFindings.map(({ department, finding }) => [department, finding]));
  const atRisk = stock.stockoutRisk === "high";
  // The latest day against the average. Within a quarter either way counts as steady.
  const pace = !latest ? "No records" : latest.units_sold > average * 1.25 ? "Rising" : latest.units_sold < average * 0.75 ? "Falling" : "Steady";
  return {
    name: data.business.name,
    industry: data.business.industry,
    recordsUntil: latest?.date ?? null,
    atRisk,
    product: product.name,
    currentStock: product.current_stock,
    averageDailySales: average,
    daysUntilStockout: stock.daysUntilStockout,
    daysEmpty: stock.shortfallDaysAtStandardLead,
    unitsShort: Math.round(stock.shortfallDaysAtStandardLead * average),
    leadTimes: { urgent: supplier.urgent_lead_time_days, standard: supplier.standard_lead_time_days },
    departments: [
      {
        name: "Sales", level: pace === "Steady" ? "good" : "warning", status: pace, finding: findings.Sales,
        source: "sales_history", daily: records.map(({ date, units_sold }) => ({ date, units: units_sold })), average,
      },
      {
        name: "Stock", level: atRisk ? "critical" : "good", status: atRisk ? "Runs out before standard delivery" : "Covered", finding: findings.Stock,
        source: "product",
        records: [
          ["Stock on hand", `${product.current_stock} bags`],
          ["Average sales", `${oneDecimal(average)} bags a day`],
          ["Stock lasts", `${product.current_stock} ÷ ${oneDecimal(average)} = ${oneDecimal(stock.daysUntilStockout)} days`],
        ],
      },
      {
        name: "Buying", level: inTime.length === 2 ? "good" : inTime.length === 1 ? "warning" : "critical",
        status: inTime.length === 2 ? "Both deliveries arrive in time" : inTime.length === 1 ? `Only ${inTime[0]} delivery arrives in time` : "No delivery arrives in time",
        finding: findings.Buying, source: "supplier and product", note: data.pricing_note,
        records: [
          ["Supplier", supplier.name],
          ["Urgent delivery", `${days(supplier.urgent_lead_time_days)}, ${naira(supplier.urgent_delivery_fee)}`],
          ["Standard delivery", `${days(supplier.standard_lead_time_days)}, ${naira(supplier.standard_delivery_fee)}`],
          ["Estimated price, urgent", `${naira(product.urgent_supplier_unit_cost)} a bag`],
          ["Estimated price, standard", `${naira(product.standard_supplier_unit_cost)} a bag`],
        ],
      },
      {
        name: "Money", level: fits === brief.options.length ? "good" : fits > 0 ? "warning" : "critical",
        status: `${fits} of ${brief.options.length} orders ${fits === 1 ? "fits" : "fit"} the limits`, finding: findings.Money, source: "finance",
        note: "Only you see these amounts. They are not sent to the supplier or to the assistant.",
        records: [
          ["Cash available for restocking", naira(finance.available_cash_for_replenishment)],
          ["Approved buying budget", naira(finance.approved_procurement_budget)],
        ],
      },
    ],
  };
}

function decide(data, stock, request, quote) {
  try {
    checkSupplierQuote(quote, request);
  } catch (error) {
    return { ok: false, reason: error.message };
  }
  // The same engine and the same rules, with the supplier's terms in place of the estimates.
  const type = request.deliveryType;
  const quoted = structuredClone(data);
  quoted.product[`${type}_supplier_unit_cost`] = quote.unitPrice;
  quoted.supplier[`${type}_delivery_fee`] = quote.deliveryFee;
  quoted.supplier[`${type}_lead_time_days`] = quote.leadTimeDays;
  const order = evaluateOrder(quoted, request);
  const brief = buildOperationalBrief(quoted);
  const cash = data.finance.available_cash_for_replenishment;
  const budget = data.finance.approved_procurement_budget;
  const largest = Math.max(0, Math.floor((Math.min(cash, budget) - quote.deliveryFee) / quote.unitPrice));
  const fits = order.affordableByCash && order.withinBudget;
  const lasts = oneDecimal(order.projectedStockoutDay);
  const runsOut = oneDecimal(stock.daysUntilStockout);

  let verdict;
  if (stock.stockoutRisk !== "high") {
    verdict = { suitable: false, title: "You do not need to order yet", text: "Current stock outlasts standard delivery." };
  } else if (order.feasible) {
    verdict = {
      suitable: true, title: "This quote works",
      text: `It arrives on day ${order.leadTimeDays}, before stock runs out on day ${runsOut}, and it fits both limits. Stock would then last until about day ${lasts}.`,
    };
  } else {
    const problems = [];
    if (!order.arrivesBeforeStockout) problems.push(`It arrives on day ${order.leadTimeDays}, but stock runs out on day ${runsOut}.`);
    if (!fits) {
      const over = [!order.affordableByCash && "your cash", !order.withinBudget && "your budget"].filter(Boolean).join(" and ");
      problems.push(`It costs more than ${over} ${over.includes(" and ") ? "allow" : "allows"}.`);
      // Suggest a smaller order only when it would arrive in time.
      if (order.arrivesBeforeStockout) {
        problems.push(largest > 0 ? `At this price, your limits cover up to ${largest} bags.` : "At this price, your limits do not cover even one bag.");
      }
    }
    verdict = { suitable: false, title: "This quote does not solve the problem", text: problems.join(" ") };
  }
  const alternative = verdict.suitable || stock.stockoutRisk !== "high" ? null
    : brief.options.find(({ id }) => id === brief.recommendedOptionId) ?? null;
  return {
    ok: true, ...verdict, request, quote, order, alternative,
    options: compareReplenishmentOptions(quoted),
    recommendedOptionId: brief.recommendedOptionId,
    checks: [
      { label: "Arrives before stock runs out", passed: order.arrivesBeforeStockout, detail: `Day ${order.leadTimeDays}, against day ${runsOut}` },
      { label: "Fits your cash", passed: order.affordableByCash, detail: difference(cash - quote.total) },
      { label: "Fits your budget", passed: order.withinBudget, detail: difference(budget - quote.total) },
    ],
  };
}

export const naira = (value) => `₦${value.toLocaleString("en-NG")}`;
export const days = (value) => `${oneDecimal(value)} ${value === 1 ? "day" : "days"}`;
const difference = (amount) => (amount >= 0 ? `${naira(amount)} left` : `${naira(-amount)} over`);
