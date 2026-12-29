import { readFile } from 'node:fs/promises';
import { buildOperationalBrief } from './engine.js';

const data = JSON.parse(await readFile(new URL('../data/sample-supermarket.json', import.meta.url), 'utf8'));
const brief = buildOperationalBrief(data);
console.log(`${brief.business.name} — ${brief.alert.title}`);
console.log(brief.alert.explanation);
console.log('\nReplenishment options:');
for (const item of brief.options) {
  console.log(`- ${item.label}: ₦${item.totalCost.toLocaleString('en-NG')} total; ${item.leadTimeDays} day(s) delivery; ${item.feasible ? 'within constraints' : 'constraint warning'}; ${item.risk} risk.`);
}
console.log(`\nRecommended: ${brief.recommendedOptionId ?? 'none'}`);
