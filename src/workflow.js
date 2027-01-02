// The path from a finding to a proven fix, for one problem of any company.
//
// A step is something a person did. take() either refuses it, or returns the problem as it is
// afterwards. No step can ask for "resolved": only checkOutcome() leads there.
import { cleanQuote, noteProblem, quoteProblem } from "./core/quote.js";
import { checkOutcome, hasUsualSite, quoteKey, quoteRequest, responsesTo } from "./core/respond.js";
import { DAY, isObject, numberProblem, parseTime, textProblem } from "./core/values.js";

export const STATUS = Object.freeze({
  investigated: "Investigated", awaiting: "Awaiting approval", approved: "Approved", assigned: "Assigned",
  checking: "Checking the result", reopened: "Reopened", resolved: "Resolved", cleared: "No longer detected",
});
export const isOpen = ({ status }) => status !== "resolved" && status !== "cleared";
const BEFORE_APPROVAL = ["investigated", "reopened", "awaiting"];
/** A person may date an action or record at most this far after the clock. */
export const MOST_DAYS_AHEAD = 7;
/** How many days a price that somebody was told counts for. */
const TOLD_FOR = 3;

/**
 * @param view { company, entries, now, finding, addedCount, device, committed }
 *   finding: the engine's current result for the problem's rule, whatever its state
 *   addedCount: how many records have been added to the sample so far
 *   committed: cash already spent on or promised to responses
 */
export function take(problem, step, view) {
  const act = Object.hasOwn(STEPS, step.do) ? STEPS[step.do] : null;
  if (!act) return refuse("That is not a step of this workflow.");
  if (!act.from.includes(problem.status)) return refuse(act.otherwise);
  return act.run(problem, step, view);
}

export const openProblem = (id, view) => log({ id, rule: view.finding.rule, status: "investigated", proposals: 0, approvals: 0, spent: 0, quotes: {}, history: [] },
  view, { what: "Investigated", text: view.finding.reason, evidence: ids(view.finding) });

/** Before approval, a problem whose rule passes again closes, but not as resolved. */
export function settle(problem, view) {
  if (!BEFORE_APPROVAL.includes(problem.status) || view.finding.state !== "passes") return problem;
  return log({ ...problem, status: "cleared", proposed: null }, view, { what: STATUS.cleared, text: `The rule passes again, but no approved response was shown to fix it. ${view.finding.reason}`, evidence: ids(view.finding) });
}

