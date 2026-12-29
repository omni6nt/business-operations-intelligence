import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {calculateAverageDailySales,investigateStockout,compareReplenishmentOptions,buildOperationalBrief,evaluateOrder,validateBusinessData} from './engine.js';
const data=JSON.parse(await readFile(new URL('../data/sample-supermarket.json',import.meta.url),'utf8'));
test('sample data is valid and explicitly synthetic',()=>{assert.equal(validateBusinessData(data),true);assert.equal(data.business.demonstration_data,true);});
test('sales average uses the seven supplied records',()=>assert.equal(calculateAverageDailySales(data.sales_history),12));
test('empty sales history uses the supplied fallback average',()=>assert.equal(calculateAverageDailySales([],12),12));
test('stock agent detects two days of stock cover and a two-day standard-delivery gap',()=>{const f=investigateStockout(data);assert.equal(f.daysUntilStockout,2);assert.equal(f.standardLeadTimeDays,4);assert.equal(f.shortfallDaysAtStandardLead,2);assert.equal(f.stockoutRisk,'high');});
test('urgent 60-bag option is too expensive for cash and budget',()=>{const x=compareReplenishmentOptions(data).find(v=>v.id==='urgent-60');assert.equal(x.totalCost,2394000);assert.equal(x.arrivesBeforeStockout,true);assert.equal(x.affordableByCash,false);assert.equal(x.withinBudget,false);assert.equal(x.feasible,false);});
test('smaller urgent 30-bag option costs ₦1,206,000 and meets constraints',()=>{const x=compareReplenishmentOptions(data).find(v=>v.id==='urgent-30');assert.equal(x.productCost,1188000);assert.equal(x.totalCost,1206000);assert.equal(x.affordableByCash,true);assert.equal(x.withinBudget,true);assert.equal(x.arrivesBeforeStockout,true);assert.equal(x.feasible,true);});
test('standard order arrives after stockout and exceeds approved budget',()=>{const x=compareReplenishmentOptions(data).find(v=>v.id==='standard-60');assert.equal(x.totalCost,2384000);assert.equal(x.arrivesBeforeStockout,false);assert.equal(x.withinBudget,false);assert.equal(x.feasible,false);});
test('brief combines four department findings and recommends feasible urgent option',()=>{const b=buildOperationalBrief(data);assert.equal(b.departmentFindings.length,4);assert.equal(b.recommendedOptionId,'urgent-30');assert.match(b.alert.title,/2 days/);});
test('negative stock is rejected',()=>{const b=structuredClone(data);b.product.current_stock=-1;assert.throws(()=>investigateStockout(b),/current_stock/);});
test('zero daily sales is rejected rather than dividing by zero',()=>{const b=structuredClone(data);b.product.average_daily_sales=0;assert.throws(()=>investigateStockout(b),/greater than zero/);});
test('no option is recommended when all options exceed available cash',()=>{const b=structuredClone(data);b.finance.available_cash_for_replenishment=1000;assert.equal(buildOperationalBrief(b).recommendedOptionId,null);});
test('a day with no sales counts as zero instead of stopping the investigation',()=>{const b=structuredClone(data);b.sales_history[0].units_sold=0;assert.equal(calculateAverageDailySales(b.sales_history),74/7);assert.equal(buildOperationalBrief(b).recommendedOptionId,'urgent-30');});
test('a history with no sales at all is refused with a clear reason',()=>{const b=structuredClone(data);b.sales_history.forEach(r=>{r.units_sold=0;});assert.throws(()=>buildOperationalBrief(b),/no sales/);});
test('options use the recorded sales, not a stale stated average',()=>{
  const b=structuredClone(data);b.sales_history.forEach(r=>{r.units_sold=30;}); // 24 bags last 0.8 days; the stated average still says 12 a day
  const brief=buildOperationalBrief(b),urgent=brief.options.find(v=>v.id==='urgent-30');
  assert.equal(investigateStockout(b).daysUntilStockout,0.8);
  assert.equal(urgent.arrivesBeforeStockout,false);assert.equal(urgent.stockAtArrival,0);assert.equal(urgent.daysOfCoverAfterArrival,1);
  assert.equal(brief.recommendedOptionId,null);
});
test('the stated average cannot change the options when sales records exist',()=>{
  const b=structuredClone(data);b.product.average_daily_sales=999;
  assert.deepEqual(compareReplenishmentOptions(b),compareReplenishmentOptions(data));
});
test('option notes describe the numbers they sit beside',()=>{
  const note=(d,id)=>compareReplenishmentOptions(d).find(v=>v.id===id).riskNote;
  assert.match(note(data,'urgent-60'),/exceeds the available cash and the approved budget/);
  assert.match(note(data,'urgent-30'),/arrives before.*fits/i);
  assert.match(note(data,'standard-60'),/does not arrive before/i);
  const rich=structuredClone(data);rich.finance={available_cash_for_replenishment:9e6,approved_procurement_budget:9e6};
  assert.doesNotMatch(note(rich,'urgent-60'),/exceeds/);
  const cashOnly=structuredClone(data);cashOnly.finance.available_cash_for_replenishment=1000;
  assert.match(note(cashOnly,'urgent-30'),/exceeds the available cash\./);
});
test('no order is recommended when stock outlasts standard delivery',()=>{
  const b=structuredClone(data);b.product.current_stock=1000;const brief=buildOperationalBrief(b);
  assert.equal(brief.alert.severity,'watch');assert.equal(brief.recommendedOptionId,null);assert.match(brief.recommendationNote,/no order is needed yet/i);
});
test('an order of any size is evaluated by the same rules as the listed options',()=>{
  const {label,...listed}=compareReplenishmentOptions(data).find(v=>v.id==='urgent-30'),{label:_,...single}=evaluateOrder(data,{quantity:30,deliveryType:'urgent'});
  assert.deepEqual(single,listed);
  assert.equal(evaluateOrder(data,{quantity:32,deliveryType:'urgent'}).withinBudget,false);
  for(const quantity of [0,1.5,-1,'30']) assert.throws(()=>evaluateOrder(data,{quantity,deliveryType:'urgent'}),/whole number/);
  assert.throws(()=>evaluateOrder(data,{quantity:30,deliveryType:'overnight'}),/urgent or standard/);
});
