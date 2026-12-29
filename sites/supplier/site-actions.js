// Actions for the supplier's own page.
import { quoteAction } from "./quote-action.js";

export function registerActions(actions) {
  actions.register(quoteAction("local-only"));
}
