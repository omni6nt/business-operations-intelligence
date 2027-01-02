// What may be said about a company's problems: by the quick answers, and to the AI agents.
// Everything comes from the session, so nothing here can disagree with the page. Agents never
// get cash, budget or limit amounts: only whether something fits.
import { knownFacts } from "./lib/core/check-answer.js";
import { explain, quoteRequest, sellersOf } from "./lib/core/respond.js";
import { isOpen, STATUS } from "./lib/workflow.js";
import { brief, duration, money } from "./parts.js";

const itemOf = (company, result) => company.items.find(({ id }) => id === result.item);
const openProblem = (session, rule) => session.problems.find((problem) => problem.rule === rule && isOpen(problem));
/** Problems that no approved fix is dealing with yet, the first one first. */
const waiting = (session, findings) => findings.filter((result) => !session.problems.some((problem) => problem.rule === result.rule && problem.approval && isOpen(problem)));
/** A private reason is replaced by one with no amounts. The engine's own reasons for budgets have none. */
const safe = (result) => result.reason;

export function floorFacts(session) {
  const { company } = session;
  const { results, findings } = session.detect();
  return {
    company: company.name, demonstration: !session.live, checkedAt: session.stamp(session.now),
    // The page shows problems in this order too.
    needTheOwnerInThisOrder: waiting(session, findings).map(({ rule }) => rule),
    checks: results.map((result) => ({
      problem: result.rule, about: itemOf(company, result).name, department: company.departments.find(({ id }) => id === result.department).name,
      state: { fails: "needs attention", watching: "watching", not_enough_data: "not enough data", passes: "healthy" }[result.state],
      ...(result.label ? { certainty: result.label } : {}), finding: safe(result), step: openProblem(session, result.rule) ? STATUS[openProblem(session, result.rule).status] : result.state === "fails" ? "Not investigated yet" : null,
    })),
  };
}

export function problemFacts(session, rule) {
  const { company } = session;
  const result = session.detect().results.find((entry) => entry.rule === rule);
  if (!result) return { ok: false, reason: "There is no such check." };
  const item = itemOf(company, result);
  const problem = openProblem(session, rule);
  const isPrivate = Boolean(result.private);
  return {
    ok: true, about: item.name, state: result.state, finding: safe(result), ...(result.why ? { whyCertain: result.why } : {}),
    ...(result.facts ? { cannotTell: explain(company, result).unknown } : {}),
    evidence: result.evidence.map(({ at, type, value, note, source }) => ({ at, type, ...(isPrivate ? {} : { value }), ...(note ? { note } : {}), source })),
    step: problem ? STATUS[problem.status] : null, history: (problem?.history ?? []).map(({ what, by }) => (by ? `${what} (${by})` : what)),
  };
}

/** @param tools which tool asks each supplier, by the supplier's id. Without it, the id is the tool. */
export function responseFacts(session, rule, tools = null) {
  const { company } = session;
  const result = session.detect().results.find((entry) => entry.rule === rule);
  const item = result && itemOf(company, result);
  const isPrivate = Boolean(result?.private);
  const responses = session.responses(rule);
  const asked = item ? sellersOf(item) : [];
  if (!responses.length) return { ok: false, reason: "There is nothing to compare: this check does not fail on current records." };
  return {
    ok: true, decidedBy: "a person, on the page", suggestedFix: responses.find(({ suggested }) => suggested)?.id ?? null,
    responses: responses.map(({ id, label, cost, days, effect, risk, withinCash, withinOrderLimit, suggested, quoteId, quantity, delivery, supplierId }) => ({
      id, label, ...(isPrivate ? {} : { cost: money(company, cost) }), basis: quoteId ? "supplier's quote" : "estimate", time: duration(days), effect, risk: risk.join(": "),
      fitsCompanyLimits: withinCash && withinOrderLimit, suggestedByRules: suggested, ...(quantity ? { quantity, delivery } : {}),
      ...(quantity && !supplierId && asked.length ? { requestsForSuppliers: Object.fromEntries(asked.map((seller) => [tools?.find((entry) => entry.id === seller.id)?.tool ?? seller.id, `Quote for ${seller.sku}, ${quantity} ${item.unit}, ${quoteRequest(company, rule, { kind: "order", quantity, delivery }, seller.id).deliveryType} delivery.`])) } : {}),
    })),
  };
}

/** The steps that were really taken, in any problem, for checking what an agent says has happened. */
const stepsTaken = (session) => [
  session.problems.some(({ approval }) => approval) && "approved", session.problems.some(({ action }) => action) && "acted",
  session.typed.some(({ type }) => type === "delivery") && "delivered", session.problems.some(({ status }) => status === "resolved") && "resolved",
].filter(Boolean);
/** Everything an agent may have read, for checking what it then says. It holds no private amount. */
export function factsToCheck(session) {
  const rules = session.company.rules.map(({ id }) => id);
  const compared = rules.map((rule) => responseFacts(session, rule).responses ?? []).flat();
  const { items } = session.company;
  // Records hold bare numbers, so say what each one counts.
  const counted = session.records(null).flatMap(({ item, value }) => { const { kind, unit } = items.find(({ id }) => id === item); return kind === "budget" || value === undefined ? [] : [`${value} ${unit}`]; });
  return knownFacts([floorFacts(session), counted.join(". "), rules.map((rule) => problemFacts(session, rule))], compared, session.problems.map(({ quotes }) => quotes), { units: [...new Set(items.map(({ unit }) => unit))], done: stepsTaken(session) });
}

