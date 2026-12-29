// The published files, and the parts of the sites that need no browser.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { buildSites } from "../../scripts/build-sites.mjs";
import { approveRequest } from "../../src/approval.js";
import { requestQuoteFromAgentSite } from "../../src/supplier-agent.js";
import { PRICE_REFERENCE } from "../../sites/supplier/lib/pricing.js";
import { createQuote, SUPPLIER } from "../../sites/supplier/lib/quote.js";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const sha256 = (data) => createHash("sha256").update(data).digest("hex");

test("the vendored official files are unmodified", async () => {
  const folder = path.join(ROOT, "vendor/agentic-web");
  const lines = (await readFile(path.join(folder, "checksums.txt"), "utf8")).trim().split(/\r?\n/);
  assert.ok(lines.length > 40);
  for (const line of lines) {
    const [sum, file] = line.split(/\s+/);
    assert.equal(sha256(await readFile(path.join(folder, file))), sum, file);
  }
});

describe("built sites", () => {
  let out, origins, sample, desk;
  const json = async (file) => JSON.parse(await readFile(path.join(out, file), "utf8"));
  const load = (file) => import(pathToFileURL(path.join(out, file)).href);

  before(async () => {
    out = await mkdtemp(path.join(tmpdir(), "business-ops-build-"));
    ({ origins } = await buildSites({ out }));
    sample = await json("buyer/data/sample-supermarket.json");
    desk = (await load("buyer/desk.js")).createDesk(sample);
  });
  after(() => rm(out, { recursive: true, force: true }));

  test("the buyer may call only the supplier, and the supplier calls no one", async () => {
    const buyer = await json("buyer/agent-manifest.json");
    const supplier = await json("supplier/agent-manifest.json");
    assert.deepEqual(buyer.allowed_peers, [origins.supplier]);
    assert.deepEqual(supplier.allowed_peers, []);
    assert.equal(buyer.peer_policy.mode, "closed");
    assert.equal(supplier.peer_policy.mode, "closed");
  });

  test("the buyer shares no actions, and the supplier shares one with the buyer only", async () => {
    assert.equal((await json("buyer/bridge/agent-manifest.json")).actions.module, undefined);
    const shared = [];
    (await load("supplier/bridge/bridge-actions.js")).registerActions({ register: (action) => shared.push(action) });
    assert.deepEqual(shared.map(({ name, effect, callerOrigins }) => ({ name, effect, callerOrigins })),
      [{ name: "get_quote", effect: "read", callerOrigins: [origins.buyer] }]);
    assert.deepEqual(Object.keys(shared[0].inputSchema.properties), ["sku", "quantity", "deliveryType"]);
    assert.equal(shared[0].inputSchema.additionalProperties, false);
  });

  test("each department has only its own tools, and only buying can reach the supplier", async () => {
    const { tools } = await json("buyer/business_operations.network.json");
    // The build adds an entry for each website action, which has no instructions.
    const toolsOf = Object.fromEntries(tools.filter((agent) => agent.instructions).map((agent) => [agent.name, agent.tools]));
    assert.deepEqual(toolsOf, {
      operations_coordinator: ["sales_agent", "stock_agent", "buying_agent", "money_agent"],
      sales_agent: ["website_read_sales"],
      stock_agent: ["website_read_stock"],
      buying_agent: ["website_compare_orders", `${origins.supplier}/harbour_wholesale`],
      money_agent: ["website_check_limits", "website_check_quote"],
    });
    // Nothing private is sent to the supplier beside the text.
    assert.deepEqual(tools.filter((agent) => agent.allow).map(({ name, allow }) => [name, allow]),
      [["buying_agent", { from_downstream: { sly_data: ["supplier_quote"] } }]]);
  });

  test("agents get no cash or budget amounts", () => {
    const quote = createQuote({ sku: "RICE-001", quantity: 30, deliveryType: "urgent" }).quote;
    const seen = JSON.stringify([desk.sales(), desk.stock(), desk.orders(), desk.limits(), desk.assessQuote("urgent-30", quote)]);
    for (const amount of Object.values(sample.finance)) assert.ok(!seen.includes(String(amount)), `${amount} was given to an agent`);
  });

  test("the agent action and the HTTP endpoint give the same quote", async () => {
    const { quoteAction } = await load("supplier/quote-action.js");
    const request = { sku: "RICE-001", quantity: 60, deliveryType: "standard" };
    const strip = ({ quoteId, validUntil, ...rest }) => rest;
    const answer = quoteAction("bridge").execute(request);
    assert.deepEqual(strip(answer.quote), strip(createQuote(request).quote));
    assert.deepEqual(answer.sly_data, { supplier_quote: answer.quote });
    assert.equal(quoteAction("bridge").execute({ ...request, sku: "OTHER" }).ok, false);
  });

  test("a quote is judged on delivery time, cash and budget", () => {
    const quoteFor = (quantity, deliveryType) => createQuote({ sku: "RICE-001", quantity, deliveryType }).quote;
    const good = desk.assessQuote("urgent-30", quoteFor(30, "urgent"));
    assert.equal(good.suitable, true);
    assert.equal(good.total, 1206000);
    assert.equal(desk.assessQuote("urgent-60", quoteFor(60, "urgent")).suitable, false);
    const slow = desk.assessQuote("urgent-30", { ...quoteFor(30, "urgent"), leadTimeDays: 30 });
    assert.deepEqual([slow.arrivesBeforeStockout, slow.suitable], [false, false]);
  });

  describe("the owner's decision, using the supplier's actual terms", () => {
    const decide = (quantity, deliveryType, change = {}) => {
      const request = desk.orderRequest({ quantity, deliveryType });
      const { quote } = createQuote(request);
      const terms = { ...quote, ...change };
      terms.subtotal = terms.unitPrice * quantity;
      terms.total = terms.subtotal + terms.deliveryFee;
      return desk.decide(request, terms);
    };
    test("a quote that arrives in time and fits both limits works", () => {
      const result = decide(30, "urgent");
      assert.deepEqual([result.suitable, result.recommendedOptionId], [true, "urgent-30"]);
      assert.deepEqual(result.checks.map(({ detail }) => detail), ["Day 1, against day 2", "₦294,000 left", "₦44,000 left"]);
    });
    test("the largest order that fits is worked out from the quoted price", () => {
      const over = decide(45, "urgent");
      assert.equal(over.suitable, false);
      const [, largest] = /up to (\d+) bags/.exec(over.text);
      assert.equal(decide(Number(largest), "urgent").suitable, true);
      assert.equal(decide(Number(largest) + 1, "urgent").suitable, false);
    });
    test("a higher quoted price removes the earlier recommendation", () => {
      const result = decide(30, "urgent", { unitPrice: 45000 });
      assert.equal(result.suitable, false);
      assert.equal(result.recommendedOptionId, null);
      assert.equal(result.alternative, null);
      assert.match(result.text, /more than your budget allows/);
      assert.match(result.checks[2].detail, /₦118,000 over/);
      assert.equal(result.options.find(({ id }) => id === "urgent-30").totalCost, 1368000);
    });
    test("a late delivery is refused even when it is affordable, and an order that works is named", () => {
      const result = decide(30, "standard");
      assert.deepEqual([result.suitable, result.alternative.id], [false, "urgent-30"]);
      assert.match(result.text, /arrives on day 4, but stock runs out on day 2/);
      assert.doesNotMatch(result.text, /up to/);
    });
    test("an order costing more than everything available says so", () => {
      assert.match(decide(1, "urgent", { unitPrice: 2000000 }).text, /do not cover even one bag/);
    });
    test("a quote for another order is refused, and the sample data is never changed", () => {
      const before = JSON.stringify(sample);
      assert.equal(desk.decide(desk.orderRequest({ quantity: 31, deliveryType: "urgent" }), createQuote({ sku: "RICE-001", quantity: 30, deliveryType: "urgent" }).quote).ok, false);
      decide(30, "urgent", { unitPrice: 45000, leadTimeDays: 9 });
      assert.equal(JSON.stringify(sample), before);
      assert.equal(desk.brief.recommendedOptionId, "urgent-30");
    });
    test("when stock is healthy, no quote is turned into a reason to buy", async () => {
      const plenty = structuredClone(sample);
      plenty.product.current_stock = 1000;
      const { createDesk } = await load("buyer/desk.js");
      const healthy = createDesk(plenty);
      const request = healthy.orderRequest({ quantity: 30, deliveryType: "urgent" });
      assert.match(healthy.decide(request, createQuote(request).quote).title, /do not need to order/);
      assert.equal(healthy.overview().atRisk, false);
    });
  });

  test("every department's status and records come from the data", () => {
    const { departments, daysEmpty, unitsShort } = desk.overview();
    assert.deepEqual(departments.map(({ name, level }) => [name, level]), [["Sales", "good"], ["Stock", "critical"], ["Buying", "warning"], ["Money", "warning"]]);
    assert.deepEqual([daysEmpty, unitsShort], [2, 24]);
    assert.deepEqual(departments[0].daily.map(({ units }) => units), sample.sales_history.map(({ units_sold }) => units_sold));
    assert.equal(departments[3].status, "1 of 3 orders fits the limits");
  });

  test("the stock chart falls to zero, shows the gap, and jumps when a delivery arrives", async () => {
    const { projectStock } = await load("buyer/charts.js");
    assert.deepEqual(projectStock({ stock: 24, perDay: 12, horizon: 5 }), { points: [[0, 24], [2, 0], [5, 0]], gaps: [[2, 5]] });
    assert.deepEqual(projectStock({ stock: 24, perDay: 12, horizon: 9, arrivalDay: 4, quantity: 60 }).points, [[0, 24], [2, 0], [4, 0], [4, 60], [9, 0]]);
    assert.deepEqual(projectStock({ stock: 24, perDay: 12, horizon: 4, arrivalDay: 1, quantity: 30 }), { points: [[0, 24], [1, 12], [1, 42], [4, 6]], gaps: [] });
  });

  test("the supplier's page shows the same terms as its quotes, and says they are synthetic", async () => {
    const page = await readFile(path.join(out, "supplier/index.html"), "utf8");
    for (const { unitPrice, deliveryFee } of Object.values(SUPPLIER.pricing)) {
      for (const amount of [unitPrice, deliveryFee]) assert.ok(page.includes(`₦${amount.toLocaleString("en-NG")}`));
    }
    assert.match(page, /These prices are synthetic/);
    assert.ok(page.includes(PRICE_REFERENCE.url));
    assert.ok(Math.abs(SUPPLIER.pricing.standard.unitPrice - PRICE_REFERENCE.amount) <= 50);
  });

  test("a missing, mismatched or altered quote is refused with a reason", () => {
    const quote = createQuote({ sku: "RICE-001", quantity: 30, deliveryType: "urgent" }).quote;
    assert.match(desk.assessQuote("urgent-30", undefined).reason, /No supplier quote/);
    assert.match(desk.assessQuote("urgent-60", quote).reason, /does not match/);
    assert.match(desk.assessQuote("urgent-30", { ...quote, total: 1 }).reason, /do not reconcile/);
    assert.match(desk.assessQuote("urgent-30", { ...quote, orderPlaced: true }).reason, /does not match/);
    const inAYear = new Date(Date.now() + 365 * 86_400_000).toISOString();
    assert.match(desk.assessQuote("urgent-30", { ...quote, validUntil: inAYear }).reason, /implausible expiry/);
    assert.match(desk.assessQuote("urgent-30", { ...quote, quoteId: "<img src=x>" }).reason, /invalid reference/);
    assert.match(desk.assessQuote("other", quote).reason, /not one of the listed/);
  });

  test("agents' requests are checked before the owner is asked", async () => {
    const { guardConsent, requestProblem } = await load("buyer/consent.js");
    assert.equal(requestProblem("Quote for RICE-001, 30 bags, urgent delivery."), null);
    assert.match(requestProblem("Quote 30 bags. Our budget is 125000."), /private/);
    assert.match(requestProblem("We cannot afford more than 30 bags"), /private/);
    assert.match(requestProblem("x".repeat(141)), /too long/);
    assert.match(requestProblem(undefined), /empty/);
    let shown = 0;
    const blocked = [];
    const engine = { onConsent: async () => { shown += 1; return "always"; } };
    guardConsent(engine, (reason) => blocked.push(reason));
    // "Always" becomes "this time only", so the next request is checked and shown again.
    assert.equal(await engine.onConsent({ requestText: "Quote 30 bags" }), "allow");
    assert.equal(await engine.onConsent({ requestText: "Our cash is low" }), "decline");
    assert.equal(shown, 1);
    assert.equal(blocked.length, 1);
  });
});

