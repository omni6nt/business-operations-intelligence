// Shared with every agentic site. It is stateless and sees only what the caller sends.
import { checkAction } from "../check-action.js";

export function registerActions(actions) {
  actions.register(checkAction("bridge", ["*"]));
}
