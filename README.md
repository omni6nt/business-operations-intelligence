# Business Operations Intelligence

A configurable business operations intelligence prototype. The first demonstration uses a fictional supermarket to show how sales, stock, buying and money findings can be combined to investigate an operational problem and compare owner-approved actions.

> **Demonstration only:** all business, product, sales, supplier and finance records are synthetic. The prototype does not place orders or move money.

## Current demonstration: rice stockout

The sample business has 24 bags of 25 kg rice remaining. Seven sales records average 12 bags per day, giving two days of stock cover. The fictional standard supplier takes four days to deliver.

The deterministic engine compares three choices:

| Option | Quantity | Delivery | Total estimated cost | Assessment |
|---|---:|---:|---:|---|
| Urgent order | 60 bags | 1 day | ₦2,394,000 | Arrives in time, but exceeds sample cash and budget |
| Smaller urgent order | 30 bags | 1 day | ₦1,206,000 | Arrives in time and fits sample cash and budget |
| Wait for standard order | 60 bags | 4 days | ₦2,384,000 | Arrives after projected stockout and exceeds sample cash and budget |

All terms are synthetic, not market quotes. The unit price is set at a published December 2026 average. See [docs/pricing.md](docs/pricing.md).

## The owner's journey

No AI key is needed for any of this.

1. **Try sample business** opens a fictional supermarket.
2. The page shows the problem, a chart of the shelf emptying, and what Sales, Stock, Buying and Money found. Each finding opens to the records behind it.
3. Three orders are compared side by side.
4. The owner sets out a supplier, product, quantity and delivery type, and reviews the exact request.
5. Only after approval does the page contact the supplier's website. One approval covers one request.
6. The supplier's quote comes back with its expiry. The page redoes the comparison with the quoted terms and says whether the quote works.

The page cannot place an order or make a payment.

## Supplier website: first integration slice

A separate fictional supplier site lives in `sites/supplier`. It has its own static portal and a serverless quotation endpoint. The buyer-side client requires explicit owner approval, sends only SKU, quantity and delivery type, validates the returned quote, and assesses the price against finance limits locally. The supplier never receives the buyer's cash balance or budget.

The quote is synthetic, expires after ten minutes and states `orderPlaced: false`. It does not reserve stock, accept an order, collect payment or promise real delivery.

Both sites are also built as open agentic websites, using the unmodified official runtime. The owner can get a quote from the supplier's published agent action with one approval and no AI key, or ask the optional assistant. Both pass the official checks on local copies. They are not deployed yet. See [docs/agentic-web.md](docs/agentic-web.md).

## The operations page

`operations.html` runs the detection engine on either sample company. Visitors switch company, open the evidence behind each finding, and add records. Each new record runs every rule again. The page knows no company by name: adding one means adding a file to `companies` and its name to `companies/index.json`.

Each finding can then be followed to a proven fix: investigate, compare responses, approve one exact response, assign it, record what was done, and check new records. Only the rule can resolve a problem. A failed check reopens it and keeps the history. See [docs/problem-to-fix.md](docs/problem-to-fix.md).

The supplier journey above is the earlier demonstration. It still runs on `src/engine.js` and its own sample figures, and so does the optional assistant.

## Run locally

Requires Node.js 20 or newer. No third-party packages or API keys are required.

```bash
npm test
npm run demo
npm run dev      # both websites, at http://localhost:8201 and http://127.0.0.1:8202
```

`npm run build` writes both sites to `dist/`. The supplier's `api/quote.js` needs a host that runs serverless functions. Deploy `dist/supplier` as the Vercel project root and configure `BUYER_ORIGIN` to the exact buyer-site origin before enabling cross-origin browser requests.

## Project structure

- `data/sample-supermarket.json` — synthetic sales, stock, supplier and finance records.
- `src/engine.js` — deterministic stockout detection and purchasing scenarios.
- `src/core` — detection engine that follows a company's own rules. See [docs/detection-engine.md](docs/detection-engine.md). 
- `src/session.js` — one visitor's records, clock and steps for one company.
- `src/workflow.js` — the path from a finding to a proven fix.
- `companies` — two sample companies, as setup and records only. `index.json` lists them.
- `src/supplier-client.js` — owner-approved cross-origin quote client and local finance assessment.
- `src/approval.js` — an owner's approval of one exact request, used once.
- `src/supplier-agent.js` — owner-approved quote through the supplier's published agent action.
- `sites/buyer` — the business's page, its agents and what they may read.
- `sites/supplier` — independent fictional supplier portal, quote endpoint and quotation agent.
- `scripts` — site build, local server and official checks.
- `vendor/agentic-web` — unmodified official runtime and build tools.
- `tests` and `*.test.js` — automated tests.

## Not implemented yet

- Uploads of a business's own files.
- Deployment, and conformance checks on the deployed addresses.
- A run with a real AI model.
- Autonomous purchasing, which is not planned.

The core stockout and quotation journey is designed to work without an AI API key. Any AI chat will remain an optional enhancement.
