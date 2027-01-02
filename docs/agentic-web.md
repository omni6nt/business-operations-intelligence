# The agentic websites

All four sites pass the official Stage 1 checks on local copies. Run them on the live addresses after publishing.

| | Countersign | Harbour Wholesale (fictional) | Oakmere Foods (fictional) |
|---|---|---|---|
| Network | `countersign` | `harbour_wholesale` | `oakmere_foods` |
| Agents | `floor_lead`, `investigator`, `fixer`, `supplier_price` | `quotation_agent` | `sales_desk` |
| Calls | Both suppliers, and any that the owner adds, after the visitor agrees to each request | Its agents call nobody. Its page calls `check_operations` when a visitor presses the button | Nobody |
| Shares | `check_operations`, with every site | `get_quote`, `get_delivery_note` and `list_products`, with Countersign only | The same two |
| Pays for AI | Itself when it has a key, otherwise the visitor connects their own account | The same | The same |

The fourth site, Slippery Sam's (`slippery_sams`), is a test supplier built like Oakmere Foods, except that its quotes are wrong on purpose. Countersign does not list it. An owner adds it by its address, like any other.

## Meeting a site it did not know

An owner can add a supplier by its address. [The format](supplier-format.md) says what the site must share.

1. The page reads the site's manifest and its `list_products` action, and shows its name, address and products. Nothing about the shop is sent.
2. When the owner agrees, the address is saved with that one product, and marked as confirmed on that device.
3. The agents reach it through the official runtime's link slots (`linked_supplier`, `second_linked_supplier`). The page fills a slot, and allows that one origin, only when an agent reads the problem that the supplier belongs to. The peer policy stays closed. The chat never asks for an address, because an agent could be talked into one.
4. A request to any host that is not one of this company's suppliers is stopped before a card is shown.

A supplier's actions run in a hidden frame on its own origin, so the page's `frame-src` allows HTTPS sites. Only this site's own scripts run on the page (`script-src 'self'`), and they open a frame only for an address that the owner gave.

## What the agents can do

| Action | Effect |
|---|---|
| `read_floor`, `read_problem`, `compare_fixes` | Read the session that the page shows |
| `show_problem` | Opens a problem on the reader's screen |
| `use_quote` | Puts each supplier's checked quote beside the fix it prices |

There is no action for choosing, approving, assigning, recording or closing. An agent that wants to has nothing to call.

## Decisions

1. **One session.** Agents, buttons and quick answers read the same `Session`, so they cannot disagree.
2. **Agents never get private amounts.** They learn whether a fix fits the company's limits, not what the limits, cash or budget spending are. An agent cannot leak a figure it was never given.
3. **A request is checked before the person sees it.** `consent.js` blocks a request that mentions private matters or is too long to show in full. It is a word list, so it is a second barrier, not a guarantee.
4. **Every request to another site needs its own yes.** The runtime's "Always allow" counts as "allow once".
5. **Code judges a quote, not a model.** Each supplier's exact quote travels in its own private field beside the agent's words. `src/core/quote.js` checks it, and the rules then compare the offers. The cheapest one is not suggested when it would arrive too late.
6. **The suppliers work without AI.** The button that asks for prices finds each supplier through its `agent-manifest.json` and calls its shared action. One card shows every exact request and where it goes, and each request then has its own approval, for three fields. If one supplier does not answer, the other one's price still counts. The delivery note works the same way, with one field. Agents do not get that one: a delivery is checked against a count, not in a chat.
7. **Code reads every AI answer before the owner does.** `src/core/check-answer.js` compares each sentence with the records. One with a figure, date or code that they do not hold is left out, and so is one that says something was approved, ordered, delivered or solved when the session holds no such step. The answer says how many were left out. It checks figures and claims of action, not wording. It is a list of patterns, so a new wording can still get through: nothing is ever approved by the words of a model, because no action exists for it. It was added after a real model turned "lasts 3.5 days" into "about a month".

## Official files

`vendor/agentic-web` holds unmodified files from commit `c108374` of the official repository. A test checks their checksums. They came by way of the author's earlier project, `omni6nt/service-notice-network`, as did the browser test harness in `tests/sites/harness` and the first version of the build script.

## Commands

```bash
npm test                 # browser tests need Node 22 and Chrome, and are skipped without them
npm run dev              # all four sites on this computer
npm run check:official -- <folder of a cognizant-ai-labs/agentic-web clone>
npm run check:official -- <the same folder> --own-key   # as published without AI credit
```
