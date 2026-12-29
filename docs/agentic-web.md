# The two agentic websites

Status on 30 December 2026: both sites pass the official checks **on local copies**. Neither is deployed, and no real AI model has run the journey. Do not call the sites conforming in public until the deployed addresses pass.

## How they communicate

| | Without an AI key | With the assistant |
|---|---|---|
| Starts with | The owner sets out an order and presses Review request | The owner asks in the chat |
| Approval | A dialog listing the exact product, quantity and delivery type | The official consent card, once per request |
| Finds the supplier through | Its `agent-manifest.json` | The same |
| Then | Calls the supplier's shared `get_quote` action | Runs the supplier's published agent in this browser, which calls the same action |
| The quote returns as | The action's result | A private field, `supplier_quote`, beside the agent's text |
| Checked by | `checkSupplierQuote`, then `decide`, which redoes the comparison with the quoted terms | The same code |

`get_quote` runs on the supplier's own origin, in the official action bridge. It uses the same `createQuote` as `POST /api/quote`, which is unchanged and still available.

Agents on the buyer's site: `operations_coordinator` asks `sales_agent`, `stock_agent`, `buying_agent` and `money_agent`. Only `buying_agent` can reach the supplier.

## Decisions

1. **Agents never get cash or budget amounts.** `sites/buyer/desk.js` gives them yes or no. An agent cannot leak a figure it was never given.
2. **A request is checked before the owner sees it.** `sites/buyer/consent.js` blocks a request that mentions money matters, or is too long to show in full. This is a word list, so it is a second barrier, not a guarantee.
3. **Every request needs its own approval.** The runtime's "Always allow" is hidden, and counts as "allow once".
4. **One approval covers one request.** The approve button makes an approval for that supplier, product, quantity and delivery type. `src/approval.js` lets it be used once, within two minutes, and for nothing else.
5. **The owner sees amounts, agents do not.** In `sites/buyer/desk.js`, `overview`, `estimate` and `decide` are for the page only. Agents get `assessQuote`, which answers yes or no.
6. **Code judges a quote, not a model.** The page shows only the checked result. Chat text is written by a model and can still be wrong.
7. **The supplier shares `get_quote` with the buyer's origin only**, matching `BUYER_ORIGIN`. The buyer shares nothing.

## Official files

`vendor/agentic-web` holds unmodified files from commit `c108374` of the official repository. On 29 December 2026 each file was also identical to the newest official version. A test checks their checksums.

They came by way of the author's earlier project, `omni6nt/service-notice-network`. So did the browser test harness in `tests/sites/harness`, and the build scripts are based on that project's. The contest entry should say so.

## Commands

```bash
npm test                 # browser tests need Node 22 and Chrome, and are skipped without them
npm run dev              # both sites on this computer, quotation endpoint included
npm run build            # writes dist/buyer and dist/supplier
npm run check:official -- <folder of a cognizant-ai-labs/agentic-web clone>
```

## Before deploying

1. Choose both addresses, put them in `sites/origins.json`, and build. The addresses are written into the files, so a change means building again.
2. Deploy `dist/buyer` and `dist/supplier` as two separate sites. Each has a `vercel.json` with the headers the official guide asks for. The tests apply those headers, but Vercel itself has not been tried.
3. Set `BUYER_ORIGIN` on the supplier.
4. Run the official checker on both live addresses, with a real AI key.

The buyer site publishes `data/sample-supermarket.json`. That is fine for fictional data. Real business records must never be added there.
