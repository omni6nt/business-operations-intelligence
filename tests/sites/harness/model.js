// Stands in for the model provider. It follows a script, so the tests show what the code
// guarantees whatever a model says. It does not show how a real model behaves.
const ROLES = {
  coordinator: "You coordinate the operations team",
  sales: "You are the sales department",
  stock: "You are the stock department",
  buying: "You are the buying department",
  money: "You are the money department",
  supplier: "You are the quotation agent of Harbour Wholesale",
};

export class ScriptedModel {
  /**
   * @param options.optionId The order to get a quote for.
   * @param options.ask What the buying agent sends to the supplier.
   * @param options.quoteFor What the supplier's agent quotes.
   */
  constructor({
    optionId = "urgent-30",
    ask = "Quote for RICE-001, 30 bags, urgent delivery.",
    quoteFor = { sku: "RICE-001", quantity: 30, deliveryType: "urgent" },
  } = {}) {
    Object.assign(this, { optionId, ask, quoteFor });
    this.requests = [];
  }

  reply(body) {
    const system = body.messages.find((message) => message.role === "system")?.content ?? "";
    const agent = Object.keys(ROLES).find((role) => system.includes(ROLES[role])) ?? "unrecognised";
    const tools = (body.tools ?? []).map((tool) => tool.function.name);
    const turn = body.messages.slice(body.messages.map((message) => message.role).lastIndexOf("user") + 1);
    const done = turn.flatMap((message) => (message.tool_calls ?? []).map((call) => call.function.name));
    const results = turn.filter((message) => message.role === "tool").map((message) => message.content);
    this.requests.push({ agent, tools, results, raw: JSON.stringify(body) });
    const step = this.steps(agent).find((calls) => calls.some(([name]) => !done.includes(name)));
    if (step) return { calls: step };
    return { text: `[${agent}] ${results.join(" ").slice(0, 1500)}` };
  }

  steps(agent) {
    const request = (text) => ({ request: text });
    return {
      coordinator: [
        [["sales_agent", request("How fast is rice selling?")], ["stock_agent", request("When does rice run out?")]],
        [["buying_agent", request(`Get a quote for ${this.optionId}.`)]],
        [["money_agent", request(`Check the quote for ${this.optionId}.`)]],
      ],
      sales: [[["website_read_sales", {}]]],
      stock: [[["website_read_stock", {}]]],
      buying: [[["website_compare_orders", {}]], [["harbour_wholesale", request(this.ask)]]],
      money: [[["website_check_limits", {}]], [["website_check_quote", { optionId: this.optionId }]]],
      supplier: [[["website_get_quote", this.quoteFor]]],
    }[agent] ?? [];
  }
}
