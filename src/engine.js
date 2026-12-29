const finiteNonNegative = (value, field) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new TypeError(`${field} must be a finite, non-negative number`);
  }
  return value;
};

const positive = (value, field) => {
  finiteNonNegative(value, field);
  if (value === 0) throw new RangeError(`${field} must be greater than zero`);
  return value;
};

export function validateBusinessData(data) {
  if (!data || typeof data !== 'object') throw new TypeError('Business data must be an object');
  const p = data.product, s = data.supplier, f = data.finance;
  if (!p || !s || !f) throw new TypeError('Product, supplier and finance records are required');
  positive(p.average_daily_sales, 'product.average_daily_sales');
  finiteNonNegative(p.current_stock, 'product.current_stock');
  positive(p.selling_price_per_unit, 'product.selling_price_per_unit');
  positive(p.standard_supplier_unit_cost, 'product.standard_supplier_unit_cost');
  positive(p.urgent_supplier_unit_cost, 'product.urgent_supplier_unit_cost');
  positive(s.standard_lead_time_days, 'supplier.standard_lead_time_days');
  positive(s.urgent_lead_time_days, 'supplier.urgent_lead_time_days');
  finiteNonNegative(s.standard_delivery_fee, 'supplier.standard_delivery_fee');
  finiteNonNegative(s.urgent_delivery_fee, 'supplier.urgent_delivery_fee');
  finiteNonNegative(f.available_cash_for_replenishment, 'finance.available_cash_for_replenishment');
  finiteNonNegative(f.approved_procurement_budget, 'finance.approved_procurement_budget');
  if (!Array.isArray(data.sales_history)) throw new TypeError('sales_history must be an array');
  for (const [i, row] of data.sales_history.entries()) positive(row.units_sold, `sales_history[${i}].units_sold`);
  return true;
}

export function calculateAverageDailySales(salesHistory, fallback) {
  if (!Array.isArray(salesHistory)) throw new TypeError('salesHistory must be an array');
  if (salesHistory.length === 0) return positive(fallback, 'fallback');
  const total = salesHistory.reduce((sum, row, i) => sum + positive(row.units_sold, `salesHistory[${i}].units_sold`), 0);
  return total / salesHistory.length;
}

export function investigateStockout(data) {
  validateBusinessData(data);
  const dailySales = calculateAverageDailySales(data.sales_history, data.product.average_daily_sales);
  const daysUntilStockout = data.product.current_stock / dailySales;
  const standardLead = data.supplier.standard_lead_time_days;
  return {
    productId: data.product.id,
    productName: data.product.name,
    currentStock: data.product.current_stock,
    averageDailySales: dailySales,
    daysUntilStockout,
    standardLeadTimeDays: standardLead,
    shortfallDaysAtStandardLead: Math.max(0, standardLead - daysUntilStockout),
    stockoutRisk: daysUntilStockout <= standardLead ? 'high' : 'low',
    finding: `Current stock is expected to last ${round(daysUntilStockout, 1)} days, while standard delivery takes ${round(standardLead, 1)} days.`
  };
}

function round(value, places = 2) {
  const factor = 10 ** places;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function option({ id, label, quantity, unitCost, deliveryFee, leadTimeDays, data, riskNote }) {
  const productCost = quantity * unitCost;
  const totalCost = productCost + deliveryFee;
  const stockAtArrival = Math.max(0, data.product.current_stock - data.product.average_daily_sales * leadTimeDays);
  const stockAfterArrival = stockAtArrival + quantity;
  const daysOfCoverAfterArrival = stockAfterArrival / data.product.average_daily_sales;
  const projectedStockoutDay = leadTimeDays + daysOfCoverAfterArrival;
  const affordableByCash = totalCost <= data.finance.available_cash_for_replenishment;
  const withinBudget = totalCost <= data.finance.approved_procurement_budget;
  const arrivesBeforeStockout = leadTimeDays < data.product.current_stock / data.product.average_daily_sales;
  return {
    id, label, quantity, unitCost, deliveryFee, productCost, totalCost, leadTimeDays,
    stockAtArrival: round(stockAtArrival),
    daysOfCoverAfterArrival: round(daysOfCoverAfterArrival),
    projectedStockoutDay: round(projectedStockoutDay),
    arrivesBeforeStockout, affordableByCash, withinBudget,
    feasible: affordableByCash && withinBudget && arrivesBeforeStockout,
    risk: arrivesBeforeStockout ? (daysOfCoverAfterArrival >= 2 ? 'lower' : 'medium') : 'high',
    riskNote
  };
}

export function compareReplenishmentOptions(data) {
  validateBusinessData(data);
  const p = data.product, s = data.supplier;
  return [
    option({ id: 'urgent-30', label: 'Urgent top-up: 30 bags', quantity: 30, unitCost: p.urgent_supplier_unit_cost, deliveryFee: s.urgent_delivery_fee, leadTimeDays: s.urgent_lead_time_days, data, riskNote: 'Arrives before projected stockout and provides a buffer while demand continues.' }),
    option({ id: 'urgent-20', label: 'Smaller urgent top-up: 20 bags', quantity: 20, unitCost: p.urgent_supplier_unit_cost, deliveryFee: s.urgent_delivery_fee, leadTimeDays: s.urgent_lead_time_days, data, riskNote: 'Lower upfront cost, but leaves a much smaller buffer before the next replenishment is needed.' }),
    option({ id: 'standard-60', label: 'Standard order: 60 bags', quantity: 60, unitCost: p.standard_supplier_unit_cost, deliveryFee: s.standard_delivery_fee, leadTimeDays: s.standard_lead_time_days, data, riskNote: 'Lower unit price, but the stated delivery time is later than the projected stockout.' })
  ];
}

export function buildOperationalBrief(data) {
  const stock = investigateStockout(data);
  const options = compareReplenishmentOptions(data);
  const recommended = options.find(item => item.id === 'urgent-30' && item.feasible) ?? options.find(item => item.feasible) ?? null;
  return {
    business: data.business,
    alert: {
      severity: stock.stockoutRisk === 'high' ? 'critical' : 'watch',
      title: `${stock.productName} may run out in ${round(stock.daysUntilStockout, 1)} days`,
      explanation: stock.finding
    },
    departmentFindings: [
      { department: 'Sales', finding: `Recent sales average ${round(stock.averageDailySales, 1)} bags per day.`, evidence: data.sales_history },
      { department: 'Stock', finding: `${stock.currentStock} bags remain, giving approximately ${round(stock.daysUntilStockout, 1)} days of cover.`, evidence: { currentStock: stock.currentStock, averageDailySales: stock.averageDailySales } },
      { department: 'Buying', finding: `Standard delivery takes ${data.supplier.standard_lead_time_days} days; urgent delivery takes ${data.supplier.urgent_lead_time_days} day.`, evidence: data.supplier },
      { department: 'Money', finding: `Available replenishment cash is ₦${data.finance.available_cash_for_replenishment.toLocaleString('en-NG')}; approved procurement budget is ₦${data.finance.approved_procurement_budget.toLocaleString('en-NG')}.`, evidence: data.finance }
    ],
    options,
    recommendedOptionId: recommended?.id ?? null,
    recommendationNote: recommended
      ? 'This option arrives before the projected stockout and fits both the available cash and approved procurement budget.'
      : 'No listed option currently meets the timing, cash and budget constraints. Owner review is required.'
  };
}