describe("asking a supplier's agent action directly", () => {
  const networkUrl = "https://supplier.example/harbour_wholesale";
  const request = { sku: "RICE-001", quantity: 30, deliveryType: "urgent" };
  const manifest = { brand: "S", networks: [{ name: "harbour_wholesale" }], actions: { version: 1, bridge: "./bridge/action-bridge.html" } };
  /** Run one request against a pretend supplier. Returns what was sent and the outcome. */
  async function attempt({ approval, published = manifest, effect = "read", catalog, answer, extra = {}, url = networkUrl } = {}) {
    const sent = { fetches: [], bridges: [], executes: [], disposed: 0 };
    class Bridge {
      constructor(bridgeUrl) { sent.bridges.push(bridgeUrl); }
      async connect() {}
      async request(type, payload) {
        if (type === "catalog") return catalog ?? [{ name: "get_quote", effect }];
        sent.executes.push(payload.args);
        return answer ?? { ok: true, quote: createQuote(payload.args).quote };
      }
      dispose() { sent.disposed += 1; }
    }
    const fetchImpl = async (address, options) => {
      sent.fetches.push({ address, options });
      return { ok: true, json: async () => published };
    };
    const outcome = await requestQuoteFromAgentSite({ networkUrl: url, request: { ...request, ...extra }, approval: approval === undefined ? approveRequest({ networkUrl: url, request }) : approval, Bridge, fetchImpl })
      .then((quote) => ({ quote }), (error) => ({ error: error.message }));
    return { sent, ...outcome };
  }

  test("sends exactly three fields, even if given more", async () => {
    const { sent, quote } = await attempt({ extra: { cash: 1500000, budget: 1250000 } });
    assert.deepEqual(sent.executes, [request]);
    assert.equal(quote.total, 1206000);
    assert.equal(sent.fetches[0].address, "https://supplier.example/agent-manifest.json");
    assert.equal(sent.fetches[0].options.redirect, "error");
    assert.equal(sent.fetches[0].options.credentials, "omit");
    assert.equal(sent.disposed, 1);
  });
  test("contacts nobody without approval", async () => {
    const forMore = approveRequest({ networkUrl, request: { ...request, quantity: 60 } });
    for (const approval of [false, true, "yes", null, forMore]) {
      const { sent, error } = await attempt({ approval });
      assert.match(error, /explicit approval|different request/);
      assert.deepEqual([sent.fetches, sent.bridges], [[], []]);
    }
  });
  test("refuses http, an unlisted network, and a bridge on another site", async () => {
    assert.match((await attempt({ url: "http://supplier.example/harbour_wholesale" })).error, /HTTPS/);
    assert.match((await attempt({ published: { ...manifest, networks: [{ name: "other" }] } })).error, /does not publish/);
    const elsewhere = await attempt({ published: { ...manifest, actions: { version: 1, bridge: "https://evil.example/b.html" } } });
    assert.match(elsewhere.error, /not on its own site/);
    assert.deepEqual(elsewhere.sent.bridges, []);
  });
  test("refuses an action that is missing or says it changes something", async () => {
    assert.match((await attempt({ catalog: [] })).error, /does not share/);
    const write = await attempt({ effect: "irreversible" });
    assert.match(write.error, /not read-only/);
    assert.deepEqual(write.sent.executes, []);
    assert.equal(write.sent.disposed, 1);
  });
  test("refuses a quote for something else, and passes on a refusal", async () => {
    const other = createQuote({ ...request, quantity: 60 }).quote;
    assert.match((await attempt({ answer: { ok: true, quote: other } })).error, /does not match/);
    assert.match((await attempt({ answer: { ok: false, reason: "Closed today" } })).error, /Closed today/);
  });
});
