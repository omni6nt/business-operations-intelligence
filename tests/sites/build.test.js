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
import { PRODUCTS as SECOND_PRODUCTS } from "../../sites/second/lib/pricing.js";
import { PRICE_REFERENCE, PRODUCTS } from "../../sites/supplier/lib/pricing.js";
import { createQuote } from "../../sites/supplier/lib/quote.js";
import { Session } from "../../src/session.js";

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
  let out, origins, samples;
  const json = async (file) => JSON.parse(await readFile(path.join(out, file), "utf8"));
  const load = (file) => import(pathToFileURL(path.join(out, file)).href);

  before(async () => {
    out = await mkdtemp(path.join(tmpdir(), "business-ops-build-"));
    ({ origins } = await buildSites({ out }));
    samples = await Promise.all((JSON.parse(await readFile(path.join(ROOT, "companies/index.json"), "utf8"))).map((id) => json(`buyer/companies/${id}.json`)));
  });
  after(() => rm(out, { recursive: true, force: true }));

  test("the buyer may call only the suppliers, and they call no one", async () => {
    const buyer = await json("buyer/agent-manifest.json");
    const supplier = await json("supplier/agent-manifest.json");
    assert.deepEqual(buyer.allowed_peers, [origins.supplier, origins.second]);
    for (const site of ["supplier", "second"]) assert.deepEqual((await json(`${site}/agent-manifest.json`)).allowed_peers, []);
    assert.equal(buyer.peer_policy.mode, "closed");
    assert.equal(supplier.peer_policy.mode, "closed");
  });

  test("the buyer shares only its stateless check, with everyone, and the supplier a price, a delivery note and a product list with the buyer", async () => {
    const shared = async (site) => { const list = []; (await load(`${site}/bridge/bridge-actions.js`)).registerActions({ register: (action) => list.push(action) }); return list.map(({ name, effect, callerOrigins, availability }) => ({ name, effect, callerOrigins, availability })); };
    assert.deepEqual(await shared("buyer"), [{ name: "check_operations", effect: "read", callerOrigins: ["*"], availability: "bridge" }]);
    for (const site of ["supplier", "second", "third"]) assert.deepEqual(await shared(site), ["get_quote", "get_delivery_note", "list_products"].map((name) => ({ name, effect: "read", callerOrigins: [origins.buyer], availability: "bridge" })));
  });

  test("the shared check gives the engine's own answer, and refuses what it cannot read", async () => {
    const { checkAction } = await load("buyer/check-action.js");
    const { execute } = checkAction("bridge", ["*"]);
    for (const { company, entries, startsAt } of samples) {
      const answer = execute({ company: JSON.stringify(company), records: JSON.stringify(entries), now: startsAt });
      const { results } = new Session({ company, entries, startsAt }).detect();
      assert.deepEqual(answer.results.map(({ rule, state, reason, evidence }) => [rule, state, reason, evidence]), results.map(({ rule, state, reason, evidence }) => [rule, state, reason, evidence.map(({ id }) => id)]));
    }
    const [{ company, startsAt }] = samples;
    assert.equal(execute({ company: "{", records: "[]", now: startsAt }).ok, false);
    assert.equal(execute({ company: "{}", records: "[]", now: startsAt }).ok, false);
    assert.equal(execute({ company: JSON.stringify(company), records: "[]", now: "today" }).ok, false);
    assert.equal(execute({ company: JSON.stringify(company), records: JSON.stringify(Array(501).fill({})), now: startsAt }).ok, false);
  });

  test("the site pays for the AI on every site, with no key in any published file", async () => {
    for (const site of ["buyer", "supplier", "second", "third"]) {
      const { llm_router: router } = await json(`${site}/agent-manifest.json`);
      assert.deepEqual(router, { base_url: `${origins.buyer}/api/ai/v1`, publisher_funded: true, mock: false, byok_router: "https://api.otari.ai/api/v1" });
    }
  });

  test("without AI credit, every site asks for the visitor's own account and never names the site's router", async () => {
    const folder = await mkdtemp(path.join(tmpdir(), "business-ops-own-ai-"));
    try {
      await buildSites({ out: folder, funded: false });
      for (const site of ["buyer", "supplier", "second", "third"]) {
        const { llm_router: router } = JSON.parse(await readFile(path.join(folder, site, "agent-manifest.json"), "utf8"));
        assert.deepEqual(router, { base_url: "https://api.otari.ai/api/v1", publisher_funded: false, mock: false, byok_router: "https://api.otari.ai/api/v1" });
      }
      assert.match(await readFile(path.join(folder, "buyer/config.js"), "utf8"), /SITE_PAYS_FOR_AI = false/);
    } finally { await rm(folder, { recursive: true, force: true }); }
  });

  test("no agent has a tool that chooses, approves, assigns, records or closes", async () => {
    const { tools } = await json("buyer/countersign.network.json");
    const toolsOf = Object.fromEntries(tools.filter((agent) => agent.instructions).map((agent) => [agent.name, agent.tools]));
    assert.deepEqual(toolsOf, {
      floor_lead: ["website_read_floor", "website_show_problem", "investigator", "fixer", "supplier_price"],
      investigator: ["website_read_problem"],
      fixer: ["website_compare_fixes"],
      supplier_price: ["website_compare_fixes", "website_use_quote", `${origins.supplier}/harbour_wholesale`, `${origins.second}/oakmere_foods`, "linked_supplier", "second_linked_supplier"],
    });
    // Nothing private is sent to the supplier beside the text.
    assert.deepEqual(tools.filter((agent) => agent.allow).map(({ name, allow }) => [name, allow]), [["supplier_price", { from_downstream: { sly_data: ["supplier_quote", "oakmere_quote"] } }]]);
    const code = await readFile(path.join(ROOT, "sites/buyer/site-actions.js"), "utf8");
    assert.deepEqual([...code.matchAll(/do: "(\w+)"/g)].map(([, step]) => step).sort(), ["investigate", "quote"]);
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

  test("the supplier's page shows the same terms as its quotes, and says they are made up", async () => {
    const page = await readFile(path.join(out, "supplier/index.html"), "utf8");
    for (const { bulk, deliveries } of Object.values(PRODUCTS)) {
      for (const amount of [bulk.unitPrice, ...Object.values(deliveries).flatMap(({ unitPrice, deliveryFee }) => [unitPrice, deliveryFee])]) assert.ok(page.includes(`₦${amount.toLocaleString("en-NG")}`), String(amount));
    }
    assert.match(page, /Every other figure is invented/);
    assert.ok(page.includes(PRICE_REFERENCE.url));
    assert.ok(Math.abs(PRODUCTS["RICE-001"].deliveries.standard.unitPrice - PRICE_REFERENCE.amount) <= 50);
  });

  test("every company that names suppliers asks each one for things it sells", async () => {
    const sites = { harbour_wholesale: "supplier", oakmere_foods: "second" };
    for (const { company } of samples) for (const { supplier, alsoSoldBy = [], orderOptions } of company.items.filter((item) => item.supplier)) {
      for (const { id, sku } of [supplier, ...alsoSoldBy]) {
        const { createQuote: quote } = await load(`${sites[id]}/lib/quote.js`);
        for (const { quantity, delivery } of orderOptions) assert.equal(quote({ sku, quantity, deliveryType: delivery }).ok, true, `${id} ${sku} ${quantity} ${delivery}`);
      }
    }
  });

  test("a supplier answers for its own references only, and its page shows its own terms", async () => {
    const [first, second] = [await load("supplier/lib/quote.js"), await load("second/lib/quote.js")];
    const mine = second.referenceFor({ sku: "OAK-25", quantity: 40, deliveryType: "urgent" });
    assert.match(mine, /^OF-OU40-/);
    assert.equal(second.createDeliveryNote({ quoteId: mine }).note.quantity, 40);
    assert.equal(first.createDeliveryNote({ quoteId: mine }).ok, false);
    assert.equal(second.createDeliveryNote({ quoteId: first.referenceFor({ sku: "RICE-001", quantity: 40, deliveryType: "urgent" }) }).ok, false);
    const page = await readFile(path.join(out, "second/index.html"), "utf8");
    for (const { bulk, deliveries } of Object.values(SECOND_PRODUCTS)) for (const amount of [bulk.unitPrice, ...Object.values(deliveries).flatMap(({ unitPrice, deliveryFee }) => [unitPrice, deliveryFee])]) assert.ok(page.includes(`₦${amount.toLocaleString("en-NG")}`), String(amount));
    assert.match(page, /invented prices/);
    assert.ok(!/Harbour/.test(page));
  });

  test("the page's code names nothing that belongs to one company", async () => {
    const files = ["app.js", "floor.js", "problem.js", "views.js", "charts.js", "parts.js", "store.js", "facts.js", "ask.js", "site-actions.js"];
    const code = (await Promise.all(files.map((file) => readFile(path.join(ROOT, "sites/buyer", file), "utf8")))).join("\n").toLowerCase();
    for (const { company } of samples) for (const { id, name } of [...company.items, ...company.rules]) for (const word of [id, name].filter(Boolean)) assert.ok(!new RegExp(`\\b${word.toLowerCase()}\\b`).test(code), word);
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
  async function attempt({ approval, published = manifest, effect = "read", catalog, answer, extra = {}, url = networkUrl, slow = 0 } = {}) {
    const sent = { fetches: [], bridges: [], executes: [], disposed: 0 };
    class Bridge {
      constructor(bridgeUrl) { sent.bridges.push(bridgeUrl); }
      async connect() { if (sent.bridges.length <= slow) throw new Error("Action bridge unavailable."); }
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
  test("a slow first connection gets one more try, and asks for the price once", async () => {
    const once = await attempt({ slow: 1 });
    assert.deepEqual([once.quote?.total, once.sent.bridges.length, once.sent.executes.length, once.sent.disposed], [1206000, 2, 1, 2]);
    const never = await attempt({ slow: 9 });
    assert.match(never.error, /unavailable/);
    assert.deepEqual([never.sent.bridges.length, never.sent.executes.length, never.sent.disposed], [2, 0, 2]);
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
