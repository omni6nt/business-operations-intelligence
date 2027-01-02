// Stands in for the model provider. It follows a script, so the tests show what the code
// guarantees whatever a model says. It does not show how a real model behaves.
const ROLES = { lead: "You lead the agents", investigator: "You investigate one problem", fixer: "You compare the fixes", buyer: "You get suppliers' prices", supplier: "You are the quotation agent of Harbour Wholesale", second: "You are the sales desk of Oakmere Foods", third: "You are the sales desk of Slippery Sam's" };

export class ScriptedModel {
  /**
   * @param options.fix The fix to get a price for.
   * @param options.ask What the buyer sends to the supplier.
   * @param options.quoteFor What the supplier's agent quotes.
   * @param options.askSecond, options.secondQuotes The same two, for the second supplier.
   * @param options.linked What the buyer sends to a supplier that the owner linked, in place of the site's own two.
   * @param options.say What the lead answers, in place of its results.
   * @param options.extra Extra calls that the lead tries first, such as a tool it does not have.
   */
  constructor({ problem = "rice-cover", fix = "order-40-urgent", ask = "Quote for RICE-001, 40 bags, urgent delivery.", quoteFor = { sku: "RICE-001", quantity: 40, deliveryType: "urgent" }, askSecond = "Quote for OAK-25, 40 bags, urgent delivery.", secondQuotes = { sku: "OAK-25", quantity: 40, deliveryType: "urgent" }, linked = null, thirdQuotes = null, extra = [], say = null } = {}) {
    Object.assign(this, { problem, fix, ask, quoteFor, askSecond, secondQuotes, linked, thirdQuotes, extra, say });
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
    if (agent === "lead" && this.say) return { text: this.say };
    return { text: `[${agent}] ${results.join(" ").slice(0, 1500)}` };
  }

  steps(agent) {
    const request = (text) => ({ request: text });
    return {
      lead: [[["website_read_floor", {}]], ...this.extra, [["investigator", request(`Why is ${this.problem} failing?`)]], [["fixer", request(this.problem)]], [["supplier_price", request(`${this.fix} of ${this.problem}`)]], [["website_show_problem", { problem: this.problem }]]],
      investigator: [[["website_read_problem", { problem: this.problem }]]],
      fixer: [[["website_compare_fixes", { problem: this.problem }]]],
      buyer: [[["website_compare_fixes", { problem: this.problem }]], this.linked ? [["linked_supplier", request(this.linked)]] : [["harbour_wholesale", request(this.ask)], ["oakmere_foods", request(this.askSecond)]], [["website_use_quote", { problem: this.problem, fix: this.fix }]]],
      supplier: [[["website_get_quote", this.quoteFor]]],
      second: [[["website_get_quote", this.secondQuotes]]],
      third: [[["website_get_quote", this.thirdQuotes]]],
    }[agent] ?? [];
  }
}
