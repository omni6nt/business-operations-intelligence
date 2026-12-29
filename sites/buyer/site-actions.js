// What this site's agents can do. All are reads, for this page only: the site shares nothing
// with other sites. Agents get no cash or budget amounts.
import { SUPPLIER_LINK, SUPPLIER_NAME } from "./config.js";
import { desk, showQuote } from "./page.js";

const QUOTE_FIELD = "supplier_quote";
const NO_INPUT = { type: "object", properties: {}, additionalProperties: false };

export function registerActions(actions) {
  const read = (name, description, execute, extra = {}) => actions.register({
    name, description, effect: "read", availability: "local-only", inputSchema: NO_INPUT, execute, ...extra,
  });
  read("read_sales", "Read recent daily sales of the product and their average. Changes nothing.", desk.sales);
  read("read_stock", "Read current stock, days until it runs out, and the standard delivery time. Changes nothing.", desk.stock);
  read("compare_orders", "List the possible orders, with estimated cost, delivery time and whether each arrives in time, and the supplier's link. Changes nothing.",
    () => ({ ...desk.orders(), supplier: { name: SUPPLIER_NAME, link: SUPPLIER_LINK } }));
  read("check_limits", "Check which orders fit the private cash and budget limits, and which one the rules recommend. Gives yes or no, never the amounts. Changes nothing.", desk.limits);
  read("check_quote", "Check the supplier's quote from this message for one order: whether it is valid, arrives in time and fits the private limits. The quote arrives privately. Shows the result on the page. Places no order.",
    ({ optionId }, context) => {
      const result = desk.assessQuote(optionId, context?.slyData?.[QUOTE_FIELD]);
      showQuote(result);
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
