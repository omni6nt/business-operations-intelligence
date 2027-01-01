// Checks what an agent wants to send to another site before the owner is asked. The agents
// are never given cash or budget amounts. This is a second barrier, for the words around them.

/** The official consent card shows this many characters of a request. */
export const CARD_LIMIT = 140;
const PRIVATE_TOPICS = /\b(cash|budgets?|limits?|afford\w*|balances?|profits?|margins?|sales|bank|stock|run(?:s|ning)? out)\b/i;

/** Why a request must not be sent, or null when the owner may be asked. */
export function requestProblem(text) {
  if (typeof text !== "string" || text.trim() === "") return "it was empty";
  if (text.length > CARD_LIMIT) return "it was too long to show you in full";
  if (PRIVATE_TOPICS.test(text)) return "it mentioned private business information";
  return null;
}

/**
 * Put the check in front of the official consent card, and ask every time.
 *
 * @param {object} engine The engine that the official boot() returns.
 * @param {(reason: string) => void} onBlocked Tells the owner about a blocked request.
 */
export function guardConsent(engine, onBlocked) {
  const showCard = engine.onConsent;
  engine.onConsent = async (info) => {
    const problem = requestProblem(info.requestText);
    if (problem) {
      onBlocked(problem);
      return "decline";
    }
    const decision = await showCard(info);
    // "Always allow" would let later requests skip this check and the card.
    return decision === "always" ? "allow" : decision;
  };
}
