// One problem, several suppliers: every offer is kept, and the cheapest that works is suggested.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { companyProblems } from "./core/company.js";
import { Session } from "./session.js";

const sample = JSON.parse(await readFile(new URL("../companies/supermarket.json", import.meta.url), "utf8"));
const quote = (sku, supplier, unitPrice, deliveryFee, quoteId) => ({ quoteId, supplier, sku, currency: "NGN", quantity: 40, deliveryType: "urgent", unitPrice, subtotal: unitPrice * 40, deliveryFee, total: unitPrice * 40 + deliveryFee, leadTimeDays: 1, validUntil: new Date(Date.now() + 600_000).toISOString(), synthetic: true, orderPlaced: false });
const harbour = quote("RICE-001", "Harbour Wholesale (fictional)", 38800, 18000, "HW-1");
const oakmere = quote("OAK-25", "Oakmere Foods (fictional)", 37900, 14000, "OF-1");
const rule = "rice-cover";

function quoted() {
  const session = new Session(sample);
  const does = (step) => { const answer = session.act({ rule, ...step }); assert.deepEqual(answer.problems ?? [], []); return answer; };
  does({ do: "investigate" });
  does({ do: "quote", response: "order-40-urgent", supplier: "Harbour Wholesale", quote: harbour });
  does({ do: "quote", response: "order-40-urgent", supplier: "Oakmere Foods", from: "oakmere_foods", quote: oakmere });
  return { session, does };
}
test("both offers stand side by side, and the cheaper one that works is suggested", () => {
  const { session } = quoted();
  const offers = session.responses(rule).filter(({ quoteId }) => quoteId);
  assert.deepEqual(offers.map(({ id, label, cost, suggested }) => [id, label, cost, suggested]), [
    ["order-40-urgent", "Order 40 bags, urgent delivery, from Harbour Wholesale", 1570000, false],
    ["order-40-urgent-from-oakmere_foods", "Order 40 bags, urgent delivery, from Oakmere Foods", 1530000, true],
  ]);
});
test("the cheapest offer is not suggested when it comes after the shelf is empty", () => {
  const session = new Session(sample);
  for (const step of [{ do: "investigate" }, { do: "quote", response: "order-40-urgent", supplier: "Harbour Wholesale", quote: harbour }, { do: "quote", response: "order-40-urgent", supplier: "Oakmere Foods", from: "oakmere_foods", quote: { ...oakmere, leadTimeDays: 3 } }]) assert.equal(session.act({ rule, ...step }).ok, true);
  const offers = session.responses(rule).filter(({ quoteId }) => quoteId);
  assert.ok(offers[1].cost < offers[0].cost);
  assert.deepEqual(offers.map(({ suggested, shouldWork }) => [suggested, shouldWork]), [[true, true], [false, false]]);
  assert.match(offers[1].effect, /^Arrives after stock runs out/);
});
test("a quote is checked against the supplier it is said to come from", () => {
  const { session } = quoted();
  for (const step of [{ from: "oakmere_foods", quote: harbour }, { quote: oakmere }, { from: "nobody", quote: oakmere }]) assert.equal(session.act({ do: "quote", rule, response: "order-40-urgent", supplier: "X", ...step }).ok, false);
});
test("the approval, the delivery note and the proof are all for the supplier that was chosen", () => {
  const { session, does } = quoted();
  does({ do: "propose", response: "order-40-urgent-from-oakmere_foods" });
  const { proposals, proposed } = session.problems[0];
  does({ do: "approve", name: "Ada", role: "Owner", proposal: proposals, reviewed: proposed });
  does({ do: "assign", department: "stock" });
  does({ do: "action", name: "Musa", note: "Ordered", at: "2026-12-29T08:00:00+01:00" });
  const note = (quoteId) => ({ do: "note", rule, supplier: "Oakmere Foods", note: { noteId: "D-1", quoteId, quantity: 40, synthetic: true } });
  assert.equal(session.act(note("HW-1")).ok, false, "the other supplier's order");
  does({ do: "simulate", works: "short" });
  does(note("OF-1"));
  assert.equal(session.outcome(rule).missing, 2);
  assert.equal(session.act({ do: "check", rule }).ok, false);
  does({ do: "simulate", works: "rest" });
  does({ do: "check" });
  assert.equal(session.problems[0].status, "resolved");
  assert.equal(session.committed, 1530000);
  assert.equal(Session.restore(sample, session.save()).problems[0].status, "resolved");
});
test("each supplier has its own id, and a linked one a name, a safe address and a delivery", () => {
  const change = (edit) => { const company = structuredClone(sample.company); edit(company.items.find(({ supplier }) => supplier)); return companyProblems(company).join(" "); };
  const linked = { id: "s_new", sku: "R-5", name: "New", network: "https://new.example/sales", delivery: "next_day" };
  assert.equal(change(() => {}), "");
  assert.equal(change((item) => { delete item.supplier; item.alsoSoldBy = [linked]; }), "");
  for (const edit of [(item) => { item.alsoSoldBy[0].id = item.supplier.id; }, (item) => { item.alsoSoldBy[0].sku = "x y"; }, (item) => { item.alsoSoldBy = {}; }]) assert.match(change(edit), /other suppliers/);
  for (const bad of [{ network: "http://new.example/sales" }, { network: "javascript:alert(1)" }, { network: "https://a:b@new.example/sales" }, { network: "https://new.example/sales?x=1" }, { name: "" }, { delivery: "Next day!" }]) assert.match(change((item) => { item.alsoSoldBy = [{ ...linked, ...bad }]; }), /linked supplier/, JSON.stringify(bad));
});
