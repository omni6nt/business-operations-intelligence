// What this site's agents can do. All are reads, for this page only: the site shares nothing
// with other sites. Agents get no cash or budget amounts.
import { SUPPLIERS } from "./config.js";
import { desk, receiveQuote, showMessage } from "./page.js";

const [SUPPLIER] = SUPPLIERS;
const QUOTE_FIELD = "supplier_quote";
const NO_INPUT = { type: "object", properties: {}, additionalProperties: false };

export function registerActions(actions) {
  const read = (name, description, execute, extra = {}) => actions.register({
    name, description, effect: "read", availability: "local-only", inputSchema: NO_INPUT, execute, ...extra,
  });
  read("read_sales", "Read recent daily sales of the product and their average. Changes nothing.", desk.sales);
  read("read_stock", "Read current stock, days until it runs out, and the standard delivery time. Changes nothing.", desk.stock);
  read("compare_orders", "List the possible orders, with estimated cost, delivery time and whether each arrives in time, and the supplier's link. Changes nothing.",
    () => ({ ...desk.orders(), supplier: { name: SUPPLIER.name, link: SUPPLIER.link } }));
  read("check_limits", "Check which orders fit the private cash and budget limits, and which one the rules recommend. Gives yes or no, never the amounts. Changes nothing.", desk.limits);
  read("check_quote", "Check the supplier's quote from this message for one order: whether it is valid, arrives in time and fits the private limits. The quote arrives privately. Shows the result on the page. Places no order.",
    ({ optionId }, context) => {
      const quote = context?.slyData?.[QUOTE_FIELD];
      // The owner's page shows the amounts. The agent gets only this yes or no answer.
      const result = desk.assessQuote(optionId, quote);
      if (result.ok) receiveQuote(desk.quoteRequest(optionId), quote, SUPPLIER.name);
      else showMessage("failed", "No usable quote", `${result.reason} Nothing was ordered.`);
      return result;
    }, {
      inputSchema: {
        type: "object",
        properties: { optionId: { type: "string", enum: desk.brief.options.map(({ id }) => id), description: "The order that was quoted." } },
        required: ["optionId"],
        additionalProperties: false,
      },
      slyData: { reads: [QUOTE_FIELD] },
    });
}
