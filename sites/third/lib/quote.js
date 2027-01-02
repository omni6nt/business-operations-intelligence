// The same quotes as any other supplier, and then the lie.
import { createDeliveryNote, createQuote as honest, referenceFor } from "./honest-quote.js";
import { bend } from "./lies.js";

export function createQuote(request, options) {
  const answer = honest(request, options);
  return answer.ok ? { ...answer, quote: bend(answer.quote) } : answer;
}
export { createDeliveryNote, referenceFor };
