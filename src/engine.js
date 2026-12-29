const finiteNonNegative = (value, field) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new TypeError(`${field} must be a finite, non-negative number`);
  return value;
};
const positive = (value, field) => {
  finiteNonNegative(value, field);
  if (value === 0) throw new RangeError(`${field} must be greater than zero`);
  return value;
};
export function validateBusinessData(data) {
  if (!data || typeof data !== 'object') throw new TypeError('Business data must be an object');
  const p=data.product,s=data.supplier,f=data.finance;
  if(!p||!s||!f) throw new TypeError('Product, supplier and finance records are required');
  positive(p.average_daily_sales,'product.average_daily_sales');
  finiteNonNegative(p.current_stock,'product.current_stock');
  positive(p.selling_price_per_unit,'product.selling_price_per_unit');
  positive(p.standard_supplier_unit_cost,'product.standard_supplier_unit_cost');
  positive(p.urgent_supplier_unit_cost,'product.urgent_supplier_unit_cost');
  positive(s.standard_lead_time_days,'supplier.standard_lead_time_days');
  positive(s.urgent_lead_time_days,'supplier.urgent_lead_time_days');
  finiteNonNegative(s.standard_delivery_fee,'supplier.standard_delivery_fee');
  finiteNonNegative(s.urgent_delivery_fee,'supplier.urgent_delivery_fee');
  finiteNonNegative(f.available_cash_for_replenishment,'finance.available_cash_for_replenishment');
  finiteNonNegative(f.approved_procurement_budget,'finance.approved_procurement_budget');
  if(!Array.isArray(data.sales_history)) throw new TypeError('sales_history must be an array');
  for(const [i,row] of data.sales_history.entries()) finiteNonNegative(row.units_sold,`sales_history[${i}].units_sold`);
  return true;
}
export function calculateAverageDailySales(salesHistory,fallback) {
  if(!Array.isArray(salesHistory)) throw new TypeError('salesHistory must be an array');
  if(salesHistory.length===0) return positive(fallback,'fallback');
  return salesHistory.reduce((sum,row,i)=>sum+finiteNonNegative(row.units_sold,`salesHistory[${i}].units_sold`),0)/salesHistory.length;
}
// The one demand figure for the whole brief. Every finding and option must use it, so they cannot contradict each other.
function demandPerDay(data) {
  const demand=calculateAverageDailySales(data.sales_history,data.product.average_daily_sales);
  if(demand===0) throw new RangeError('sales_history shows no sales, so a stockout date cannot be estimated');
  return demand;
}
const round=(value,places=2)=>Math.round((value+Number.EPSILON)*10**places)/10**places;
export function investigateStockout(data) {
  validateBusinessData(data);
  const dailySales=demandPerDay(data);
  const daysUntilStockout=data.product.current_stock/dailySales;
  const standardLead=data.supplier.standard_lead_time_days;
  return {productId:data.product.id,productName:data.product.name,currentStock:data.product.current_stock,averageDailySales:dailySales,daysUntilStockout,standardLeadTimeDays:standardLead,shortfallDaysAtStandardLead:Math.max(0,standardLead-daysUntilStockout),stockoutRisk:daysUntilStockout<=standardLead?'high':'low',finding:`Current stock is expected to last ${round(daysUntilStockout,1)} days, while standard delivery takes ${round(standardLead,1)} days.`};
}
function describeOption({arrivesBeforeStockout,affordableByCash,withinBudget}) {
  const timing=arrivesBeforeStockout?'Arrives before the projected stockout':'Does not arrive before the projected stockout';
  const limits=[!affordableByCash&&'the available cash',!withinBudget&&'the approved budget'].filter(Boolean);
  if(!limits.length) return `${timing} ${arrivesBeforeStockout?'and':'but'} fits the available cash and approved budget.`;
  return `${timing} ${arrivesBeforeStockout?'but':'and'} exceeds ${limits.join(' and ')}.`;
}
function option({id,label,quantity,unitCost,deliveryFee,leadTimeDays,data,dailySales}) {
  const productCost=quantity*unitCost,totalCost=productCost+deliveryFee;
  const stockAtArrival=Math.max(0,data.product.current_stock-dailySales*leadTimeDays);
  const stockAfterArrival=stockAtArrival+quantity;
  const daysOfCoverAfterArrival=stockAfterArrival/dailySales;
  const projectedStockoutDay=leadTimeDays+daysOfCoverAfterArrival;
  const affordableByCash=totalCost<=data.finance.available_cash_for_replenishment;
  const withinBudget=totalCost<=data.finance.approved_procurement_budget;
  const arrivesBeforeStockout=leadTimeDays<data.product.current_stock/dailySales;
  return {id,label,quantity,unitCost,deliveryFee,productCost,totalCost,leadTimeDays,stockAtArrival:round(stockAtArrival),daysOfCoverAfterArrival:round(daysOfCoverAfterArrival),projectedStockoutDay:round(projectedStockoutDay),arrivesBeforeStockout,affordableByCash,withinBudget,feasible:affordableByCash&&withinBudget&&arrivesBeforeStockout,risk:!arrivesBeforeStockout?'high':daysOfCoverAfterArrival>=2?'lower':'medium',riskNote:describeOption({arrivesBeforeStockout,affordableByCash,withinBudget})};
}
export function compareReplenishmentOptions(data) {
  validateBusinessData(data);
  const p=data.product,s=data.supplier,dailySales=demandPerDay(data);
  return [
    option({id:'urgent-60',label:'Urgent order: 60 bags',quantity:60,unitCost:p.urgent_supplier_unit_cost,deliveryFee:s.urgent_delivery_fee,leadTimeDays:s.urgent_lead_time_days,data,dailySales}),
    option({id:'urgent-30',label:'Smaller urgent order: 30 bags',quantity:30,unitCost:p.urgent_supplier_unit_cost,deliveryFee:s.urgent_delivery_fee,leadTimeDays:s.urgent_lead_time_days,data,dailySales}),
    option({id:'standard-60',label:'Wait for standard order: 60 bags',quantity:60,unitCost:p.standard_supplier_unit_cost,deliveryFee:s.standard_delivery_fee,leadTimeDays:s.standard_lead_time_days,data,dailySales})
  ];
}
/** Evaluate one order of any size, with the same rules as the listed options. */
export function evaluateOrder(data,{quantity,deliveryType}) {
  validateBusinessData(data);
  if(!Number.isSafeInteger(quantity)||quantity<1) throw new RangeError('quantity must be a whole number of at least 1');
  if(!['urgent','standard'].includes(deliveryType)) throw new TypeError('deliveryType must be urgent or standard');
  return option({id:`${deliveryType}-${quantity}`,label:`${deliveryType==='urgent'?'Urgent':'Standard'} order: ${quantity} bags`,quantity,unitCost:data.product[`${deliveryType}_supplier_unit_cost`],deliveryFee:data.supplier[`${deliveryType}_delivery_fee`],leadTimeDays:data.supplier[`${deliveryType}_lead_time_days`],data,dailySales:demandPerDay(data)});
}
export function buildOperationalBrief(data) {
  const stock=investigateStockout(data),options=compareReplenishmentOptions(data);
  const atRisk=stock.stockoutRisk==='high';
  const recommended=!atRisk?null:options.find(item=>item.id==='urgent-30'&&item.feasible)??options.find(item=>item.feasible)??null;
  return {business:data.business,alert:{severity:atRisk?'critical':'watch',title:`${stock.productName} may run out in ${round(stock.daysUntilStockout,1)} days`,explanation:stock.finding},departmentFindings:[
    {department:'Sales',finding:`Recent sales average ${round(stock.averageDailySales,1)} bags per day.`,evidence:data.sales_history},
    {department:'Stock',finding:`${stock.currentStock} bags remain, giving approximately ${round(stock.daysUntilStockout,1)} days of cover.`,evidence:{currentStock:stock.currentStock,averageDailySales:stock.averageDailySales}},
    {department:'Buying',finding:`Standard delivery takes ${data.supplier.standard_lead_time_days} days; urgent delivery takes ${data.supplier.urgent_lead_time_days} day.`,evidence:data.supplier},
    {department:'Money',finding:`Available replenishment cash is ₦${data.finance.available_cash_for_replenishment.toLocaleString('en-NG')}; approved procurement budget is ₦${data.finance.approved_procurement_budget.toLocaleString('en-NG')}.`,evidence:data.finance}
  ],options,recommendedOptionId:recommended?.id??null,recommendationNote:!atRisk?'Current stock outlasts standard delivery, so no order is needed yet.':recommended?'This option arrives before the projected stockout and fits both the available cash and approved procurement budget.':'No listed option currently meets the timing, cash and budget constraints. Owner review is required.'};
}
