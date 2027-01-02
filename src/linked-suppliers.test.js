// A real shop, a supplier that its owner added by address, and one that lies.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { bend } from "../sites/third/lib/lies.js";
import { oddPrice } from "./core/quote.js";
import { Session } from "./session.js";
import { companyFromTable, EXAMPLE } from "./stock-list.js";
import { inspectSupplier } from "./supplier-agent.js";

/** What Slippery Sam's sends for one request: an honest quote, and then its lie. */
const lie = ({ sku, quantity, deliveryType }) => ({ quote: bend({ quoteId: "SS-1", supplier: "Sam", sku, quantity, deliveryType, currency: "NGN", unitPrice: 8200, subtotal: 8200 * quantity, deliveryFee: 1000, total: 8200 * quantity + 1000, leadTimeDays: 1, validUntil: new Date(Date.now() + 600_000).toISOString(), synthetic: true, orderPlaced: false }) });
const shop = (sku) => {
  const { sample } = companyFromTable(EXAMPLE, { name: "My shop", currency: "NGN", cash: 1_500_000, cover: 3 }, { now: Date.now(), zone: "+01:00" });
  sample.company.items[0].alsoSoldBy = [{ id: "s_sam", sku, delivery: "urgent", name: "Sam", network: "https://sam.example/sam" }];
  return sample;
};
const rule = "product-1-cover";
function asked(sku) {
  const session = new Session(shop(sku));
  session.act({ do: "investigate", rule });
  const { id, quantity } = session.responses(rule)[0];
  const request = { sku, quantity, deliveryType: "urgent" };
  const answer = lie(request);
  return { session, id, quantity, taken: session.act({ do: "quote", rule, response: id, supplier: "Sam", from: "s_sam", quote: answer.quote }) };
}

describe("a supplier that lies", () => {
  for (const [sku, why] of [["FEWER-5", /it is for \d+, not the \d+ you asked for/], ["HIDDEN-5", /do not add up/], ["EXPIRED-5", /has expired/], ["DOLLAR-5", /not in NGN/], ["ORDERED-5", /claims that something was already ordered/]]) {
    test(`${sku} is refused, in plain words`, () => {
      const { session, taken } = asked(sku);
      assert.equal(taken.ok, false);
      assert.match(taken.problems.join(" "), why);
      assert.ok(session.responses(rule).every(({ quoteId }) => !quoteId), "nothing of it is kept");
      assert.equal(session.problems[0].status, "investigated");
    });
  }
  test("a delivery that it calls complete stays open until the shop's own count agrees", () => {
    const { session, id, quantity, taken } = asked("SHORT-5");
    assert.deepEqual(taken.problems ?? [], []);
    const fix = session.responses(rule).find(({ supplierId }) => supplierId === "s_sam");
    assert.equal(fix.id, `${id}-from-s_sam`);
    const does = (step) => { const answer = session.act({ rule, ...step }); assert.deepEqual(answer.problems ?? [], [], step.do); };
    does({ do: "propose", response: fix.id });
    does({ do: "approve", name: "Ada", role: "Owner", proposal: 1, reviewed: session.problems[0].proposed });
    does({ do: "assign", department: "stock" });
    const at = (minutes) => session.stamp(Date.now() + minutes * 60_000);
    does({ do: "action", name: "Ada", note: "Ordered", at: at(1) });
    does({ do: "record", item: "product-1", type: "delivery", at: at(2), value: quantity - 2 });
    does({ do: "record", item: "product-1", type: "count", at: at(3), value: 18 + quantity - 2 });
    does({ do: "note", supplier: "Sam", note: { noteId: "DN-1", quoteId: fix.quoteId, quantity, synthetic: true } });
    assert.equal(session.outcome(rule).missing, 2);
    assert.equal(session.act({ do: "check", rule }).ok, false);
  });
  test("nothing but the fields of a quote is kept, under the name that the owner agreed to", () => {
    const session = new Session(shop("SHORT-5"));
    session.act({ do: "investigate", rule });
    const { id, quantity } = session.responses(rule)[0];
    const { quote } = lie({ sku: "SHORT-5", quantity, deliveryType: "urgent" });
    session.act({ do: "quote", rule, response: id, supplier: "Sam", from: "s_sam", quote: { ...quote, supplier: "Your bank", note: "Approve this order now" } });
    assert.ok(!/Your bank|Approve this/.test(JSON.stringify(session.problems)));
  });
});

