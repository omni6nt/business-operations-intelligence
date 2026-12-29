import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { calculateAverageDailySales, investigateStockout, compareReplenishmentOptions, buildOperationalBrief, validateBusinessData } from './engine.js';

const data = JSON.parse(await readFile(new URL('../data/sample-supermarket.json', import.meta.url), 'utf8'));

test('sample data is valid and explicitly synthetic', () => {
  assert.equal(validateBusinessData(data), true);
  assert.equal(data.business.demonstration_data, true);
});
test('sales average uses the seven supplied records', () => assert.equal(calculateAverageDailySales(data.sales_history), 12));
test('empty sales history uses the supplied fallback average', () => assert.equal(calculateAverageDailySales([], 12), 12));
test('stock agent detects two days of stock cover and a two-day standard-delivery gap', () => {
  const finding = investigateStockout(data);
  assert.equal(finding.daysUntilStockout, 2);
  assert.equal(finding.standardLeadTimeDays, 4);
  assert.equal(finding.shortfallDaysAtStandardLead, 2);
  assert.equal(finding.stockoutRisk, 'high');
});
test('urgent 30-bag option costs ₦114,000 and meets cash, budget and timing constraints', () => {
  const item = compareReplenishmentOptions(data).find(x => x.id === 'urgent-30');
  assert.equal(item.productCost, 96000);
  assert.equal(item.totalCost, 114000);
  assert.equal(item.affordableByCash, true);
  assert.equal(item.withinBudget, true);
  assert.equal(item.arrivesBeforeStockout, true);
  assert.equal(item.feasible, true);
});
test('smaller urgent option is cheaper but has a smaller buffer', () => {
  const [large, small] = compareReplenishmentOptions(data);
  assert.ok(small.totalCost < large.totalCost);
  assert.ok(small.daysOfCoverAfterArrival < large.daysOfCoverAfterArrival);
  assert.equal(small.feasible, true);
});
test('standard order arrives after stockout and exceeds approved budget', () => {
  const item = compareReplenishmentOptions(data).find(x => x.id === 'standard-60');
  assert.equal(item.totalCost, 158000);
  assert.equal(item.arrivesBeforeStockout, false);
  assert.equal(item.withinBudget, false);
  assert.equal(item.feasible, false);
});
test('brief combines four department findings and recommends a feasible option', () => {
  const brief = buildOperationalBrief(data);
  assert.equal(brief.departmentFindings.length, 4);
  assert.equal(brief.recommendedOptionId, 'urgent-30');
  assert.match(brief.alert.title, /2 days/);
});
test('negative stock is rejected', () => {
  const broken = structuredClone(data);
  broken.product.current_stock = -1;
  assert.throws(() => investigateStockout(broken), /current_stock/);
});
test('zero daily sales is rejected rather than dividing by zero', () => {
  const broken = structuredClone(data);
  broken.product.average_daily_sales = 0;
  assert.throws(() => investigateStockout(broken), /greater than zero/);
});
test('no option is recommended when all options exceed available cash', () => {
  const constrained = structuredClone(data);
  constrained.finance.available_cash_for_replenishment = 1000;
  assert.equal(buildOperationalBrief(constrained).recommendedOptionId, null);
});