const STEPS = {
  /** A supplier's price for one exact order. It replaces the estimate, and any choice is made again. */
  quote: {
    from: BEFORE_APPROVAL, otherwise: "A response has already been approved.",
    run(problem, { response: id, supplier, from, quote }, view) {
      const found = current(problem, view);
      if (!found.ok) return found;
      const response = found.responses.find((entry) => entry.id === id) ?? {};
      const request = quoteRequest(view.company, problem.rule, response, from);
      if (!request) return refuse("There is no supplier to ask about that response.");
      const wrong = textProblem(supplier, { max: 60 }) ? "The supplier's name is missing." : quoteProblem(quote, request, Date.parse(view.device));
      if (wrong) return refuse(wrong);
      const kept = cleanQuote(quote, supplier);
      const next = { ...problem, status: problem.status === "awaiting" ? "investigated" : problem.status, proposed: null, quotes: { ...problem.quotes, [quoteKey(view.company, problem.rule, response, from)]: kept } };
      return done(log(next, view, { what: "Supplier quoted", by: supplier, text: `${quote.quoteId}. Nothing was ordered`, quote: kept }));
    },
  },
  /** A price that a supplier with no agentic website told somebody, by phone or message. */
  price: {
    from: BEFORE_APPROVAL, otherwise: "A response has already been approved.",
    run(problem, { response: id, supplier, total, days }, view) {
      const found = current(problem, view);
      if (!found.ok) return found;
      const response = found.responses.find((entry) => entry.id === id);
      if (response?.kind !== "order" || hasUsualSite(view.company, problem.rule)) return refuse("There is no price to write down for that response.");
      if (textProblem(supplier, { max: 60 })) return refuse("Enter the supplier's name.");
      if (numberProblem(total, { min: 0.01 })) return refuse("Enter the price for the whole order, as a number.");
      if (numberProblem(days, { min: 0.1, max: 365 })) return refuse("Enter how many days it takes, as a number.");
      const name = supplier.trim();
      const quote = { told: true, supplier: name, quoteId: `TOLD-${Object.keys(problem.quotes).length + 1}`, quantity: response.quantity, total, leadTimeDays: days, validUntil: new Date(Date.parse(view.device) + TOLD_FOR * DAY).toISOString() };
      const next = { ...problem, status: problem.status === "awaiting" ? "investigated" : problem.status, proposed: null, quotes: { ...problem.quotes, [id]: quote } };
      return done(log(next, view, { what: "Price written down", by: name, text: `For ${response.quantity}, in ${days} ${days === 1 ? "day" : "days"}. Somebody typed it in, and nothing was ordered`, quote }));
    },
  },
  /** Put one response forward. It approves nothing. */
  propose: {
    from: BEFORE_APPROVAL, otherwise: "A response has already been approved.",
    run(problem, { response: id }, view) {
      const found = current(problem, view);
      if (!found.ok) return found;
      const response = found.responses.find((entry) => entry.id === id);
      if (!response) return refuse("That is not one of the responses.");
      if (!response.withinCash || !response.withinOrderLimit) return refuse("This response is over the company's limits, so it cannot be approved. Cash promised to other responses counts.");
      return done(log({ ...problem, status: "awaiting", proposed: response, proposals: problem.proposals + 1 }, view, { what: "Put forward for approval", text: response.label, response }));
    },
  },
  /** One person's approval of the exact response they were shown, for this proposal only. */
  approve: {
    from: ["awaiting"], otherwise: "No response is waiting for approval.",
    run(problem, { name, role, proposal, reviewed }, view) {
      const person = who(name, role);
      if (!person.ok) return person;
      if (proposal !== problem.proposals) return refuse("This approval is for an earlier proposal. Review the current one.");
      const found = current(problem, view);
      if (!found.ok) return found;
      const now = found.responses.find(({ id }) => id === problem.proposed.id);
      if (!same(now, problem.proposed) || !same(reviewed, problem.proposed)) return refuse("The response has changed since it was put forward. Choose it again and review it.");
      const approval = { number: problem.approvals + 1, name: person.name, role: person.role, response: problem.proposed, at: view.now, device: view.device };
      return done(log({ ...problem, status: "approved", approval, approvals: approval.number, proposed: null }, view, { what: "Approved", by: person.by, text: approval.response.label, response: approval.response }));
    },
  },
  reject: {
    from: ["awaiting"], otherwise: "No response is waiting for approval.",
    run(problem, { name, role, reason }, view) {
      const person = who(name, role, reason);
      if (!person.ok) return person;
      return done(log({ ...problem, status: "investigated", proposed: null }, view, { what: "Rejected", by: person.by, text: `${problem.proposed.label}. Reason: ${person.reason}` }));
    },
  },
  assign: {
    from: ["approved"], otherwise: "Only an approved response can be assigned.",
    run(problem, { department: id }, view) {
      const department = view.company.departments.find((entry) => entry.id === id);
      if (!department) return refuse("That department does not exist.");
      return done(log({ ...problem, status: "assigned", assigned: { department: id, contact: department.contact } }, view, { what: "Assigned", text: `${department.contact}, ${department.name}` }));
    },
  },
  /** What somebody actually did. It proves nothing on its own. */
  action: {
    from: ["assigned"], otherwise: "An action can only be recorded once, after the response is approved and assigned.",
    run(problem, { name, note, at }, view) {
      const wrong = textProblem(name, { max: 60 }) ? "Enter the name of the person who did it." : textProblem(note, { max: 200 }) ? "Describe what was done, in up to 200 characters." : null;
      if (wrong) return refuse(wrong);
      const time = parseTime(at);
      if (time === null) return refuse("Enter the date and time it was done.");
      if (time <= problem.approval.at) return refuse("The action must be dated after the approval.");
      if (time > view.now + MOST_DAYS_AHEAD * DAY) return refuse(`The time is more than ${MOST_DAYS_AHEAD} days after the last record.`);
      const action = { name: name.trim(), note: note.trim(), at: time, addedBefore: view.addedCount };
      return done(log({ ...problem, status: "checking", action }, { ...view, now: Math.max(view.now, time) }, { what: "Action recorded", by: action.name, text: action.note, doneAt: time }));
    },
  },
  /** What the supplier says it delivered. It is compared with the company's own count, never believed alone. */
  note: {
    from: ["checking"], otherwise: "A delivery note is only useful once an action is recorded.",
    run(problem, { supplier, note }, view) {
      const { response } = problem.approval;
      if (!response.quoteId) return refuse("No supplier quoted for this response.");
      const wrong = textProblem(supplier, { max: 60 }) ? "The supplier's name is missing." : noteProblem(note, response);
      if (wrong) return refuse(wrong);
      return done(log({ ...problem, claim: { supplier, noteId: note.noteId, quantity: note.quantity } }, view, { what: "Supplier's delivery note", by: supplier, text: `${note.noteId}: says it delivered ${note.quantity}` }));
    },
  },
  /** The quantity on a paper delivery note, typed in by somebody. It is compared with the count in the same way. */
  paper: {
    from: ["checking"], otherwise: "A delivery note is only useful once an action is recorded.",
    run(problem, { quantity }, view) {
      const { response } = problem.approval;
      const quote = problem.quotes[response.id];
      if (!response.quoteId || !quote?.told) return refuse("No supplier's price was written down for this response.");
      if (numberProblem(quantity, { min: 1, max: response.quantity, whole: true })) return refuse(`Enter the quantity on the delivery note, up to the approved ${response.quantity}.`);
      return done(log({ ...problem, claim: { supplier: quote.supplier, noteId: "on paper", quantity } }, view, { what: "Supplier's delivery note", by: quote.supplier, text: `On paper: says it delivered ${quantity}` }));
    },
  },
  /** Ask the engine. The person asking cannot influence the answer. */
  check: {
    from: ["checking"], otherwise: "There is nothing to check until an action is recorded.",
    run(problem, _, view) {
      const result = outcomeOf(problem, view);
      if (result.outcome === "waiting") return refuse(`This cannot be checked yet. ${result.reason}`);
      const entry = { by: "The rule", text: result.reason, evidence: result.evidence };
      if (result.outcome === "passed") return done(log({ ...problem, status: "resolved" }, view, { ...entry, what: "Check passed. Resolved" }));
      return done(log(reopen(problem, "reopened"), view, { ...entry, what: "Check failed. Reopened" }));
    },
  },
  /** Give up on a response. The problem goes back to being open, never to resolved. */
  stop: {
    from: ["approved", "assigned", "checking"], otherwise: "There is no approved response to stop.",
    run(problem, { name, role, reason }, view) {
      const person = who(name, role, reason);
      if (!person.ok) return person;
      return done(log(reopen(problem, "reopened"), view, { what: "Stopped. Reopened", by: person.by, text: `${problem.approval.response.label}. Reason: ${person.reason}` }));
    },
  },
};