/** An agent's words with names in place of ids, and money as the page writes it. */
export function inPlainWords(session, text) {
  const { company } = session;
  const named = company.rules.reduce((words, { id, item }) => words.replace(new RegExp(`(?<![\\w-])["'“\`]?${id}["'”\`]?(?![\\w-])`, "gi"), company.items.find((entry) => entry.id === item).name), String(text));
  return named.replace(new RegExp(`(?<![\\d.,])(\\d[\\d,]*(?:\\.\\d+)?) ?${company.currency}\\b`, "g"), (_, value) => money(company, Number(value.replaceAll(",", ""))));
}

/**
 * The one entry that an agent's words point to, or null. Models shorten and misspell ids,
 * and a word in common is enough when only one entry has it. A tie is null, so nothing is ever guessed between two.
 */
export function pointedTo(text, entries) {
  const wordsOf = (value) => new Set(String(value).toLowerCase().split(/[^a-z0-9]+/).map((word) => word.replace(/s$/, "")).filter((word) => word.length > 1));
  const exact = entries.find(({ id }) => id === String(text).trim());
  if (exact) return exact.id;
  const asked = wordsOf(text);
  const scored = entries.map(({ id, words }) => ({ id, score: [...wordsOf(`${id} ${words}`)].filter((word) => asked.has(word)).length })).sort((a, b) => b.score - a.score);
  return scored[0]?.score > 0 && scored[0].score !== scored[1]?.score ? scored[0].id : null;
}
export const problemIds = (session) => session.company.rules.map((rule) => ({ id: rule.id, words: session.company.items.find(({ id }) => id === rule.item)?.name ?? "" }));

/** Answers that need no AI. Each is worked out from the records when it is asked. */
export function quickQuestions(session, rule) {
  const { company } = session;
  const { results, findings } = session.detect();
  const open = waiting(session, findings);
  const name = (result) => itemOf(company, result).name;
  const best = (id) => session.responses(id).find(({ suggested }) => suggested);
  const here = rule && results.find((result) => result.rule === rule);
  const about = !here || here.state !== "fails" ? [] : [
    { ask: "Why is this a problem?", answer: () => [here.reason, here.why, `What the records cannot say: ${explain(company, here).unknown}`] },
    { ask: "Which fix would you pick?", answer: () => {
      const pick = best(here.rule);
      return pick ? [`${pick.label}. ${pick.effect}`, `Cost: ${money(company, pick.cost)}. Time: ${duration(pick.days)}. Risk: ${pick.risk.join(", ").toLowerCase()}`, "It is the first one that works and fits your limits. The choice is yours."] : ["None of the responses both works and fits your limits. Change a limit under Rules, or choose one that buys time."];
    } },
    { ask: "What if we do nothing?", answer: () => [{
      stock_shortage: () => `At the current pace, ${itemOf(company, here).name} run out in ${duration(here.facts.daysCover)}. Normal delivery takes ${duration(here.facts.slowestDeliveryDays)}.`,
      overspending: () => `${itemOf(company, here).name} stays over its limit, and every new bill adds to it.`,
      rising_reading: () => `Nobody knows the cause yet. The last reading was ${here.facts.values.at(-1)} ${itemOf(company, here).unit}, against a limit of ${here.facts.limit}.`,
    }[here.type]()] },
  ];
  return [...about,
    { ask: "What needs me first?", answer: () => (open.length ? [`${name(open[0])}. ${brief(company, itemOf(company, open[0]), open[0])}.`, open.length > 1 ? `Then: ${open.slice(1).map(name).join(", ")}.` : "Nothing else is waiting."] : ["Nothing is waiting for you. Every open problem already has an approved response."]) },
    { ask: "Can we afford to fix everything?", answer: () => {
      const picks = open.map(({ rule: id }) => best(id)).filter(Boolean);
      const total = picks.reduce((sum, { cost }) => sum + cost, 0);
      const left = company.limits.cash - session.committed;
      return picks.length ? [`${picks.length === 1 ? "The suggested fix costs" : `The ${picks.length} suggested fixes cost`} ${money(company, total)}. You have ${money(company, left)} free${session.committed ? `, after ${money(company, session.committed)} already promised` : ""}.`, total <= left ? "Yes, all of them fit." : "Not all at once."] : ["There is nothing to pay for right now."];
    } },
    { ask: "What did the agents check?", answer: () => results.map((result) => `${name(result)}: ${brief(company, itemOf(company, result), result)}.`) },
  ];
}
