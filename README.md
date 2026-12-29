# Business Operations Intelligence

A configurable business operations intelligence prototype. The first demonstration uses a fictional supermarket to show how sales, stock, buying and money findings can be combined to investigate an operational problem and compare owner-approved actions.

> **Demonstration only:** all business, product, sales, supplier and finance records are synthetic. The prototype does not place orders or move money.

## Current demonstration: rice stockout

The sample business has 24 bags of 25 kg rice remaining. Seven sales records average 12 bags per day, giving two days of stock cover. The fictional standard supplier takes four days to deliver.

The deterministic engine compares three choices:

| Option | Quantity | Delivery | Total estimated cost | Assessment |
|---|---:|---:|---:|---|
| Urgent order | 60 bags | 1 day | ₦210,000 | Arrives in time, but exceeds sample cash and budget |
| Smaller urgent order | 30 bags | 1 day | ₦114,000 | Arrives in time and fits sample cash and budget |
| Wait for standard order | 60 bags | 4 days | ₦158,000 | Arrives after projected stockout and exceeds sample budget |

All prices and lead times are illustrative sample data, not market quotes.

## Supplier website: first integration slice

A separate fictional supplier site lives in `sites/supplier`. It has its own static portal and a serverless quotation endpoint. The buyer-side client requires explicit owner approval, sends only SKU, quantity and delivery type, validates the returned quote, and assesses the price against finance limits locally. The supplier never receives the buyer's cash balance or budget.

The quote is synthetic, expires after ten minutes and states `orderPlaced: false`. It does not reserve stock, accept an order, collect payment or promise real delivery.

The independent supplier endpoint and buyer client are implemented; publishing the conforming agent manifest/runtime and deploying both origins remain outstanding.

## Run locally

Requires Node.js 20 or newer. No third-party packages or API keys are required.

```bash
npm test
npm run demo
```

The supplier site can be served with a static host that supports its `api/quote.js` serverless function. Deploy `sites/supplier` as the Vercel project root and configure `BUYER_ORIGIN` to the exact buyer-site origin before enabling cross-origin browser requests.

## Project structure

- `data/sample-supermarket.json` — synthetic sales, stock, supplier and finance records.
- `src/engine.js` — deterministic stockout detection and purchasing scenarios.
- `src/supplier-client.js` — owner-approved cross-origin quote client and local finance assessment.
- `sites/supplier` — independent fictional supplier portal and quote endpoint.
- `tests` and `*.test.js` — automated tests.

## Not implemented yet

- Buyer-facing operations dashboard and file uploads.
- Published supplier agent manifest, network definition, action bridge and unchanged official browser runtime.
- Deployed cross-origin browser journey and conformance checks.
- AI chat or autonomous purchasing.

The core stockout and quotation journey is designed to work without an AI API key. Any AI chat will remain an optional enhancement.
