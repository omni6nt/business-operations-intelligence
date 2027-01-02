// Actions shared with other agent sites. They run in a hidden frame on the supplier's origin.
// Only the listed buyer may use them, the same rule as BUYER_ORIGIN for POST /api/quote.
import { deliveryNoteAction, productsAction, quoteAction } from "../quote-action.js";

export function registerActions(actions) {
  actions.register(quoteAction("bridge", ["{{origin_buyer}}"]));
  actions.register(deliveryNoteAction(["{{origin_buyer}}"]));
  actions.register(productsAction(["{{origin_buyer}}"]));
}
