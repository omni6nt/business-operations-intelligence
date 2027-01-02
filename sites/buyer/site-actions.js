// What this site's agents can do. They read the same session that the page shows, so they
// cannot disagree with it. They can open a problem for the reader and hand over a supplier's
// quote. They cannot choose, approve, assign, record or close anything: no such action exists.
import { act, app, go } from "./app.js";
import { SUPPLIERS } from "./config.js";
import { duration, money } from "./parts.js";
import { sellersOf } from "./lib/core/respond.js";
import { checkAction } from "./check-action.js";
import { floorFacts, pointedTo, problemFacts, problemIds, responseFacts } from "./facts.js";

/** The suppliers that sell what a problem is about, the usual one first. */
const suppliersFor = (rule) => {
  const { items, rules } = app.session.company;
  return sellersOf(items.find(({ id }) => id === rules.find((entry) => entry.id === rule).item)).map(({ id }) => SUPPLIERS.find((entry) => entry.id === id)).filter(Boolean);
};
const schema = (properties = {}) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
/** Run with the problem that the agent means. If that is unclear, tell it the ids to choose from. */
const withProblem = (use) => (args, context) => {
  const ids = problemIds(app.session);
  const rule = pointedTo(args.problem, ids);
  return rule ? use({ ...args, rule }, context) : { ok: false, reason: `There is no problem with that id. Use one of: ${ids.map(({ id }) => id).join(", ")}.` };
};
const problem = { type: "string", maxLength: 40, description: "The problem's id, from read_floor." };

export function registerActions(actions) {
  const add = (name, effect, description, inputSchema, execute, more = {}) => actions.register({ name, description, effect, availability: "local-only", inputSchema, execute, ...more });
  add("read_floor", "read", "List every check on the company that is open now: what is wrong, how sure it is, and which step each problem has reached. Start here. Changes nothing.", schema(), () => floorFacts(app.session));
  add("read_problem", "read", "Read one problem: the finding, the records behind it, what the records cannot tell, and its history. Changes nothing.", schema({ problem }), withProblem(({ rule }) => problemFacts(app.session, rule)));
  add("compare_fixes", "read", "List the possible fixes for one problem, with cost, time, effect, risk, and whether each fits the company's private limits. Changes nothing.", schema({ problem }),
    withProblem(({ rule }) => ({ ...responseFacts(app.session, rule), suppliers: suppliersFor(rule).map(({ id, name, link }) => ({ id, name, link })) })));
  add("show_problem", "read", "Open one problem on the reader's screen. Changes no record.", schema({ problem }), withProblem(({ rule }) => {
    go(`problem/${rule}`);
    return { ok: true, shown: rule };
  }));
  add("use_quote", "write", "Put every supplier's quote from this message beside the fix it prices, after checking each one. The quotes arrive privately. It approves and orders nothing.",
    schema({ problem, fix: { type: "string", maxLength: 80, description: "The fix's id, from compare_fixes." } }), withProblem(({ rule, fix: wanted }, context) => {
      const fixes = app.session.responses(rule);
      const fix = pointedTo(wanted, fixes.map(({ id, label }) => ({ id, words: label })));
      if (!fix) return { ok: false, reason: `There is no fix with that id. Use one of: ${fixes.map(({ id }) => id).join(", ")}.` };
      if (!app.session.problems.some((entry) => entry.rule === rule && entry.status !== "resolved" && entry.status !== "cleared")) act({ do: "investigate", rule }, { quiet: true });
      const option = fixes.find(({ id }) => id === fix).option ?? fix;
      const refused = [];
      const quotes = [];
      for (const { id: from, name, quoteField } of suppliersFor(rule)) {
        const quote = context?.slyData?.[quoteField];
        if (!quote) { refused.push(`${name} gave no quote.`); continue; }
        const answer = act({ do: "quote", rule, response: option, supplier: name, from, quote });
        if (!answer.ok) { refused.push(`${name}: ${answer.problems.join(" ")}`); continue; }
        const priced = app.session.responses(rule).find(({ quoteId }) => quoteId === quote.quoteId);
        quotes.push({ supplier: name, fix: priced.id, quotedCost: money(app.session.company, priced.cost), arrivesIn: duration(priced.days), effect: priced.effect, fitsCompanyLimits: priced.withinCash && priced.withinOrderLimit });
      }
      if (!quotes.length) return { ok: false, reason: refused.join(" ") || "No supplier sells this." };
      return { ok: true, quotes, ...(refused.length ? { notUsed: refused } : {}), suggestedByRules: app.session.responses(rule).find(({ suggested }) => suggested)?.label ?? null, ordered: false };
    }), { slyData: { reads: SUPPLIERS.map(({ quoteField }) => quoteField) } });
  actions.register(checkAction("local-only"));
}
