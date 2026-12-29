// The published files, and the parts of the sites that need no browser.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { buildSites } from "../../scripts/build-sites.mjs";
import { requestQuoteFromAgentSite } from "../../src/supplier-agent.js";
import { createQuote } from "../../sites/supplier/lib/quote.js";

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
    assert.equal(good.total, 114000);
    assert.equal(desk.assessQuote("urgent-60", quoteFor(60, "urgent")).suitable, false);
    const slow = desk.assessQuote("urgent-30", { ...quoteFor(30, "urgent"), leadTimeDays: 30 });
    assert.deepEqual([slow.arrivesBeforeStockout, slow.suitable], [false, false]);
  });

  test("a missing, mismatched or altered quote is refused with a reason", () => {
    const quote = createQuote({ sku: "RICE-001", quantity: 30, deliveryType: "urgent" }).quote;
    assert.match(desk.assessQuote("urgent-30", undefined).reason, /No supplier quote/);
    assert.match(desk.assessQuote("urgent-60", quote).reason, /does not match/);
    assert.match(desk.assessQuote("urgent-30", { ...quote, total: 1 }).reason, /do not reconcile/);
    assert.match(desk.assessQuote("urgent-30", { ...quote, orderPlaced: true }).reason, /does not match/);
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
  async function attempt({ approved = true, published = manifest, effect = "read", catalog, answer, extra = {}, url = networkUrl } = {}) {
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
    const outcome = await requestQuoteFromAgentSite({ networkUrl: url, request: { ...request, ...extra }, approved, Bridge, fetchImpl })
      .then((quote) => ({ quote }), (error) => ({ error: error.message }));
    return { sent, ...outcome };
  }

  test("sends exactly three fields, even if given more", async () => {
    const { sent, quote } = await attempt({ extra: { cash: 150000, budget: 125000 } });
    assert.deepEqual(sent.executes, [request]);
    assert.equal(quote.total, 114000);
    assert.equal(sent.fetches[0].address, "https://supplier.example/agent-manifest.json");
    assert.equal(sent.fetches[0].options.redirect, "error");
    assert.equal(sent.fetches[0].options.credentials, "omit");
    assert.equal(sent.disposed, 1);
  });
  test("contacts nobody without approval", async () => {
    for (const approved of [false, "yes", undefined]) {
      const { sent, error } = await attempt({ approved: approved ?? null });
      assert.match(error, /explicit approval/);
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
