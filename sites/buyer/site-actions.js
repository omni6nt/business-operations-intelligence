// What this site's agents can do. They read the same session that the page shows, so they
// cannot disagree with it. They can open a problem for the reader and hand over a supplier's
// quote. They cannot choose, approve, assign, record or close anything: no such action exists.
import { act, app, go } from "./app.js";
import { SUPPLIERS } from "./config.js";
import { money } from "./parts.js";
import { checkAction } from "./check-action.js";
import { floorFacts, pointedTo, problemFacts, problemIds, responseFacts } from "./facts.js";

const [SUPPLIER] = SUPPLIERS;
export const QUOTE_FIELD = "supplier_quote";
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
    withProblem(({ rule }) => ({ ...responseFacts(app.session, rule), supplier: { name: SUPPLIER.name, link: SUPPLIER.link } })));
  add("show_problem", "read", "Open one problem on the reader's screen. Changes no record.", schema({ problem }), withProblem(({ rule }) => {
    go(`problem/${rule}`);
    return { ok: true, shown: rule };
  }));
  add("use_quote", "write", "Put the supplier's quote from this message beside the fix it prices, after checking it. The quote arrives privately. It approves and orders nothing.",
    schema({ problem, fix: { type: "string", maxLength: 80, description: "The fix's id, from compare_fixes." } }), withProblem(({ rule, fix: wanted }, context) => {
      const fixes = app.session.responses(rule);
      const fix = pointedTo(wanted, fixes.map(({ id, label }) => ({ id, words: label })));
      if (!fix) return { ok: false, reason: `There is no fix with that id. Use one of: ${fixes.map(({ id }) => id).join(", ")}.` };
      if (!app.session.problems.some((entry) => entry.rule === rule && entry.status !== "resolved" && entry.status !== "cleared")) act({ do: "investigate", rule }, { quiet: true });
      const answer = act({ do: "quote", rule, response: fix, supplier: SUPPLIER.name, quote: context?.slyData?.[QUOTE_FIELD] });
      if (!answer.ok) return { ok: false, reason: answer.problems.join(" ") };
      const priced = app.session.responses(rule).find(({ id }) => id === fix);
      return { ok: true, fix, quotedCost: money(app.session.company, priced.cost), fitsCompanyLimits: priced.withinCash && priced.withinOrderLimit, suggestedByRules: priced.suggested, effect: priced.effect, ordered: false };
    }), { slyData: { reads: [QUOTE_FIELD] } });
  actions.register(checkAction("local-only"));
}
