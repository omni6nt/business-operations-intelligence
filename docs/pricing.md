# Rice prices in the demonstration

**The supplier is fictional and its prices are synthetic.** Nobody sells at these terms. The unit price is set at a published market average so that the example is believable. Checked on 30 December 2026.

## The reference

| | |
|---|---|
| Figure | ₦39,593.75 for a 25 kg bag of imported long-grain rice, average for December 2026 (₦35,812.50 in November) |
| Source | [Legit.ng, 20 December 2026](https://legit.ng/business-economy/industry/1747677-rice-prices-nigeria-rise-december-imported-long-grain-hits-n79555-50kg-bag) |
| Used as | ₦39,600, rounded to the nearest ₦100 |

**Limits of this source.** The article does not say who collected the prices, where, or whether they are retail or wholesale. A real wholesale price could be lower.

## Other reports

| Report | Price |
|---|---|
| [Legit.ng, 26 December 2026](https://www.legit.ng/business-economy/economy/1748729-rice-prices-jump-by-n25000-nigerian-households-cut-food-spending-festive-season/), Lagos markets | Diva 25 kg, ₦50,000. Wholesale rice at Iponri, about ₦80,000 (bag size not stated) |
| [Newscrackers, 17 December 2026](https://newscrackersng.com/christmas-under-pressure-as-rice-prices-rise-across-nigeria/), Benue | 25 kg, ₦30,000 to ₦35,000 |
| [Jumia listing page](https://www.jumia.com.ng/mlp-rice-25kg/), December 2026 | 25 kg, typically ₦28,000 to ₦55,000 |
| [National Bureau of Statistics, March 2026, as reported by The Sun](https://thesun.ng/rice-prices-jump-20-5-as-50kg-hits-₦112000-nbs/) | 50 kg local rice, ₦112,000 |

The official figure is much higher than market reports. [Vanguard](https://www.vanguardngr.com/?p=2875378) found about ₦60,000 for the same kind of bag at the time. It is also nine months old, so it was not used.

## What is invented

- Delivery fees (₦18,000 urgent, ₦8,000 standard) and delivery times (1 and 4 days).
- The supermarket's stock, sales, cash (₦1,500,000) and budget (₦1,250,000).
- That urgent and standard orders have the same unit price. No source gave a premium for urgent orders, so none was made up.

The shop's selling price, ₦50,000, is the Diva price above. The engine requires the field but no result uses it.

## Changing them

| To change | Edit |
|---|---|
| What the supplier quotes and shows | `sites/supplier/lib/pricing.js` |
| The business's own estimates, stock, sales, cash and budget | `data/sample-supermarket.json` |

Then run `npm run build`. The two are separate on purpose: a business's estimate can differ from what its supplier quotes, and the page then redoes its recommendation with the quote. Some tests check the current amounts and need updating with them.
