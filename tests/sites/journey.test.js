// Runs both sites in real Chrome on two HTTPS origins, with a scripted model.
// Skipped, not passed, when Chrome is not installed. Set CHROME to its path if needed.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { pathToFileURL } from "node:url";

import { buildSites } from "../../scripts/build-sites.mjs";
import { Chrome, findChrome } from "./harness/chrome.js";
import { TEST_KEY, answerDialog, askAssistant, openSample, openSite, reviewOrder, shownDecision, shownOptions } from "./harness/journey.js";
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
    process.env.BUYER_ORIGIN = origins.buyer;
    process.env.VERCEL_ENV = "production";
    web.functions = { [supplier]: (await import(pathToFileURL(path.join(out, "supplier/api/quote.js")).href)).default };
    chrome = await Chrome.start(executable, [buyer, supplier, MODEL_HOST], web.port, web);
  });
  after(async () => {
    await chrome?.stop();
    await web?.stop();
    delete process.env.BUYER_ORIGIN;
    delete process.env.VERCEL_ENV;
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
  const supplierCode = (file, from, to) => edit(`${origins.supplier}/lib/${file}`, from, to);
  function assertNothingPrivateLeft() {
    for (const request of [...web.to(supplier), ...web.to(MODEL_HOST)]) {
      const sent = JSON.stringify([request.url, request.body, request.host === supplier ? request.headers : null]);
      for (const amount of Object.values(finance)) assert.ok(!sent.includes(String(amount)), `${amount} went to ${request.host}`);
      if (request.host === supplier) assert.ok(!sent.includes(TEST_KEY));
    }
  }

  describe("without an AI key", () => {
    const URGENT_30 = { quantity: 30, deliveryType: "urgent" };
    /** Open the sample, set out an order, approve it and return what the owner sees. */
    async function quoteFor(order) {
      await visit();
      await openSample(page);
      await reviewOrder(page, order);
      await answerDialog(page, "yes");
      return shownDecision(page);
    }

    test("the page opens on one action, and the sample shows the problem with its records", async () => {
      await visit();
      assert.equal(await page.run(() => document.querySelector("#workspace").hidden), true);
      assert.equal(await page.run(() => document.querySelector("#start").textContent), "Open the supplier quote demo");
      await openSample(page);
      const seen = await page.run(() => {
        for (const box of document.querySelectorAll(".department")) box.open = true;
        return {
          landingHidden: document.querySelector("#landing").hidden,
          problem: document.querySelector(".problem").innerText,
          chart: document.querySelector("#runway svg").getAttribute("aria-label"),
          departments: [...document.querySelectorAll(".department")].map((box) => box.innerText),
          state: document.querySelector("#decision").dataset.state,
        };
      });
      assert.equal(seen.landingHidden, true);
      assert.match(seen.problem, /run out in 2 days/);
      assert.match(seen.problem, /empty for 2 days, and you miss about 24 bags/);
      assert.match(seen.chart, /from 24 bags today to zero in 2 days/);
      assert.equal(seen.departments.length, 4);
      assert.match(seen.departments[0], /27 Dec\s+14/);
      assert.match(seen.departments[1], /24 ÷ 12 = 2 days/);
      assert.match(seen.departments[2], /Urgent delivery\s+1 day, ₦18,000/);
      assert.match(seen.departments[3], /₦1,250,000/);
      assert.equal(seen.state, "none");
      assert.equal(web.to(supplier).length, 0);
    });

    test("the options are compared, and choosing one fills in the request", async () => {
      await visit();
      await openSample(page);
      const options = await shownOptions(page);
      assert.deepEqual(Object.values(options).map(({ cost }) => cost), ["₦2,394,000", "₦1,206,000", "₦2,384,000"]);
      assert.deepEqual(Object.values(options).map(({ recommended }) => recommended), [false, true, false]);
      assert.deepEqual(options["standard-60"].passed, [false, false, false]);
      await page.run(() => document.querySelector('[data-option="standard-60"] .choose').click());
      const form = await page.run(() => {
        const { quantity, deliveryType } = document.querySelector("#order-form").elements;
        return { quantity: quantity.value, deliveryType: deliveryType.value, estimate: document.querySelector("#estimate").innerText };
      });
      assert.deepEqual([form.quantity, form.deliveryType], ["60", "standard"]);
      assert.match(form.estimate, /₦2,384,000[\s\S]*too late[\s\S]*Over cash and budget/);
    });

    test("the owner approves one exact request, and the quote, expiry and decision come back", async () => {
      await visit();
      await openSample(page);
      const dialog = await reviewOrder(page, URGENT_30);
      for (const part of [supplier, "RICE-001", "30 bags", "urgent", "It is not an order"]) assert.ok(dialog.includes(part), part);
      assert.equal(web.to(supplier).length, 0, "the supplier was contacted before approval");
      await answerDialog(page, "yes");
      const { state, text } = await shownDecision(page);
      assert.equal(state, "suitable");
      for (const part of ["This quote works", "₦1,188,000", "₦18,000", "₦1,206,000", "₦44,000 left", "Not an order. Nothing has been bought, reserved or paid for.", "This page cannot order for you."]) {
        assert.ok(text.includes(part), part);
      }
      assert.match(text, /HW-[0-9A-F]{8}/);
      assert.match(text, /Valid until\s+\d\d:\d\d, (10 min 0|9 min \d+) s left/);
      const options = await shownOptions(page);
      // Only the quoted quantity may be called a quote.
      assert.deepEqual(Object.values(options).map(({ basis }) => basis), ["At the quoted terms", "Quoted by the supplier", "Estimate"]);
      assert.ok(web.to(supplier).some(({ path: file }) => file === "/bridge/action-bridge.html"));
      assert.equal(web.to(MODEL_HOST).length, 0);
      assertNothingPrivateLeft();
    });

    test("cancelling contacts nobody", async () => {
      await visit();
      await openSample(page);
      await reviewOrder(page, URGENT_30);
      await answerDialog(page, "no");
      const { state, text } = await shownDecision(page);
      assert.equal(state, "cancelled");
      assert.match(text, /was not contacted/);
      assert.equal(web.to(supplier).length, 0);
    });

    test("an order that is not a whole number from 1 to 500 cannot be sent", async () => {
      await visit();
      await openSample(page);
      for (const quantity of ["0", "501", "2.5", ""]) {
        await page.run((value) => {
          document.querySelector("#quantity").value = value;
          document.querySelector("#review").click();
        }, quantity);
        assert.equal(await page.run(() => document.querySelector("#supplier-consent")), null, quantity);
      }
      assert.equal(web.to(supplier).length, 0);
    });

    test("the supplier's own price and delivery time decide, not the estimate", async () => {
      supplierCode("pricing.js", "unitPrice: UNIT_PRICE, deliveryFee: 18000, leadTimeDays: 1", "unitPrice: 60000, deliveryFee: 18000, leadTimeDays: 5");
      const { state, text } = await quoteFor(URGENT_30);
      assert.equal(state, "unsuitable");
      assert.match(text, /₦1,818,000/);
      assert.match(text, /arrives on day 5, but stock runs out on day 2/);
      assert.match(text, /more than your cash and your budget allow/);
      const options = await shownOptions(page);
      assert.equal(options["urgent-30"].cost, "₦1,818,000");
      assert.ok(Object.values(options).every(({ recommended }) => !recommended));
    });

    test("an order over the limits gets the largest size that fits", async () => {
      const { state, text } = await quoteFor({ quantity: 45, deliveryType: "urgent" });
      assert.equal(state, "unsuitable");
      assert.match(text, /cover up to 31 bags/);
      assert.match(text, /30 bags with urgent delivery would arrive in time/);
    });

    test("an altered total is refused, and an earlier quote's figures are dropped", async () => {
      assert.equal((await quoteFor(URGENT_30)).state, "suitable");
      supplierCode("quote.js", "      total,", "      total: 1,");
      await reviewOrder(page, URGENT_30);
      await answerDialog(page, "yes");
      await page.until(() => document.querySelector("#decision").dataset.state === "failed", "the refusal");
      const { text } = await shownDecision(page);
      assert.match(text, /do not reconcile/);
      assert.doesNotMatch(text, /₦1,206,000/);
      assert.equal((await shownOptions(page))["urgent-30"].basis, "Estimate");
    });

    test("a quote that expires while the page is open stops being used", async () => {
      supplierCode("quote.js", "10 * 60 * 1000", "4 * 1000");
      assert.equal((await quoteFor(URGENT_30)).state, "suitable");
      await page.until(() => document.querySelector("#decision").dataset.state === "expired", "the expiry");
      assert.match((await shownDecision(page)).text, /has expired/);
      assert.equal((await shownOptions(page))["urgent-30"].basis, "Estimate");
    });

    test("a supplier that is down gives a clear message", async () => {
      web.override(`${origins.supplier}/agent-manifest.json`, { status: 503 });
      const { state, text } = await quoteFor(URGENT_30);
      assert.equal(state, "failed");
      assert.match(text, /could not be read\. Nothing was ordered/);
    });

    test("a site that is not the listed buyer gets no quotation action", async () => {
      edit(`${origins.supplier}/bridge/bridge-actions.js`, origins.buyer, "https://someone-else.example");
      assert.match((await quoteFor(URGENT_30)).text, /does not share quotations/);
    });

    test("the supplier's own form gives a quote on its live address", async () => {
      await page?.close();
      page = await chrome.open(`${origins.supplier}/`);
      await page.until(() => document.querySelector("#assistant-status").textContent.includes("ready"), "the supplier's page");
      await page.run(() => document.querySelector("#quote-form button").click());
      const text = await page.until(() => {
        const shown = document.querySelector("#quote-result").textContent;
        return /^(No quotation|Requesting)/.test(shown) ? null : shown;
      }, "the supplier's own quote");
      assert.match(text, /₦1,206,000/);
      assert.match(text, /no order was placed/);
      assert.equal(web.to(supplier).filter(({ path: file }) => file === "/api/quote").at(-1).headers.origin, origins.supplier);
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
      assert.match(checked, /"total":1206000/);
      assert.match(checked, /"suitable":true/);
      const shown = await shownDecision(page);
      assert.equal(shown.state, "suitable");
      assert.match(shown.text, /₦1,206,000/);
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
      const shown = await shownDecision(page);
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
      const shown = await shownDecision(page);
      assert.equal(shown.state, "failed");
      assert.match(shown.text, /does not match/);
    });
    test("an old quote is not used for a later message", async () => {
      await visit({ key: TEST_KEY });
      await askAssistant(page, QUESTION);
      assert.equal((await shownDecision(page)).state, "suitable");
      await askAssistant(page, QUESTION, { answer: "decline" });
      assert.equal((await shownDecision(page)).state, "failed");
    });
  });
});
