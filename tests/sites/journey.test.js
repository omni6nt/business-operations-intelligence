// Runs both sites in real Chrome on two HTTPS origins, with a scripted model.
// Skipped, not passed, when Chrome is not installed. Set CHROME to its path if needed.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";

import { buildSites } from "../../scripts/build-sites.mjs";
import { Chrome, findChrome } from "./harness/chrome.js";
import { TEST_KEY, answerDialog, askAssistant, openSite, pressAsk, shownQuote } from "./harness/journey.js";
import { ScriptedModel } from "./harness/model.js";
import { MODEL_HOST, TestWeb } from "./harness/web.js";

const executable = findChrome();
const skip = !executable ? "Chrome was not found. Set CHROME to its path."
  : typeof WebSocket === "undefined" ? "Browser tests need Node 22 or newer." : false;

describe("the two sites in Chrome", { skip }, () => {
  let out, origins, web, chrome, page, model, buyer, supplier, finance;

  before(async () => {
    out = await mkdtemp(path.join(tmpdir(), "business-ops-sites-"));
    ({ origins } = await buildSites({ out }));
    ({ finance } = JSON.parse(await readFile(path.join(out, "buyer/data/sample-supermarket.json"), "utf8")));
    buyer = new URL(origins.buyer).host;
    supplier = new URL(origins.supplier).host;
    web = await new TestWeb({ [buyer]: path.join(out, "buyer"), [supplier]: path.join(out, "supplier") }).start();
    chrome = await Chrome.start(executable, [buyer, supplier, MODEL_HOST], web.port, web);
  });
  after(async () => {
    await chrome?.stop();
    await web?.stop();
    await rm(out, { recursive: true, force: true });
  });
  beforeEach(() => use());

  const use = (options) => web.reset(model = new ScriptedModel(options));
  async function visit(options) {
    await page?.close();
    page = await openSite(chrome, `${origins.buyer}/`, options);
  }
  /** Change one published file. A failed edit must not pass for a result. */
  const edit = (url, from, to) => web.override(url, (text) => {
    if (!text.includes(from)) throw new Error(`not found: ${from}`);
    return text.replace(from, () => to);
  });
  const supplierCode = (from, to) => edit(`${origins.supplier}/lib/quote.js`, from, to);
  function assertNothingPrivateLeft() {
    for (const request of [...web.to(supplier), ...web.to(MODEL_HOST)]) {
      const sent = JSON.stringify([request.url, request.body, request.host === supplier ? request.headers : null]);
      for (const amount of Object.values(finance)) assert.ok(!sent.includes(String(amount)), `${amount} went to ${request.host}`);
      if (request.host === supplier) assert.ok(!sent.includes(TEST_KEY));
    }
  }

  describe("without an AI key", () => {
    test("the owner approves one exact request, and the supplier's quote comes back", async () => {
      await visit();
      assert.equal(web.to(supplier).length, 0, "the supplier was contacted before approval");
      const dialog = await pressAsk(page, "urgent-30");
      for (const part of [supplier, "RICE-001", "30 bags", "urgent"]) assert.ok(dialog.includes(part), part);
      assert.equal(web.to(supplier).length, 0, "the supplier was contacted before approval");
      await answerDialog(page, "yes");
      const { state, text } = await shownQuote(page);
      assert.equal(state, "suitable");
      assert.match(text, /₦114,000, 1 day/);
      assert.match(text, /not an order/);
      assert.ok(web.to(supplier).some(({ path: file }) => file === "/bridge/action-bridge.html"));
      assert.equal(web.to(MODEL_HOST).length, 0);
      assertNothingPrivateLeft();
    });
    test("cancelling contacts nobody", async () => {
      await visit();
      await pressAsk(page, "urgent-30");
      await answerDialog(page, "no");
      assert.match((await shownQuote(page)).text, /not contacted/);
      assert.equal(web.to(supplier).length, 0);
    });
    test("the supplier's own price and delivery time decide, not the estimate", async () => {
      supplierCode("unitPrice: 3200, deliveryFee: 18000, leadTimeDays: 1", "unitPrice: 9000, deliveryFee: 18000, leadTimeDays: 5");
      await visit();
      await pressAsk(page, "urgent-30");
      await answerDialog(page, "yes");
      const { state, text } = await shownQuote(page);
      assert.equal(state, "unsuitable");
      assert.match(text, /₦288,000, 5 day.*runs out: no.*cash: no.*budget: no/);
    });
    test("an altered total is refused", async () => {
      supplierCode("      total,", "      total: 1,");
      await visit();
      await pressAsk(page, "urgent-30");
      await answerDialog(page, "yes");
      const { state, text } = await shownQuote(page);
      assert.equal(state, "failed");
      assert.match(text, /do not reconcile/);
    });
    test("a supplier that is down gives a clear message", async () => {
      web.override(`${origins.supplier}/agent-manifest.json`, { status: 503 });
      await visit();
      await pressAsk(page, "urgent-30");
      await answerDialog(page, "yes");
      assert.equal((await shownQuote(page)).state, "failed");
    });
    test("a site that is not the listed buyer gets no quotation action", async () => {
      edit(`${origins.supplier}/bridge/bridge-actions.js`, origins.buyer, "https://someone-else.example");
      await visit();
      await pressAsk(page, "urgent-30");
      await answerDialog(page, "yes");
      assert.match((await shownQuote(page)).text, /does not share quotations/);
    });
  });

  describe("with the assistant", () => {
    const QUESTION = "Rice is running low. Get a quote for the best option.";

    test("the departments investigate, the owner approves, and the page checks the quote", async () => {
      await visit({ key: TEST_KEY });
      const { error, cards } = await askAssistant(page, QUESTION, {
        onCard: () => assert.equal(web.to(supplier).length, 0, "the supplier was contacted before approval"),
      });
      assert.equal(error, undefined);
      assert.equal(cards.length, 1);
      assert.ok(cards[0].includes(supplier));
      assert.match(cards[0], /Quote for RICE-001, 30 bags, urgent delivery\./);
      assert.deepEqual(new Set(model.requests.map(({ agent }) => agent)),
        new Set(["coordinator", "sales", "stock", "buying", "money", "supplier"]));
      const checked = model.requests.filter(({ agent }) => agent === "money").at(-1).results.at(-1);
      assert.match(checked, /"total":114000/);
      assert.match(checked, /"suitable":true/);
      const shown = await shownQuote(page);
      assert.equal(shown.state, "suitable");
      assert.match(shown.text, /₦114,000/);
      assertNothingPrivateLeft();
    });
    test("no agent is given a cash or budget amount, and the key goes only to the AI provider", async () => {
      await visit({ key: TEST_KEY });
      await askAssistant(page, QUESTION);
      assert.ok(model.requests.length > 8);
      for (const { agent, raw } of model.requests) {
        for (const amount of Object.values(finance)) assert.ok(!raw.includes(String(amount)), `${agent} saw ${amount}`);
        assert.ok(!raw.includes(TEST_KEY));
      }
      for (const { host, headers, url } of web.requests) {
        if (host !== MODEL_HOST) assert.ok(!JSON.stringify([headers, url]).includes(TEST_KEY), host);
      }
    });
    test("declining contacts nobody, and no quote is claimed", async () => {
      await visit({ key: TEST_KEY });
      await askAssistant(page, QUESTION, { answer: "decline" });
      assert.equal(web.to(supplier).length, 0);
      const shown = await shownQuote(page);
      assert.equal(shown.state, "failed");
      assert.match(shown.text, /No supplier quote/);
    });
    test("a request that mentions the budget is blocked before any card", async () => {
      use({ ask: "Quote 30 bags of RICE-001. Our budget is tight." });
      await visit({ key: TEST_KEY });
      const { cards } = await askAssistant(page, QUESTION);
      assert.deepEqual(cards, []);
      assert.equal(web.to(supplier).length, 0);
    });
    test("the second request in a chat is asked about again", async () => {
      await visit({ key: TEST_KEY });
      await askAssistant(page, QUESTION, { answer: "always" });
      const { cards } = await askAssistant(page, QUESTION);
      assert.equal(cards.length, 1);
    });
    test("a quote for a different quantity is refused by code", async () => {
      use({ quoteFor: { sku: "RICE-001", quantity: 60, deliveryType: "urgent" } });
      await visit({ key: TEST_KEY });
      await askAssistant(page, QUESTION);
      const shown = await shownQuote(page);
      assert.equal(shown.state, "failed");
      assert.match(shown.text, /does not match/);
    });
    test("an old quote is not used for a later message", async () => {
      await visit({ key: TEST_KEY });
      await askAssistant(page, QUESTION);
      assert.equal((await shownQuote(page)).state, "suitable");
      await askAssistant(page, QUESTION, { answer: "decline" });
      assert.equal((await shownQuote(page)).state, "failed");
    });
  });
});