/** What the check needs, and what it would say now. */
export function outcomeOf(problem, { company, entries, now }) {
  const { action, approval, rule, claim } = problem;
  const added = entries.filter(({ source }) => source !== "sample").slice(action.addedBefore).map(({ id }) => id);
  return checkOutcome({ company, rule, response: approval.response, entries, added, since: action.at, now, claim });
}

/** The approval, assignment and action end here. The history keeps them, and cash spent stays spent. */
const reopen = ({ approval, assigned, action, proposed, claim, ...rest }, status) => ({ ...rest, status, spent: rest.spent + (action ? approval.response.cost : 0) });

/** What a problem has spent, or has been promised. */
export const costOf = ({ spent, approval }) => spent + (approval?.response.cost ?? 0);

/** The responses as they stand, using the quotes that have not expired. */
export function responsesFor(problem, { company, entries, now, finding, committed, device }) {
  const quotes = Object.fromEntries(Object.entries(problem.quotes).filter(([, { validUntil }]) => Date.parse(validUntil) > Date.parse(device)));
  return responsesTo({ company, entries, now, finding, committed, quotes });
}

function current(problem, view) {
  const { finding } = view;
  if (finding.state !== "fails") return refuse(`The records no longer show this problem clearly. ${finding.reason} Add an up-to-date record first.`);
  return { ok: true, responses: responsesFor(problem, view) };
}
/** A self-declared name and role. A step that needs a reason passes it, even when it is missing. */
function who(name, role, ...reasons) {
  if (textProblem(name, { max: 60 })) return refuse("Enter your name.");
  if (textProblem(role, { max: 60 })) return refuse("Enter your role.");
  const [reason] = reasons;
  if (reasons.length && textProblem(reason, { max: 200 })) return refuse("Give a reason, in up to 200 characters.");
  return { ok: true, name: name.trim(), role: role.trim(), by: `${name.trim()}, ${role.trim()}`, reason: reason?.trim() };
}
function log(problem, { now, device }, entry) {
  return { ...problem, history: [...problem.history, { at: now, device, ...entry }] };
}
const ids = ({ evidence }) => evidence.map(({ id }) => id);
const done = (problem) => ({ ok: true, problem });
const refuse = (reason) => ({ ok: false, problems: [reason] });
/** Equal whatever order the fields are in. */
const same = (a, b) => isObject(a) && isObject(b) && canonical(a) === canonical(b);
const canonical = (value) => JSON.stringify(value, (_, part) => (isObject(part) ? Object.fromEntries(Object.entries(part).sort()) : part));
