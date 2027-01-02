// What can be done about a finding, and whether it worked. Every verdict comes from detect().
import { RULE_TYPES } from "./company.js";
import { detect } from "./detect.js";
import { entriesAbout } from "./entries.js";
import { DAY } from "./values.js";

const parts = (company, id) => {
  const rule = company.rules.find((entry) => entry.id === id);
  return { company, rule, item: company.items.find((entry) => entry.id === rule.item), type: RULE_TYPES[rule.type] };
};

/** How a finding was worked out. */
export function explain(company, finding) {
  const { type, ...context } = parts(company, finding.rule);
  return type.explain(finding, context);
}

/**
 * The responses to compare for a finding. At most one is suggested.
 * @param committed cash already promised to other responses
 * @param quotes a supplier's quotes, by response id
 */
export function responsesTo({ company, entries, now, finding, committed = 0, quotes = {} }) {
  const { type, ...context } = parts(company, finding.rule);
  return type.responses({ ...context, entries, now, result: finding, committed, quotes });
}

/** Everyone that sells an item and has a website to ask, the company's usual one first. */
export const sellersOf = (item) => [item.supplier, ...(item.alsoSoldBy ?? [])].filter(Boolean);

/** The exact request one supplier can price, or null when it cannot. Without an id, it is the usual one. */
export function quoteRequest(company, ruleId, response, supplierId) {
  const sellers = sellersOf(parts(company, ruleId).item);
  const seller = supplierId ? sellers.find(({ id }) => id === supplierId) : sellers[0];
  // A supplier that the owner linked has its own names for its deliveries.
  return response.kind === "order" && seller ? { sku: seller.sku, quantity: response.quantity, deliveryType: seller.delivery ?? response.delivery, currency: company.currency } : null;
}
/** Where a supplier's quote is kept: the usual one replaces the estimate, and each other one is a fix of its own. */
export const quoteKey = (company, ruleId, response, supplierId) => {
  const { item } = parts(company, ruleId);
  const option = response.option ?? response.id;
  return !supplierId || supplierId === item.supplier?.id ? option : `${option}-from-${supplierId}`;
};

/** The ways things can go that a simulation can show: true as planned, false badly, and any of the rule's own. */
export const waysFor = (company, ruleId, response) => [true, false, ...(parts(company, ruleId).type.ways?.(response) ?? [])];

/** Simulated records for what follows an action, and for everything else meanwhile. */
export function simulate({ company, rule: ruleId, response, works, entries, now, results, busy, missing }) {
  const { type, ...context } = parts(company, ruleId);
  const resultOf = (id) => results.find(({ rule }) => rule === id);
  const made = type.simulate({ ...context, response, works, now, missing, result: resultOf(ruleId) });
  const until = Math.max(...made.map(({ at }) => at));
  // Nothing is made up about another problem that is waiting for its own proof.
  const others = results.filter(({ rule }) => rule !== ruleId && !busy.includes(rule)).flatMap((result) => {
    const { type: other, ...about } = parts(company, result.rule);
    return other.idle({ ...about, from: now, until, entries, result });
  });
  return [...others, ...made].sort((a, b) => a.at - b.at);
}

/**
 * Did the action work?
 * @param added ids of the records added after the action was recorded
 * @param since when the action was done. Older records are never proof, whenever they were added
 * @param claim what the supplier says it delivered, as { supplier, quantity }, when it was asked
 * @returns {{ outcome: "waiting" | "passed" | "failed", required: object[], reason: string, evidence: string[] }}
 */
export function checkOutcome({ company, rule: ruleId, response, entries, added, since, now, claim = null }) {
  const { type, ...context } = parts(company, ruleId);
  const after = entriesAbout(entries, context.item.id, { until: now }).filter(({ id, at }) => added.includes(id) && Date.parse(at) > since);
  const { measured, required, judge = entries, gap = null, missing = 0 } = type.proof({ ...context, response, after, entries, since, now, claim });
  const result = detect({ company, entries: judge, now }).results.find(({ rule }) => rule === ruleId);
  const allMet = required.every(({ met }) => met);
  const due = now >= since + response.days * DAY;
  const answer = (outcome, reason) => ({ outcome, required, reason, missing, evidence: after.map(({ id }) => id) });

  if (!measured) return answer("waiting", "New records are needed before anyone can tell.");
  // A failure counts once everything has arrived, or was due to.
  if (result.state === "fails") return allMet || due ? answer("failed", result.reason) : answer("waiting", "The rule still fails, but the response is not due to finish yet.");
  if (result.state !== "passes") return answer("waiting", result.reason);
  return allMet ? answer("passed", result.reason) : answer("waiting", gap ?? "The rule passes, but the records do not show that the approved response did it.");
}

/** Whether the company's usual supplier has a website to ask, so that nobody needs to type its price in. */
export const hasUsualSite = (company, ruleId) => Boolean(parts(company, ruleId).item.supplier);