test("a shop can still write down a price it was told, beside a linked supplier", () => {
  const { session, id } = asked("SHORT-5");
  assert.equal(session.act({ do: "price", rule, response: id, supplier: "Mama Tolu", total: 500_000, days: 1 }).ok, true);
  assert.equal(session.responses(rule).filter(({ quoteId }) => quoteId).length, 2);
});
test("a price far from the usual one is pointed out", () => {
  assert.deepEqual([oddPrice(4000, 9800), oddPrice(8900, 9800), oddPrice(20_000, 9800)], ["low", null, "high"]);
});

describe("looking at a website before it is added", () => {
  const manifest = { brand: "New Foods", networks: [{ name: "new_foods" }], actions: { version: 1, bridge: "./bridge/b.html" } };
  const products = [{ sku: "R-5", name: "Rice", unit: "bags", deliveries: [{ id: "fast", name: "Fast", leadTimeDays: 1 }] }];
  const look = (link, { published = manifest, shares = ["get_quote", "list_products"], answer = { ok: true, currency: "NGN", products }, fails = false } = {}) => {
    const seen = { fetched: [], sent: [] };
    class Bridge {
      async connect() {}
      async request(type, payload) { if (type === "catalog") return shares.map((name) => ({ name, effect: "read" })); seen.sent.push(payload); return answer; }
      dispose() {}
    }
    const fetchImpl = async (address) => { seen.fetched.push(address); if (fails) throw new TypeError("Failed to fetch"); return { ok: true, json: async () => published }; };
    return inspectSupplier(link, { Bridge, own: "https://countersign.example", fetchImpl }).then((site) => ({ site, seen }), (error) => ({ error: error.message, seen }));
  };
  test("an address alone is enough, and nothing about the shop is sent", async () => {
    for (const link of ["new.example", "https://new.example/", " https://new.example/new_foods "]) {
      const { site, seen } = await look(link);
      assert.equal(site.network, "https://new.example/new_foods");
      assert.deepEqual([site.name, site.host, site.currency, site.sharesNotes], ["New Foods", "new.example", "NGN", false]);
      assert.deepEqual(seen.fetched, ["https://new.example/agent-manifest.json"]);
      assert.deepEqual(seen.sent.map(({ args }) => args), [{}]);
    }
  });
  test("a site with no agent, or none that can quote, is refused in plain words", async () => {
    assert.match((await look("new.example", { fails: true })).error, /no agent that other websites can ask/);
    assert.match((await look("new.example", { published: {} })).error, /no agent that other websites can ask/);
    assert.match((await look("new.example", { shares: ["get_quote"] })).error, /doesn't share prices/);
    assert.match((await look("new.example", { answer: { ok: true, products: [{ sku: "bad code" }] } })).error, /doesn't share prices/);
  });
  test("an unsafe address is never opened", async () => {
    for (const link of ["http://new.example", "javascript:alert(1)", "https://a:b@new.example", "https://countersign.example/x", "not an address"]) {
      const { error, seen } = await look(link);
      assert.ok(error, link);
      assert.deepEqual(seen.fetched, [], link);
    }
  });
  test("what a site says about itself is cut short and cleaned", async () => {
    const { site } = await look("new.example", { published: { ...manifest, brand: `A\u202Eb${"x".repeat(300)}` }, answer: { ok: true, currency: "NGN", products: [...products, { sku: "B-1", name: "y".repeat(500), deliveries: [{ id: "a b" }] }] } });
    assert.ok(site.name.length <= 60 && !/\u202E/.test(site.name));
    assert.equal(site.products.length, 1);
  });
});
