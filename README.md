# Business Operations Intelligence

A configurable business operations intelligence prototype. The first demonstration uses a fictional supermarket to show how sales, stock, buying and money findings can be combined to investigate an operational problem and compare owner-approved actions.

> **Demonstration only:** all business, product, sales, supplier and finance records are synthetic. This prototype does not place orders or move money.

## Stage 1: deterministic supermarket engine

The sample business has 24 bags of 25 kg rice remaining. Seven sales records average 12 bags per day, giving two days of stock cover. The fictional standard supplier takes four days to deliver.

The engine compares three illustrative choices:

| Option | Quantity | Delivery | Total estimated cost | Assessment |
|---|---:|---:|---:|---|
| Urgent order | 60 bags | 1 day | ₦210,000 | Arrives in time, but exceeds sample cash and budget |
| Smaller urgent order | 30 bags | 1 day | ₦114,000 | Arrives in time and fits sample cash and budget |
| Wait for standard order | 60 bags | 4 days | ₦158,000 | Arrives after projected stockout and exceeds sample budget |

All prices and lead times are illustrative sample data, not market quotes. The engine exposes its inputs and calculations. It does not make a purchase or contact a supplier.

## Run locally

Requires Node.js 20 or newer. No third-party packages or API keys are required.

```bash
npm test
npm run demo
```

## Current scope

- Synthetic supermarket records in `data/sample-supermarket.json`.
- Deterministic sales average and stockout detection.
- Three replenishment scenarios with cost, lead-time, cash, budget and risk fields.
- Four department findings: Sales, Stock, Buying and Money.
- Automated tests for calculations and invalid inputs.

## Not implemented yet

- Browser interface or file uploads.
- Independent supplier website or agent-to-agent quotation exchange.
- AI chat, model-provider integration or autonomous purchasing.
- Live business integrations.

These are intentionally deferred until the calculation engine is tested and its assumptions are agreed.
