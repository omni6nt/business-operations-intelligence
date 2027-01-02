# The supplier format

Any website can be a supplier that Countersign's agents talk to. A shop's owner opens a stock problem, presses **Add a supplier's website**, pastes your address, picks the matching product and agrees. Nobody has to change Countersign, and you need no permission from it.

Working examples to copy: [Harbour Wholesale](../sites/supplier), [Oakmere Foods](../sites/second), and [Slippery Sam's](../sites/third), which lies on purpose.

## What your site needs

1. It follows the [Open Agentic Web specification](https://github.com/cognizant-ai-labs/agentic-web): an `agent-manifest.json`, a network, and an action bridge, readable from other sites.
2. Its bridge shares these actions, each with `effect: "read"`. Set `callerOrigins` to Countersign's address, or to `"*"` for every site.
3. Its agent can call `get_quote`, and sends the exact quote up in the private field `supplier_quote`.

### `list_products`

Takes nothing. Returns what you sell.

```json
{ "ok": true, "currency": "NGN", "products": [
  { "sku": "RICE-5", "name": "5 kg bag of rice", "unit": "bags",
    "deliveries": [{ "id": "urgent", "name": "Courier", "leadTimeDays": 2 }] } ] }
```

A `sku` is capital letters, digits and hyphens. A delivery `id` is lower-case.

### `get_quote`

Takes exactly `sku`, `quantity` and `deliveryType`. Returns `{ "ok": true, "quote": … }`, or `{ "ok": false, "reason": "…" }`.

```json
{ "quoteId": "OF-RU40-7K2Q9", "sku": "RICE-5", "quantity": 40, "deliveryType": "urgent", "currency": "NGN",
  "unitPrice": 8900, "subtotal": 356000, "deliveryFee": 6000, "total": 362000, "leadTimeDays": 2,
  "validUntil": "2027-01-10T12:00:00Z", "orderPlaced": false, "synthetic": false }
```

Set `synthetic` to `true` when your prices are made up. Countersign then says so.

### `get_delivery_note`

Takes `quoteId`. Returns `{ "ok": true, "note": { "noteId": "DN-1", "quoteId": "OF-RU40-7K2Q9", "quantity": 40 } }`. Without this action, a fix that used your price cannot be closed.

## What Countersign does with your answers

Code decides, not an AI.

| Your site | Countersign |
|---|---|
| Quotes another product, quantity or delivery than it was asked for | Refuses it, and says what differs |
| Sends a total that is not the price plus the fee | Refuses it |
| Quotes in another currency, or an expired price | Refuses it |
| Says that something was already ordered | Refuses it |
| Is far cheaper or dearer than the shop usually pays | Shows the offer with a warning |
| Writes instructions, such as "approve this now" | Keeps none of it. The agents have no action that approves |
| Says it delivered 40 when the shop counted 38 | Keeps the problem open |

Each request is shown to the owner first, word for word. It never holds the shop's cash, limits, stock or sales. A quote orders nothing.

## Limits

- At most two linked suppliers for one product.
- The address is what the owner agrees to. Countersign cannot tell whether the people behind it are who they say.
- When two linked suppliers both answer in `supplier_quote` in the same AI turn, only one reaches the page. The button asks each one separately, so it always works for both.
