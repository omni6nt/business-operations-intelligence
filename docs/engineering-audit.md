# Engineering audit, 29 December 2026

Audited commit: `7bce224`. Every defect below was reproduced by running the code.

## Decision: one demand figure

The engine calculates daily demand once, from `sales_history`, and every finding and option uses it. `product.average_daily_sales` is only a fallback for when there are no sales records.

Before this, the alert used the records and the options used the stated average. When they disagreed, the brief could say stock lasts 0.8 days and still recommend a one-day delivery as arriving in time.

Following from the same rule:

- A day with no sales counts as zero. A history with no sales at all is refused, because no stockout date can be estimated.
- Option notes are written from the calculated results, not fixed text.
- Nothing is recommended when current stock outlasts standard delivery.

## Open defects

The `src/supplier-client.js` rows are about the HTTP client. The buyer page now uses `src/supplier-agent.js`, which refuses redirects, has time limits and shows the exact request for approval, and `sites/buyer/desk.js` uses the quoted lead time. Both routes now refuse an expiry more than 24 hours away and a malformed reference. Extra fields are ignored, not refused.

| Defect | Where | Effect |
|---|---|---|
| **Fixed 30 December.** The supplier page's own form was refused in production | `sites/supplier/api/quote.js` | Browsers send `Origin` on same-site POST requests, and the supplier's own origin is not on the allowed list, so the form gets a 403 |
| Lead time in a quote is not used | `src/supplier-client.js` | An "urgent" quote with 30-day delivery is assessed as eligible |
| Redirects are followed | `src/supplier-client.js` | The approved request can be passed to a site the owner did not approve |
| No time limit | `src/supplier-client.js` | A silent supplier leaves the owner waiting |
| Quote is returned as received | `src/supplier-client.js` | Extra fields, long text and an expiry in the year 9999 are accepted |
| Approval is only `true`. **Fixed for the buyer page** by `src/approval.js`. The unused HTTP client still takes `true` | `src/supplier-client.js` | Nothing ties the approval to the supplier, product or quantity the owner saw |
| Option sizes and the preferred option are fixed in code | `src/engine.js` | Not yet configurable for another product or business |

The origin list only restricts browsers. Requests with no `Origin` header are answered, and there is no rate limit. That is acceptable for public, fictional prices, but it is not access control.

## Next three tasks, in order

1. **Done on local copies on 30 December, see [agentic-web.md](agentic-web.md).** Make both sites conforming open agentic websites: manifest, network definition, action bridge and the unmodified official runtime. `sites/supplier/lib/quote.js` has no server dependencies, so the supplier's action bridge can call it directly in the browser.
2. **Done for the buyer page on 30 December.** Feed the supplier's quoted price and lead time back into the option comparison, and close the supplier client defects above.
3. **Done on 30 December.** Build the buyer page: sample business, alert, department findings, options, approval, quote, updated decision.
