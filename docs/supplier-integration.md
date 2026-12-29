# Supplier integration — Stage 2

## Purpose

The supermarket can request a quotation from a separately hosted fictional supplier website. This is a cross-origin HTTP capability, not a local calculation disguised as a supplier response.

## Data sent to supplier

The buyer client sends exactly three fields:

- `sku`
- `quantity`
- `deliveryType` (`urgent` or `standard`)

It does **not** send cash balance, approved budget, sales history, margin, profit, customer records or internal department findings. The buyer-side client requires an explicit owner-approval flag before making the request.

## Supplier-owned quote

The supplier endpoint independently calculates unit price, subtotal, delivery fee, total and lead time from its own pricing configuration. The buyer checks that the quote matches the approved SKU, quantity and delivery type and that its arithmetic reconciles.

The quote is synthetic, expires after ten minutes and explicitly states `orderPlaced: false`. It does not reserve stock, accept an order, collect payment or promise real delivery.

## Origin security

In production, set `BUYER_ORIGIN` on the supplier deployment to the exact buyer-site origin (or a comma-separated list of exact origins). With no configured production origin, cross-origin browser requests are denied. Local development permits only the listed localhost origins.

The supplier's own page is also allowed. The endpoint recognises it because the browser's `Origin` matches the `Host` that was asked, over HTTPS (or HTTP on this computer). Page code cannot change either header. No other origin is accepted.

The API accepts POST only (plus OPTIONS preflight), validates a small allowlist of request keys, and refuses unknown fields. Do not widen CORS to `*` for this private quotation flow.

## Deployment layout

Run `npm run build`, then deploy `dist/supplier` as its own Vercel project root. Its static page is the supplier's independent origin and `api/quote.js` is its serverless quote endpoint. Deploy the buyer separately; configure the buyer's exact production origin in the supplier project's `BUYER_ORIGIN` environment variable before testing cross-origin requests.

## Remaining work

- Publish and test the supplier site on HTTPS.
- Run end-to-end browser tests against the two deployed origins.
